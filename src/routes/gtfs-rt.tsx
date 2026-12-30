import { createFileRoute, useHydrated } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { probeActiveFunctionsOrigin } from "@/lib/api";
import { BACKUP_PROJECT_REF } from "@/lib/functions-fallback";

export const Route = createFileRoute("/gtfs-rt")({
  component: GtfsRtPage,
  head: () => ({
    meta: [
      { title: "Feeds GTFS y GTFS-Realtime — Arroyobus" },
      { name: "description", content: "Descarga el GTFS estático (txt, json y zip) y consume los feeds GTFS-Realtime de Arroyobus: vehículos, trip updates y alertas." },
      { property: "og:title", content: "Feeds GTFS y GTFS-Realtime — Arroyobus" },
      { property: "og:description", content: "GTFS estático en txt, json y zip, más feeds GTFS-Realtime de Arroyobus." },
      { property: "og:url", content: "https://arroyobus-api.lovable.app/gtfs-rt" },
    ],
    links: [{ rel: "canonical", href: "https://arroyobus-api.lovable.app/gtfs-rt" }],
  }),
});

function GtfsRtPage() {
  const hydrated = useHydrated();
  const { data: originInfo } = useQuery({
    queryKey: ["functions-origin"],
    queryFn: probeActiveFunctionsOrigin,
    staleTime: 60_000,
  });
  const base = `${originInfo?.origin ?? import.meta.env.VITE_SUPABASE_URL}/functions/v1`;
  const staticBase = hydrated ? window.location.origin : "";
  const feeds = [
    {
      title: "VehiclePositions",
      desc: "Posiciones GPS de los autobuses, obtenidas por línea y dirección desde ActioSAE.",
      pb: `${base}/gtfs-rt`,
      json: `${base}/gtfs-rt?format=json`,
      autoPb: `${staticBase}/api/public/gtfs-rt/gtfs-rt`,
      autoJson: `${staticBase}/api/public/gtfs-rt/gtfs-rt?format=json`,
    },
    {
      title: "TripUpdates",
      desc: "Tiempos de llegada/salida estimados por viaje.",
      pb: `${base}/gtfs-rt-trip-updates`,
      json: `${base}/gtfs-rt-trip-updates?format=json`,
      autoPb: `${staticBase}/api/public/gtfs-rt/gtfs-rt-trip-updates`,
      autoJson: `${staticBase}/api/public/gtfs-rt/gtfs-rt-trip-updates?format=json`,
    },
    {
      title: "ServiceAlerts",
      desc: "Alertas de servicio (incidencias, obras, eventos).",
      pb: `${base}/gtfs-rt-alerts`,
      json: `${base}/gtfs-rt-alerts?format=json`,
      autoPb: `${staticBase}/api/public/gtfs-rt/gtfs-rt-alerts`,
      autoJson: `${staticBase}/api/public/gtfs-rt/gtfs-rt-alerts?format=json`,
    },
  ];

  const staticFeeds = [
    { label: "GTFS estático (zip)", url: `${staticBase}/gtfs-static.zip` },
    { label: "routes.txt", url: `${staticBase}/gtfs/routes.txt` },
    { label: "stops.txt", url: `${staticBase}/gtfs/stops.txt` },
    { label: "trips.txt", url: `${staticBase}/gtfs/trips.txt` },
    { label: "stop_times.txt", url: `${staticBase}/gtfs/stop_times.txt` },
    { label: "shapes.txt", url: `${staticBase}/gtfs/shapes.txt` },
    { label: "calendar.txt", url: `${staticBase}/gtfs/calendar.txt` },
    { label: "calendar_dates.txt", url: `${staticBase}/gtfs/calendar_dates.txt` },
    { label: "agency.txt", url: `${staticBase}/gtfs/agency.txt` },
    { label: "feed_info.txt", url: `${staticBase}/gtfs/feed_info.txt` },
  ];

  const jsonFeeds = [
    { label: "agency.json", file: "agency" },
    { label: "calendar.json", file: "calendar" },
    { label: "calendar_dates.json", file: "calendar_dates" },
    { label: "feed_info.json", file: "feed_info" },
    { label: "routes.json", file: "routes" },
    { label: "shapes.json", file: "shapes" },
    { label: "stop_times.json", file: "stop_times" },
    { label: "stops.json", file: "stops" },
    { label: "trips.json", file: "trips" },
  ];

  const staticJson = jsonFeeds.map((f) => ({
    label: f.label,
    url: `${staticBase}/gtfs/${f.file}.json`,
  }));

  return (
    <div>
      <h1 className="text-2xl font-bold">Feeds GTFS-Realtime</h1>
      <p className="mt-2 text-muted-foreground">
        Endpoints públicos en formato GTFS-RT (protobuf) compatibles con cualquier
        consumidor estándar (OBA, OpenTripPlanner, etc.).
      </p>
      {originInfo?.kind === "backup" && (
        <div className="mt-4 rounded-lg border border-border bg-muted p-3 text-sm">
          Respaldo automático activo (<code>{BACKUP_PROJECT_REF}</code>): el origen principal no responde en este momento.
        </div>
      )}
      <div className="mt-6 grid gap-4">
        {feeds.map((f) => (
          <div key={f.title} className="rounded-lg border border-border bg-card p-4">
            <h2 className="text-lg font-semibold">{f.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{f.desc}</p>
            <div className="mt-3 space-y-1 text-sm">
              <div>
                <span className="text-muted-foreground">Protobuf: </span>
                <a className="font-mono text-primary hover:underline" href={f.pb}>{f.pb}</a>
              </div>
              <div>
                <span className="text-muted-foreground">JSON debug: </span>
                <a className="font-mono text-primary hover:underline" href={f.json}>{f.json}</a>
              </div>
              <div>
                <span className="text-muted-foreground">Con respaldo automático (Protobuf): </span>
                <a className="font-mono text-primary hover:underline" href={f.autoPb}>{f.autoPb}</a>
              </div>
              <div>
                <span className="text-muted-foreground">Con respaldo automático (JSON): </span>
                <a className="font-mono text-primary hover:underline" href={f.autoJson}>{f.autoJson}</a>
              </div>
            </div>
          </div>
        ))}
      </div>

      <h2 className="mt-8 text-xl font-bold">GTFS estático</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Horarios, paradas, rutas y formas (laregional-valladolid-es). Empareja
        los <code>trip_id</code> / <code>route_id</code> / <code>stop_id</code> del feed realtime.
      </p>
      <div className="mt-3 rounded-lg border border-border bg-card p-4 text-sm">
        <ul className="space-y-1">
          {staticFeeds.map((f) => (
            <li key={f.url}>
              <span className="text-muted-foreground">{f.label}: </span>
              <a className="font-mono text-primary hover:underline" href={f.url}>{f.url}</a>
            </li>
          ))}
        </ul>
      </div>

      <h2 className="mt-8 text-xl font-bold">GTFS estático como API JSON</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Cada archivo .txt parseado a JSON vía endpoint REST. Útil para apps web y móviles.
      </p>
      <div className="mt-3 rounded-lg border border-border bg-card p-4 text-sm">
        <ul className="space-y-1">
          {jsonFeeds.map((f) => {
            const url = `${staticBase}/api/public/gtfs-static/${f.file}`;
            return (
              <li key={f.file}>
                <span className="text-muted-foreground">{f.label}: </span>
                <a className="font-mono text-primary hover:underline" href={url}>{url}</a>
              </li>
            );
          })}
        </ul>
      </div>

      <h2 className="mt-8 text-xl font-bold">GTFS estático en JSON (archivos)</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Los mismos datos servidos como ficheros JSON estáticos, con CORS abierto.
      </p>
      <div className="mt-3 rounded-lg border border-border bg-card p-4 text-sm">
        <ul className="space-y-1">
          {staticJson.map((f) => (
            <li key={f.url}>
              <span className="text-muted-foreground">{f.label}: </span>
              <a className="font-mono text-primary hover:underline" href={f.url}>{f.url}</a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
