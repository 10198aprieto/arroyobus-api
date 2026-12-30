# Project conventions

- Use the shared Arroyobus visual system in `src/styles.css` and `AppShell` for all public pages, so navigation, accessibility, and branding stay consistent.
- Fleet plate lookups live in one browser-safe module, `src/lib/fleet.ts`; render any bus with `busLabel()` so a plate always accompanies the fleet number. Backend copies of the map stay in the functions that emit them.
- Existing realtime functions keep pure schedule resolvers inline for independent deployment; regression tests exercise both copies against the published static dataset conventions.
- Operator-specific private alert management reuses the admin AlertsPanel and `alerts.feed`; public delivery extends the existing alerts function with isolated caches and operator-specific static selectors.
- Health observations are append-only public operational data written only by authenticated managed callbacks; exports derive daily summaries and incidents from real samples and never infer continuity across monitoring gaps.
- Route all GTFS-RT and ActioSAE function calls through `src/lib/functions-fallback.ts` so primary-to-backup failover is uniform and primary auth headers are never forwarded to the backup project.
- Static GTFS stop_ids are per line while the operator API uses one id per physical stop; realtime functions translate through their inline operator-stop table and always emit the stop_id of the matched trip's stop_times, so that table is regenerated whenever stop ids change.

- Mobile push uses verified Firebase App Check, private subscription tables, and a unique alert/token delivery queue; ambiguous sends are not replayed to avoid duplicate notifications.
