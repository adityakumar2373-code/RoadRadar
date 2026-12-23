# RoadRadar – Live Traffic Intelligence

RoadRadar opens directly on Bhubaneswar, Odisha. The included build starts in **Demo**. Roads and building footprints come from OpenStreetMap. The coloured traffic, vehicles and incidents in Demo are simulated. This is an exploration and engineering application. Check official road information before travelling.

## Run on Windows in a minute

1. Extract the entire ZIP. Keep all folders together.
2. With Python 3.12 or newer installed, double-click **Start-RoadRadar.cmd**. The browser opens a local server on the loopback address. If Windows cannot find Python, install it from [python.org](https://www.python.org/downloads/windows/) with the Python launcher and PATH options enabled.
3. Click **Vehicles**, pick a vehicle, then select **Follow vehicle** or **Street level**. The **Exit tracking** button returns to the city. Click a coloured road to inspect it.
4. Try **Directions** from **KIIT University** to **Biju Patnaik International Airport**. Compare the options and select **3D route preview**. Use **Stop** to return to your route.
5. Keep the terminal open while using the map. Press Ctrl+C to stop it. On macOS or Linux use `python3 scripts/start.py`.

Use a recent Edge, Chrome, Safari or Firefox with streaming decompression. The map requires a web server. Opening index.html through File Explorer prevents workers and data files from loading. The launcher serves **dist** only. Editing the source requires the development server or a new build.

## Explore the controls

- Drag to pan, wheel or pinch to zoom, and right-drag to rotate and tilt. Use the compass for north, the crosshair for a one-time location fix and the reset icon for Bhubaneswar. Permission denial leaves the current view intact. Location, notifications, service workers and clipboard require HTTPS or a trusted localhost context.
- Press **/** to search roads, cities, landmarks or coordinates written as latitude, longitude. Press Escape to close a panel. Save a location or route on this browser. Shared links contain a camera position. Verify that you are comfortable sharing those coordinates.
- Open **Map layers** to switch map style, tilt, rotate, enable buildings and see map-centre weather. Drag the comparison slider for the satellite split. The clock uses the weather location timezone when available. The fallback in the local area is IST. Automatic night mode uses 6 pm to 6 am local time.
- The lower dock contains traffic, incidents, vehicles, replay and saved items. Demo snapshots are recorded every 30 seconds, up to 120 frames in the current tab. The map plays back road speeds with representative vehicles. It never replays personal GPS tracks. Open road history in live mode to scrub stored observations.
- Settings includes rendering quality, theme, core English, Hindi and Odia navigation, alerts, sharing and sources. Detailed sheets and most place names remain in English. The PWA caches the local application shell and previously visited building tiles and models. External imagery, weather and online searches require connectivity.

## Develop in VS Code

Install Git, [Node.js 24 LTS](https://nodejs.org/), Python 3.12 and [VS Code](https://code.visualstudio.com/). In VS Code use File → Open Folder and select the directory containing package.json. In a PowerShell terminal run the following commands.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the address printed by Vite, normally [localhost:5173](http://localhost:5173). No API key is needed. The ZIP also includes the output of `npm.cmd run build`. After a rebuild run `npm.cmd run preview` or start the launcher. Use the **Application** panel in browser developer tools to clear site data if a previously installed version is cached. Never clear site data before saving any private drafts you still need.

### Optional local API

The first command below creates .env. Run it only once, then edit the copy in VS Code. Set `VITE_API_URL=http://127.0.0.1:8000`. Restart Vite after changing any VITE_ value. A static build must be rebuilt. Only put public endpoint configuration in VITE_ variables.

```powershell
Copy-Item .env.example .env
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt pytest
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

Run the copy command before editing the file. In VS Code use **Python → Select Interpreter** and choose the .venv interpreter. The commands above avoid PowerShell script activation. Open [API health](http://127.0.0.1:8000/health) or [interactive API documentation](http://127.0.0.1:8000/docs). Without credentials, live mode displays an unavailable state and the moderation API can run separately. To return to simulation click the status badge and select **Demo traffic**.

The API applies idempotent SQL on startup. SQLite is the single-process development default. Use `DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST:5432/DATABASE` with a managed PostgreSQL database and PostGIS for deployment. The SQL files in backend/migrations create indexed observations and reports, followed by a PostgreSQL-only geographic column and GiST index. Provision PostGIS with database-administrator credentials in advance when the application role cannot create extensions. Run `python -m backend.db` to migrate explicitly. Back up the database before migrations. Set REDIS_URL for shared collection locks, short-lived snapshots and rate limits.

## Data modes and provider setup

| Setting | Behaviour |
| --- | --- |
| No configured API | Local demonstration. Community drafts stay on the device. No server observations or forecasts are generated. |
| TOMTOM_API_KEY | TomTom Flow Segment Data at configured OSM way midpoints, plus current Incident Details. Four default probes and one incident request per refresh. TOMTOM_ROADS accepts up to twelve comma-separated local way IDs. |
| HERE_API_KEY | HERE v7 flow with shape references for the Bhubaneswar bounding box. HERE is preferred when both keys exist. TomTom can still supply incidents. |
| ENABLE_RANKINGS=true | Optional HERE requests for eight cities when live Insights opens, cached for the refresh interval. Compares distance-weighted speed loss in 10 km squares using fresh, sufficiently covered results. |
| VITE_START_LIVE=true | Opens on the configured service. A missing, interrupted or stale provider never falls back to simulated traffic. |
| TRAFFIC_INTERVAL | Poll interval in seconds, constrained to 60–300. Default 180. Budget requests against your provider's quota before starting the API. The default TomTom-only configuration can issue about 2,400 requests per day. |

Only configure feeds licensed for your map, territory, refresh rate, redisplay, retention and intended audience. [HERE Traffic](https://www.here.com/docs/) and [TomTom Traffic](https://developer.tomtom.com/traffic-api/documentation/) require provider access. Keys belong in the backend environment. No Mapbox, Google, government or private fleet credentials are included. Do not combine incompatible data licences. Set the appropriate provider attribution for the licensed service before distributing a public build.

The collector checks geometry at 20%, 50% and 80% of an OSM way and tests direction on one-way roads. Ambiguous parallel roads and fragmented ways can still match imperfectly. Unmatched traffic stays blank. HERE uses its source timestamp. TomTom flow uses the retrieval time. The API exposes the latest snapshot at GET /traffic and server-sent events at GET /stream. The browser rejects observations older than five minutes. The statistics describe covered ways and are unweighted by length. Average speed loss is measured relative to free flow. The slow-segment share is a density proxy. There is no measured vehicle count.

## Consent, moderation and privacy

Generate a different random token of at least 24 characters for each service that you enable. For instance, run `python -c "import secrets; print(secrets.token_urlsafe(32))"` separately for each. Set MODERATOR_TOKEN, GPS_READ_TOKEN and GPS_WRITE_TOKEN only on the server. Missing or shared tokens disable the corresponding privileged operation. For real users, issue scoped, revocable credentials via an authenticated gateway and restrict access to the authorized fleet. Never place tokens in URLs or public assets.

- POST /reports accepts kind, coord and detail. Coordinates in JSON are always [longitude, latitude]. Similar incidents within 140 metres and an hour are rejected. Reports are limited to six submissions per client per hour. A moderator uses GET /moderation, independently checks the report, then submits a decision to POST /moderation/{id} with status verified or rejected, a sanitized public_note and severity Low, Moderate or High. Use the moderator Bearer token. No automatic verification is claimed. Reviewed private text is cleared. Verified markers expire after six hours. Report cleanup runs hourly with a 24-hour retention limit.
- GPS ingestion is for an authorized upstream consent service only. POST /gps needs a write Bearer token, a random session UUID, consent set to the boolean true, a current Unix timestamp in milliseconds, coord, angle clockwise from north, speed in km/h and a type index from 0 to 16 as listed in src/models.js. Never send names, device identifiers, plates or VINs. A DELETE /gps JSON body containing session withdraws the position. Consent collection and audit belong to the upstream controller.
- Open **Data sources → Live traffic**, then **Vehicles → Live GPS**. GET /gps requires the read Bearer token. Viewer credentials are kept in tab memory. Only the most recent fix is held in process memory for up to 30 seconds and public aliases rotate every 15 minutes. GPS requires one API process. Do not enable request-body logging or cache authenticated responses. A precise position remains sensitive even with a pseudonym.
- Recent searches, alerts, saved routes, places and private drafts are browser-local. Clear individual records using their controls. Weather sends a rounded centre to Open-Meteo. Online geocoding sends query text to Photon, and external routing sends endpoints to OSRM. Third-party map services receive tile requests. Before real deployment publish a privacy policy and configure allowed origins, retention, trusted proxies, access controls and logging.

## History, analytics and forecasting

Storage is disabled by default. Only after confirming storage and model-training rights, set ALLOW_HISTORY=true and an appropriate RETENTION_DAYS. No GPS inputs or simulated traffic enter this database. The history API supports 1, 6, 24 and 168 hours. Trends compare two six-sample windows. Peak hour and an anomaly flag are descriptive statistics. Weather warnings are local condition-based advisories, without an official emergency feed.

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend/ml-requirements.txt
.\.venv\Scripts\python.exe -m backend.analytics 218526247
```

Replace the example OSM way ID with an observed way. Schedule the command per eligible road in a trusted batch worker sharing MODEL_DIR with the API. A single provider and 2,016 populated five-minute bins over at least seven days are required. Pandas builds time-of-day, weekday and lag features. XGBoost models for 15, 30 and 60 minutes are assessed with scikit-learn on the latest 20% using a gap at each forecast horizon. Only models beating a persistence baseline are stored. Missing data, stale models over seven days, stale measurements or incompatible providers suppress forecasts. An empty result is expected before sufficient observations exist. No model is bundled or trained on made-up history.

## Tests and operational checks

```powershell
npm.cmd test
npm.cmd run build
node scripts/check-build.mjs
.\.venv\Scripts\python.exe -m pytest -q
```

The JS tests exercise local search, geometry, routing for all six modes, closures, simulation, GLB headers, map style validation and data isolation. Python tests use a temporary SQLite database, synthetic unit-test inputs and real OSM geometry with no external API calls. The build checker checks the service worker inventory, 17 models and every building tile. The Vite warning about large modules refers to MapLibre and the lazy-loaded Three.js renderer.

Before any public release, test on the intended browsers with WebGL2 and mobile hardware, verify satellite tile rights, attribution, coverage and API limits, test provider outages and reconnection, validate GPS consent and deletion, profile frame times and load-test API and database behaviour. Measure p95 frame times against 16.7 ms on desktop and 33.3 ms on mobile. Actual frame rates require device testing. Validate the routing output against local signage. Treat it as a planning estimate, particularly for trucks and buses.

## Deploy

For local Docker Compose, install Docker Desktop with Linux containers. Set a unique alphanumeric POSTGRES_PASSWORD in .env, then run `docker compose up --build` and open [localhost:8080](http://localhost:8080). Use `docker compose down` to stop while preserving volumes. The web image serves dist using Nginx and proxies /api to FastAPI. PostgreSQL with PostGIS and Redis stay on the internal network. For model serving, set REQUIREMENTS=ml-requirements.txt and rebuild. The optional model volume is shared with commands run via `docker compose exec api python -m backend.analytics WAY_ID`. Compose is a local deployment example. Use managed secrets, a private network, a restricted DB role, TLS and a trusted reverse proxy in production.

For separate hosting, deploy the API using the api target of Dockerfile on a persistent container service with PostgreSQL, Redis and externally configured secrets. Expose port 8000 over HTTPS. Allow the exact web origin in ALLOWED_ORIGINS. Disable proxy buffering for /stream. Deploy the frontend to a static host such as Vercel with Node 24, build command `npm run build`, output directory dist and the HTTPS service root as VITE_API_URL. The ZIP includes a standalone demo build. Serve it at the root of its own origin. Do not publish .env, a database, model directories or the full project as static files. Use no-cache for index.html and sw.js. Keep .bin files as binary payloads without adding a gzip content-encoding header for their intrinsic compression. Roll back using a known-good immutable deployment. Maintain backups of aggregate data only where licensed.

## Data and implementation

- React, JavaScript modules, Vite, Zustand, Lucide and Inter provide the UI. MapLibre GL JS draws local vector features and global tiles. Three.js loads instanced GLB models on demand. A Canvas fallback projects streets, vehicles and extruded buildings on browsers without WebGL2. Terrain in this fallback is shaded relief. The app uses two workers for routing and traffic, R-tree bounds checks, viewport filtering, pooled simulation objects and adaptive vehicle limits.
- The sample city uses 22,917 road and path ways, 1,395 named places and 24,053 footprints in 184 tiles. The local extent runs from 85.740 to 85.927 east and 20.183 to 20.388 north. The city.bin file is gzip-compressed JSON. Road tuples contain OSM way ID, class, name, reference, one-way flag, lane count, speed limit, tags and coordinates. Footprints store ring, height, building type and base. Mapped heights are preferred, then levels times 3.2 metres and type-based defaults. For another area update scripts/city.py, the local extent and landmarks in src/geo.js, provider bounds, traffic scenarios and driving side.
- OSM data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The bundled derivative database in public/data is available under ODbL. The extract is from [Geofabrik Eastern India](https://download.geofabrik.de/asia/india/eastern-zone.html), December 2026. Rebuild using `python -m pip install osmium shapely` and `python scripts/city.py PATH_TO_PBF` in a clean checkout. Run `npm run models` to regenerate the original low-poly GLB assets.
- Global tiles by [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/). Terrain by [Mapzen](https://registry.opendata.aws/terrain-tiles/). Default satellite imagery is [Sentinel-2 cloudless by EOX IT Services GmbH](https://s2maps.eu/) containing modified Copernicus Sentinel data 2016, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This is a historic 10 metre mosaic. Street-level acquisition dates and current high-resolution aerial views require a suitably licensed provider. Configure VITE_SATELLITE_URL as a public XYZ template with {z}, {x}, {y}, its MAXZOOM, ATTRIBUTION and CREDIT_URL. Use a backend proxy for secrets.
- [Open-Meteo](https://open-meteo.com/) supplies model conditions under CC BY 4.0. [Photon](https://photon.komoot.io/) and [OSRM](https://project-osrm.org/) provide optional online lookups. Public endpoints have usage limits and no guaranteed SLA. For production choose licensed or self-hosted services and configure the URL variables. Font and package notices are in public/licenses.
- Simulation is illustrative. It uses one-way geometry, left-hand offsets, approximate vehicle lengths, signal cycles, gap checks, acceleration, braking and road speed bands. Sparse street furniture, simplified lighting, approximate grades, incomplete turn restrictions and occasional conflicts at intersections remain possible. Global base maps and online car directions extend beyond Bhubaneswar. Local detailed routing, demo traffic and matched flow currently cover the included city. Route estimates omit unavailable toll amounts, height and weight constraints and unmapped restrictions. Fuel estimates use the mileage shown in the planner. In-app and browser alerts require the page to remain open.
