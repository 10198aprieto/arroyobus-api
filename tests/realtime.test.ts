import { beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

let vp: typeof import('../supabase/functions/gtfs-rt/index');
let tu: typeof import('../supabase/functions/gtfs-rt-trip-updates/index');
beforeAll(async () => {
  Object.assign(globalThis, { Deno: { serve: () => undefined } });
  vp = await import('../supabase/functions/gtfs-rt/index');
  tu = await import('../supabase/functions/gtfs-rt-trip-updates/index');
});
const rows = (name: string): Record<string,string>[] => JSON.parse(readFileSync(`public/gtfs/${name}.json`, 'utf8'));
const seconds = (s: string) => s.split(':').map(Number).reduce((n,v) => n*60+v,0);
const trips = new Map(rows('trips').map(t => [t.trip_id, { tripId:t.trip_id, routeId:t.route_id, serviceId:t.service_id }]));
const stopTimes = new Map<string, {stopId:string; sequence:number; arrival:number; departure:number}[]>();
for (const s of rows('stop_times')) {
  const list = stopTimes.get(s.trip_id) ?? [];
  list.push({stopId:s.stop_id,sequence:Number(s.stop_sequence),arrival:seconds(s.arrival_time),departure:seconds(s.departure_time)});
  stopTimes.set(s.trip_id,list);
}
const g = {
  trips, stopTimes, stopIds: new Set(rows('stops').map(s=>s.stop_id)), routeIds:new Set(rows('routes').map(s=>s.route_id)), stopSequence:new Map<string,number>(),
  services: new Map(rows('calendar').map(c=>[c.service_id,{days:['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].map(d=>Number(c[d])),start:c.start_date,end:c.end_date}])),
  exceptions: new Map(rows('calendar_dates').map(c=>[`${c.service_id}|${c.date}`,Number(c.exception_type)])),
};
const now = Date.parse('2027-01-09T17:20:22Z')/1000;
const current = {tripId:'A42',stopId:'12',route:{routeId:'Azul'},vehicleId:'6355',gpsTimestamp:'2027-01-09T17:20:22Z',arrivalTime:'2027-01-09T17:22:09Z',isEstimated:true,isAproximated:false};
test('current Azul trip wins over future Roja with the same GPS in either input order', () => {
  const future = {...current,tripId:'R46',route:{routeId:'Roja'},arrivalTime:'2027-01-09T20:07:00Z',isEstimated:false};
  for (const module of [vp,tu]) for (const list of [[future,current],[current,future]]) {
    expect(module.selectRealtimeVehicle(list,g,now)?.tripId).toBe('A42');
  }
});
test('a trip id cannot override a conflicting upstream color/route', () => {
  for (const module of [vp,tu]) expect(module.resolveRealtimeArrival(g,{...current,route:{routeId:'Roja'}},now)).toBeNull();
});
test('return to stop 1 resolves to sequence 40, not the first occurrence', () => {
  for (const module of [vp,tu]) expect(module.resolveRealtimeArrival(g,{...current,stopId:'1',arrivalTime:'2027-01-09T18:01:35Z'},now)?.stop.sequence).toBe(40);
});
test('expired and future GPS is not reported as fresh', () => {
  for (const module of [vp,tu]) {
    expect(module.freshRealtimeGps({...current,gpsTimestamp:'2027-01-09T16:16:30Z'},now)).toBe(false);
    expect(module.freshRealtimeGps({...current,gpsTimestamp:'2027-01-09T18:20:22Z'},now)).toBe(false);
    expect(module.freshRealtimeGps(current,now)).toBe(true);
  }
});
test('numeric timestamps are parsed as seconds and milliseconds, not calendar years', () => {
  for (const module of [vp,tu]) {
    expect(module.parseRealtimeTimestamp(String(now))).toBe(now);
    expect(module.parseRealtimeTimestamp(String(now*1000))).toBe(now);
    expect(module.parseRealtimeTimestamp('2027-01-09T18:20:22')).toBeNull();
  }
});
test('calendar service is checked, including removal exceptions', () => {
  for (const module of [vp,tu]) {
    expect(module.realtimeServiceActive(g,'sabados','20270109')).toBe(true);
    expect(module.realtimeServiceActive(g,'laborales','20270109')).toBe(false);
    expect(module.realtimeServiceActive(g,'laborales','20270107')).toBe(true);
    expect(module.realtimeServiceActive(g,'laborales','20261225')).toBe(false);
    expect(module.realtimeServiceActive(g,'sabados','20261114')).toBe(false);
    expect(module.realtimeServiceActive(g,'missing','20270109')).toBe(false);
  }
});
test('both legitimate visits to the same stop survive and backwards departures do not', () => {
  const list = [
    {...current,stopId:'1',staticStopSequence:1,arrivalTime:'2027-01-09T17:00:00Z'},
    {...current,stopId:'1',staticStopSequence:40,arrivalTime:'2027-01-09T18:01:00Z'},
    {...current,staticStopSequence:41,arrivalTime:'2027-01-09T18:02:00Z',departureTime:'2027-01-09T18:00:00Z'},
  ];
  expect(tu.cleanRealtimeUpdates(list).map(a=>a.staticStopSequence)).toEqual([1,40]);
});
test('trip update timestamp preserves source observation instead of refreshing old data', () => {
  expect(tu.predictionTimestamp([{...current,receivedAt:'2027-01-09T17:20:12Z'}],now)).toBe(Date.parse('2027-01-09T17:20:12Z')/1000);
});
test('operator stop ids resolve to the stop_id that the matched trip uses in stop_times', () => {
  for (const module of [vp,tu]) {
    expect(module.resolveRealtimeArrival(g,current,now)?.stop.stopId).toBe('A12');
    expect(module.operatorStopId('R28')).toBe('12');
    expect(module.operatorStopId('B5')).toBe('40');
  }
  for (const s of rows('stops')) expect(vp.operatorStopId(s.stop_id)).not.toBe(s.stop_id);
});
test('an alert on an operator stop reaches every line stop_id at that physical stop', async () => {
  const alerts = await import('../supabase/functions/gtfs-rt-alerts/index');
  const reference = { routeIds: g.routeIds, stopIds: g.stopIds, stopAliases: alerts.arroyoStopAliases() };
  expect(alerts.selectorsFor({ alertId: 't', stops: ['12', 'A8', '999'] }, reference))
    .toEqual(['A12','B29','R28','VI6','VV11','A8'].map(stopId => ({ stopId })));
});

test('native vehiclePosition works without vehicle assignments in arrivals', () => {
  const samples = vp.nativeVehicleSamples([{
    vehicleId: '6346', vehicleName: '4772LKL', latitude: 41.644584, longitude: -4.733115,
    timestamp: '2027-01-09T17:20:20Z', routeId: 'Azul', directionId: '2',
  }], g, now);
  expect(samples).toHaveLength(1);
  expect(samples[0]).toMatchObject({ vehicleId: '6346', routeId: 'Azul', licensePlate: '4772LKL' });
  expect(samples[0]?.directionId).toBeUndefined();
  expect(vp.nativeVehicleSamples([{
    vehicleId: '6346', latitude: 41.644584, longitude: -4.733115,
    timestamp: '2027-01-09T16:00:00Z', routeId: 'Azul', directionId: '2',
  }], g, now)).toEqual([]);
});
