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
} from "./vehicles.js";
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
function Car({ v }) {
  const s = useS(),
    r = net.byId.get(v.road),
    f = s.flows.get(v.road);
  return (
    <Sheet title={categories[v.type]} cls="tracking" back="vehicles">
      <div className="between">
        <b>{v.id}</b>
        <span className={"status-tag " + (v.authorized ? "live" : "")}>
          {v.authorized ? "Authorized GPS" : "Simulated"}
        </span>
      </div>
      <Model v={v} />
      <div className="between">
        <b>{r ? named(r) : "Road unknown"}</b>
        <strong>{Math.round(v.speed)} km/h</strong>
      </div>
      <Metrics
        items={[
          ["Direction", compass(v.angle)],
          ["Traffic", f ? levels[level(f)] : "Unknown"],
          ["Position source", v.authorized ? "GPS feed" : "Simulation"],
          ["Last updated", clock(v.timestamp || Date.now(), true)],
        ]}
      />
      <small>
        {s.source} ·{" "}
        {v.authorized ? "Consented position" : "Representative vehicle"}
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
      <button
        className="link block"
        onClick={() => {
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
    [gps, tab] = useState(s.gps),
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
      <div className="actions">
        <button
          className={!gps ? "selected" : ""}
          onClick={() => {
            disconnect();
            tab(false);
            change("");
          }}
        >
          Simulation
        </button>
        <button className={gps ? "selected" : ""} onClick={() => tab(true)}>
          Live GPS
        </button>
      </div>
      {gps ? (
        <>
          <p>
            Only authorized, consenting vehicles can appear here. Simulated cars
            stay on the map until a GPS session starts.
          </p>
          {api && s.mode !== "live" ? (
            <button className="link" onClick={() => panel("sources")}>
              Select Live traffic in Data sources
            </button>
          ) : api ? (
            <>
              {s.gps && (
                <button
                  className="link"
                  onClick={() => {
                    disconnect();
                    tab(false);
                  }}
                >
                  Disconnect GPS
                </button>
              )}
              <input
                type="password"
                placeholder="Viewer token"
                autoComplete="off"
                value={token}
                onChange={(e) => change(e.target.value)}
              />
              <button
                className="primary"
                disabled={!token}
                onClick={() => {
                  startGPS(token);
                  change("");
                }}
              >
                Connect GPS
              </button>
            </>
          ) : (
            <small>No authorized GPS service is configured.</small>
          )}
        </>
      ) : (
        <>
          <p>
            {s.mode === "demo"
              ? "Simulated vehicles use demo traffic on real streets."
              : "Simulated vehicles use observed speeds on matched roads."}{" "}
            Each vehicle is a representation, never an individual GPS track.
          </p>
          <div className="actions">
            <button onClick={() => set({ paused: !s.paused })}>
              {s.paused ? <Play /> : <Pause />}
              {s.paused ? "Resume" : "Pause"}
            </button>
            {[1, 2, 4].map((rate) => (
              <button
                key={rate}
                className={s.rate === rate ? "selected" : ""}
                onClick={() => set({ rate })}
              >
                {rate}×
              </button>
            ))}
          </div>
        </>
      )}
      <hr />
      <Toggle value={s.showCars} change={() => set({ showCars: !s.showCars })}>
        Show vehicles
      </Toggle>
      {gps === s.gps && s.showCars && (
        <>
          <h3>In view · {s.carCount}</h3>
          {!list.length && (
            <small>
              {s.gps
                ? "Waiting for authorized positions."
                : "Zoom into a coloured road in Bhubaneswar to see traffic."}
            </small>
          )}
          {list.map((v) => (
            <button key={v.id} className="row" onClick={() => choose(v)}>
              <span className="symbol">
                <CarFront />
              </span>
              <div>
                <b>{categories[v.type]}</b>
                <small>{v.id}</small>
              </div>
              <b style={{ marginLeft: "auto" }}>{Math.round(v.speed)} km/h</b>
              <ChevronRight />
            </button>
          ))}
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
      r?.ids?.some((i) => s.flows.has(i)),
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
              ["Traffic delay", observed ? minutes(r.delay) : "Unknown"],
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
              ? s.source + " on covered segments"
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
