import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';

test('static ZIP dates are valid and all files match TXT and JSON mirrors', () => {
  const result = execFileSync('python3', ['-c', `
import csv, datetime, io, json, zipfile
with zipfile.ZipFile('public/gtfs-static.zip') as archive:
    for name in archive.namelist():
        if not name.endswith('.txt'):
            continue
        rows = list(csv.DictReader(io.StringIO(archive.read(name).decode('utf-8-sig'))))
        assert archive.read(name) == open('public/gtfs/' + name, 'rb').read(), name
        assert rows == json.load(open('public/gtfs/' + name.replace('.txt', '.json'))), name
        for row in rows:
            for key, value in row.items():
                if key.endswith('_date') and value:
                    assert len(value) == 8, (name, key, value)
                    datetime.datetime.strptime(value, '%Y%m%d')
    metadata = list(csv.DictReader(io.StringIO(archive.read('feed_info.txt').decode('utf-8-sig'))))
assert metadata == list(csv.DictReader(open('public/gtfs/feed_info.txt', encoding='utf-8-sig')))
assert metadata == json.load(open('public/gtfs/feed_info.json'))
print('valid')
`], { encoding: 'utf8' });
  expect(result.trim()).toBe('valid');
});

test('uploaded feed version and validity are preserved', () => {
  const result = execFileSync('python3', ['-c', `
import json
metadata = json.load(open('public/gtfs/feed_info.json'))[0]
assert metadata['feed_version'] == '23.0'
assert metadata['feed_start_date'] == '20261228'
assert metadata['feed_end_date'] == '20271231'
for service in json.load(open('public/gtfs/calendar.json')):
    assert service['start_date'] == '20261228'
    assert service['end_date'] == '20271231'
agency = json.load(open('public/gtfs/agency.json'))[0]
assert agency['agency_id'] == 'laregional'
assert agency['agency_name'] == 'La Regional Vallisoletana S.A'
routes = {r['route_id']: r for r in json.load(open('public/gtfs/routes.json'))}
assert routes['Buho']['route_short_name'] == 'Búho'
stops = {s['stop_id']: s for s in json.load(open('public/gtfs/stops.json'))}
assert stops['A8']['stop_name'] == 'Avenida de Colón 89 junto Guardia Civil'
assert len(stops) == 145
used = {s['stop_id'] for s in json.load(open('public/gtfs/stop_times.json'))}
assert used == set(stops)
print('valid')
`], { encoding: 'utf8' });
  expect(result.trim()).toBe('valid');
});