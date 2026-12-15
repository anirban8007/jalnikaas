# Jal-Nikaas: Agro-Drain

Smart agricultural field drainage and waterlogging early-alert prototype for Eastern India.
Two interfaces: a farmer view (colour status, voice advice, Bengali / Hindi / English)
and a Gram Panchayat officer dashboard (monitoring, GIS map, alerts, work orders).

The dashboard uses simulated demo readings by default. It can also receive live
two-sensor readings from the Raspberry Pi 5; see
[`raspberry_pi/README.md`](raspberry_pi/README.md) for setup.

## Run locally

Prerequisites: Node.js 20 or newer.

1. Install dependencies: `npm install`
2. Start the app: `npm run dev`
3. Open http://localhost:3000

Maps use Leaflet with free, keyless map tiles (OpenStreetMap, OpenTopoMap, Esri). The map background needs an internet connection.

## Deploy live Pi telemetry on Vercel

The Vercel deployment needs an Upstash Redis database because serverless functions do not
share the Express server's in-memory state. Create an Upstash Redis database, then add
these environment variables in the Vercel project settings:

- `PI_TELEMETRY_API_KEY`: a new, long random secret
- `UPSTASH_REDIS_REST_URL`: the database REST URL
- `UPSTASH_REDIS_REST_TOKEN`: the database REST token

The Vercel integration's `KV_REST_API_URL` and `KV_REST_API_TOKEN` variables are also
accepted. Redeploy after setting the variables. Vercel deploys the handlers in `api/`;
the Pi's `POST /api/telemetry` readings are stored in Redis and returned by
`GET /api/telemetry`.

The API key is not stored in `config.json`. Set the same new key in the Pi process
environment as `PI_TELEMETRY_API_KEY`. Verify the deployment by opening
`/api/telemetry`; it should return HTTP 200 with a `readings` object, not 404.

The two-box bench API is `GET /api/telemetry/bench` (HTTP 200) and authenticated
`POST /api/telemetry/bench` (HTTP 200 after a physical reading is persisted; simulated packets receive HTTP 202 but are not stored). It shares the Redis and API-key
configuration above. The officer and farmer **Live** views show measured Box A / Box B
levels, the junction comparison, and the reported LED/buzzer output state. The farmer
view is scoped to the currently selected location. If the Vercel host returns
`DEPLOYMENT_NOT_FOUND`, assign the domain to an active Vercel deployment and redeploy;
that error means the host has no deployment to serve.

## Presenter mode (for demos)

Open http://localhost:3000/?demo=1 (or add #demo to the address), or press **Shift + D**, to show the presenter panel.
It sets the selected area's readings so the screen changes live:

| Key | Button | Result |
|---|---|---|
| 1 | All clear | Field drains normally (green) |
| 2 | Rising water | Water above caution level (amber) |
| 3 | Backflow | Canal higher than field (red) |
| 4 | Flood | Above the 75 cm danger level (red) |
| 0 | Reset | Back to the starting sample data |

## Checks

- `npm run lint` type-checks the code
- `npm test` runs the risk-engine tests
