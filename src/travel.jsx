import React, { useState, useEffect, useRef } from "react";
import {
  CarFront,
  Motorbike,
  BusFront,
  Truck,
  Bike,
  Footprints,
  Play,
  Pause,
  LocateFixed,
  MapPin,
  ChevronRight,
  ArrowUpDown,
  Bookmark,
  Trash2,
  Route,
  Navigation,
  Square,
  Focus,
  Video,
} from "lucide-react";
import {
  get,
  set,
  useS,
  panel,
  store,
  api,
  toast,
  levels,
  level,
  net,
  zone,
} from "./store.js";
import { clock, compass, named, meters, fmt } from "./geo.js";
import { reset, go, plan, locate, fit, preview } from "./map.js";
import { t, Sheet, Icon, Toggle, Finder, Row, Metrics } from "./ui.jsx";
import { categories, sizes } from "./models.js";
import {
  camera,
  disconnect,
  choose,
  candidates,
  drawModel,
  startGPS,
  startDevice,
  sharePosition,
  stopSharing,
  copyViewer,
  tripStats,
} from "./vehicles.js";
import { duration } from "./trip.js";
import { modes } from "./router.js";

function Model({ v }) {
  const ref = useRef(null);
  useEffect(() => {
    const g = ref.current.getContext("2d"),
      [, length, height] = sizes[v.type],
      k = Math.min(284 / length, 77);
    let id,
      last = -100,
      angle = -32;
    function draw(now) {
      id = requestAnimationFrame(draw);
      if (now - last < 45) return;
      last = now;
      const car = get().vehicle || v;
      g.clearRect(0, 0, 640, 284);
      g.fillStyle = "rgba(30,52,94,.12)";
      g.beginPath();
      g.ellipse(320, 201, length * k * 0.47, 28, 0, 0, Math.PI * 2);
      g.fill();
      drawModel(g, car, 320, 144 + height * k * 0.29, k, angle, 59, get().dark);
      angle = (angle + 0.55) % 360;
    }
    draw(0);
    return () => cancelAnimationFrame(id);
  }, [v.id]);
  return (
    <canvas
      className="car-preview"
      aria-label={categories[v.type] + " 3D preview"}
      ref={ref}
      width="640"
      height="284"
    />
  );
}
function Trip({ fix }) {
  const t = tripStats();
  const avg = t.seconds
    ? ((3.6 * t.metres) / t.seconds).toFixed(1) + " km/h"
    : "–";
  return (
    <div className="trip-summary">
      <div className="between">
        <b>My trip</b>
        <small>
          {fix ? "±" + Math.round(fix.accuracy) + " m" : "Waiting for location"}
        </small>
      </div>
      <Metrics
        items={[
          [
            "Speed now",
            fix?.speed != null ? Math.round(fix.speed) + " km/h" : "–",
          ],
          ["Average", avg],
          ["Est. distance", t.seconds ? meters(t.metres) : "–"],
          ["Measured time", duration(t.seconds)],
          ["Below 2 km/h", t.speedSeconds ? duration(t.stopped) : "–"],
          ["Skipped intervals", t.gaps],
        ]}
      />
      <small>
        Only measured intervals count. Weak fixes and long gaps are skipped.
        Stopping GPS clears the totals.
      </small>
    </div>
  );
}
function Car({ v }) {
  const s = useS(),
    r = net.byId.get(v.road),
    f = s.closures.has(v.road) ? { closed: true } : s.flows.get(v.road);
  return (
    <Sheet title={categories[v.type]} cls="tracking" back="vehicles">
      <div className="between">
        <b>{v.id}</b>
        <span className={"status-tag " + (v.authorized ? "live" : "")}>
          {v.device ? "My GPS" : "Authorized GPS"}
        </span>
      </div>
      <Model v={v} />
      <div className="between">
        <b>{r ? "Near " + named(r) : "Road unknown"}</b>
        <strong>
          {v.speed == null
            ? "Speed unavailable"
            : Math.round(v.speed) + " km/h"}
        </strong>
      </div>
      <Metrics
        items={[
          [
            "Direction",
            v.headingKnown === false ? "Unknown" : compass(v.angle),
          ],
          ["Traffic", f ? levels[level(f)] : "Unknown"],
          ["Position source", v.device ? "This device" : "Fleet GPS"],
          ["Last updated", clock(v.timestamp || Date.now(), true)],
        ]}
      />
      <small>
        {s.source} ·{" "}
        {v.device
          ? "GPS accuracy ±" + Math.round(v.accuracy) + " m"
          : "Consented GPS position"}
      </small>
      <button
        className="primary"
        onClick={() =>
          s.follow ? set({ follow: false, street: false }) : camera(false)
        }
      >
        {s.follow ? <Square /> : <Navigation />}
        {s.follow ? "Stop following" : "Follow vehicle"}
      </button>
      <div className="actions">
        <button onClick={() => camera(false, false)}>
          <Focus />
          Focus camera
        </button>
        <button onClick={() => camera(true)}>
          <Video />
          Street level
        </button>
      </div>
      {v.device && <Trip fix={v} />}
      <button
        className="link block"
        onClick={() => {
          disconnect();
          panel();
          reset();
        }}
      >
        Exit tracking
      </button>
    </Sheet>
  );
}
export function Fleet() {
  const s = useS(),
    [type, category] = useState(1),
    [token, change] = useState(""),
    [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, []);
  if (s.panel === "vehicle" && s.vehicle) return <Car v={s.vehicle} />;
  const list = candidates().slice(0, 10);
  return (
    <Sheet title="Vehicles">
      <p>
        Only current GPS positions appear on this map. Icons illustrate vehicle
        categories. Locations expire after 30 seconds.
      </p>
      {s.replay ? (
        <button className="primary" onClick={() => panel("replay")}>
          Return to replay controls
        </button>
      ) : s.gps ? (
        <>
          <button className="primary" onClick={disconnect}>
            Stop {s.gpsKind === "device" ? "my location" : "fleet GPS"}
          </button>
          {s.gpsKind === "device" && (
            <>
              <Trip fix={list[0]} />
              {(s.sharing || s.broadcasting) && (
                <>
                  <h3>Private location sharing</h3>
                  <p>
                    Anyone with your code can see your precise location, speed
                    and vehicle type. RoadRadar sends the latest fix to its
                    server for up to 30 seconds. Keep this tab open. Sharing
                    ends after one hour or when you stop.
                  </p>
                  {s.broadcasting ? (
                    <>
                      <button className="primary" onClick={copyViewer}>
                        Copy viewer code
                      </button>
                      <button className="row" onClick={stopSharing}>
                        Stop sharing
                      </button>
                    </>
                  ) : (
                    <button className="primary" onClick={sharePosition}>
                      Share my GPS for 1 hour
                    </button>
                  )}
                </>
              )}
            </>
          )}
          <h3>Received · {candidates().length}</h3>
          {!list.length && <small>Waiting for fresh GPS positions…</small>}
          {list.map((v) => (
            <button key={v.id} className="row" onClick={() => choose(v)}>
              <span className="symbol">
                <CarFront />
              </span>
              <div>
                <b>{categories[v.type]}</b>
                <small>{v.id}</small>
              </div>
              <b style={{ marginLeft: "auto" }}>
                {v.speed == null
                  ? "Speed unavailable"
                  : Math.round(v.speed) + " km/h"}
              </b>
              <ChevronRight />
            </button>
          ))}
        </>
      ) : (
        <>
          <h3>My device</h3>
          <p>
            Use your phone’s location as your vehicle position. RoadRadar does
            not share your fix unless you choose to share it. Map and weather
            services can receive the area in view. Set up before travel.
          </p>
          <label>
            My vehicle type
            <select value={type} onChange={(e) => category(+e.target.value)}>
              {categories.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" onClick={() => startDevice(type)}>
            <LocateFixed />
            Use my GPS
          </button>
          <hr />
          <h3>Authorized fleet</h3>
          {api || s.sharing ? (
            <>
              <p>
                {api
                  ? "Connect vehicles whose operators have explicitly opted in."
                  : "Paste up to 10 private viewer codes from consenting drivers, separated by commas."}
              </p>
              <input
                type="password"
                placeholder={
                  api ? "Fleet viewer token" : "Private viewer codes"
                }
                value={token}
                autoComplete="off"
                onChange={(e) => change(e.target.value)}
              />
              <button
                disabled={!token}
                className="primary"
                onClick={() => {
                  startGPS(api ? token : token.replace(/\s/g, ""));
                  change("");
                }}
              >
                Connect fleet
              </button>
            </>
          ) : (
            <small>
              Private sharing is off. The site owner can enable it with Redis
              and ENABLE_GPS. You can still follow your own device.
            </small>
          )}
        </>
      )}
    </Sheet>
  );
}
function Saved() {
  const s = useS();
  const remove = (k, i) =>
    store(
      k,
      s[k].filter((_, x) => x !== i),
    );
  return (
    <Sheet title="Saved">
      <h3>Favourite places</h3>
      {!s.favs.length && (
        <p>Search for a place and select Save to keep it here.</p>
      )}
      {s.favs.map((p, i) => (
        <div key={i} className="between">
          <Row place={p} action={() => go(p)} />
          <Icon title="Delete place" action={() => remove("favs", i)}>
            <Trash2 />
          </Icon>
        </div>
      ))}
      <button className="link block" onClick={() => panel("search")}>
        Find a place
      </button>
      <hr />
      <h3>Saved routes</h3>
      {!s.saved.length && (
        <p>
          Save a route in Directions to calculate it again with the latest
          conditions.
        </p>
      )}
      {s.saved.map(({ start, end, travel }, i) => (
        <div key={i} className="between">
          <Row
            place={{ name: start.name + " → " + end.name, kind: travel }}
            icon={<Route />}
            action={() => {
              set({ start, end, travel, routes: [], ri: 0 });
              panel("routes");
              plan();
            }}
          />
          <Icon title="Delete route" action={() => remove("saved", i)}>
            <Trash2 />
          </Icon>
        </div>
      ))}
      <button className="primary" onClick={() => panel("routes")}>
        <Route />
        {t("Directions")}
      </button>
    </Sheet>
  );
}
const icons = [CarFront, Motorbike, BusFront, Truck, Bike, Footprints];
const minutes = (n) => (n == null ? "Unknown" : Math.round(n / 60) + " min");
export function Routes() {
  const s = useS(),
    [field, edit] = useState(null),
    r = s.routes[s.ri];
  if (s.panel === "saved") return <Saved />;
  const pick = (p) => {
    set({ [field]: p, routes: [], ri: 0 });
    edit(null);
  };
  if (s.preview && r)
    return (
      <div className="preview-bar glass">
        {meters((1 - s.progress) * r.meters)} left
        <progress value={s.progress} max="1" />
        <button
          className="link"
          onClick={() => {
            set({ preview: false });
            fit(r);
          }}
        >
          <Square />
          Stop
        </button>
      </div>
    );
  if (field)
    return (
      <Sheet title={field === "start" ? "Starting point" : "Destination"}>
        <div className="actions">
          <button onClick={() => locate(pick)}>
            <LocateFixed />
            My location
          </button>
          <button
            onClick={() =>
              pick({ name: "Map centre", kind: "point", coord: get().center })
            }
          >
            <MapPin />
            Map centre
          </button>
        </div>
        <Finder pick={pick} placeholder="Search places or roads" />
        {s.favs.map((p, i) => (
          <Row key={i} place={p} action={() => pick(p)} />
        ))}
        <button className="link block" onClick={() => edit(null)}>
          Back to directions
        </button>
      </Sheet>
    );
  const fuel = { car: 14, motorcycle: 40, truck: 4, bus: 4 }[s.travel];
  const observed =
      !["walking", "bicycle"].includes(s.travel) &&
      r?.coverage > 0 &&
      r.ids.some((i) => s.flows.has(i)),
    saved = s.saved.findIndex(
      (a) =>
        a.travel === s.travel &&
        a.start.coord.join() === s.start?.coord.join() &&
        a.end.coord.join() === s.end?.coord.join(),
    );
  return (
    <Sheet title="Directions" cls="route-sheet">
      <div className="transport">
        {modes.map((travel, i) => {
          const I = icons[i];
          return (
            <Icon
              key={travel}
              title={fmt(travel)}
              action={() => {
                set({ travel, routes: [], ri: 0 });
                if (s.start && s.end) plan();
              }}
              active={s.travel === travel}
            >
              <I />
            </Icon>
          );
        })}
      </div>
      <div className="route-inputs">
        <div>
          <button onClick={() => edit("start")}>
            <i />
            {s.start?.name || "Choose starting point"}
          </button>
          <button onClick={() => edit("end")}>
            <MapPin />
            {s.end?.name || "Choose destination"}
          </button>
        </div>
        <Icon
          title="Swap endpoints"
          action={() => {
            set({ start: s.end, end: s.start, routes: [], ri: 0 });
            if (s.start && s.end) plan();
          }}
        >
          <ArrowUpDown />
        </Icon>
      </div>
      {!r ? (
        <>
          <button className="primary" onClick={() => plan()}>
            <Route />
            Find routes
          </button>
          <p>
            Choose two places to compare routes. Six travel modes are available
            in Bhubaneswar.
          </p>
        </>
      ) : (
        <>
          <h3>
            {fmt(s.travel)} · {s.routes.length}{" "}
            {s.routes.length === 1 ? "route" : "routes"}
          </h3>
          {s.routes.map((a, i) => (
            <button
              className={"route-option " + (s.ri === i ? "chosen" : "")}
              key={i}
              onClick={() => {
                set({ ri: i });
                fit(a);
              }}
            >
              <div>
                <b>{a.name}</b>
                <small>{meters(a.meters)}</small>
              </div>
              <strong>{minutes(a.seconds)}</strong>
            </button>
          ))}
          <Metrics
            items={[
              [
                "Est. arrival",
                clock(
                  (s.replay || Date.now()) + r.seconds * 1000,
                  false,
                  zone(),
                ),
              ],
              [
                observed && r.coverage < 0.9999
                  ? "Covered delay only"
                  : "Est. traffic delay",
                observed ? minutes(r.delay) : "Unknown",
              ],
              ["Tolls", r.toll ? "Toll section" : "Unknown"],
              [
                "Est. fuel",
                fuel ? (r.meters / 1000 / fuel).toFixed(2) + " L" : "–",
              ],
            ]}
          />
          <small>
            {r.provider} ·{" "}
            {observed
              ? s.source +
                " · observed speeds cover " +
                (r.coverage * 100).toFixed(1) +
                "% of distance. Remaining speeds are estimates"
              : "Estimated road speeds"}
            {fuel ? " · " + fuel + " km/L" : ""}. Check restrictions before
            travel.
          </small>
          <button className="primary" onClick={preview}>
            <Play />
            3D route preview
          </button>
          <div className="actions">
            <button
              onClick={() => {
                const { start, end, travel } = s;
                store(
                  "saved",
                  saved < 0
                    ? [{ start, end, travel }, ...s.saved]
                    : s.saved.filter((v, i) => i !== saved),
                );
                toast(saved < 0 ? "Route saved" : "Route removed");
              }}
            >
              <Bookmark fill={saved >= 0 ? "currentColor" : "none"} />
              {saved < 0 ? "Save route" : "Saved"}
            </button>
            <button onClick={() => plan()}>Recalculate</button>
          </div>
        </>
      )}
    </Sheet>
  );
}
