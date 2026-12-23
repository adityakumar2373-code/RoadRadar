import React, { useState, useEffect } from "react";
import {
  X,
  MapPin,
  History,
  Search,
  CloudOff,
  CloudSun,
  CloudRain,
  Cloud,
  CloudLightning,
  CloudFog,
  Sun,
  Milestone,
  CarFront,
  Construction,
  TriangleAlert,
  TrafficCone,
  Signpost,
  Ban,
  Users,
} from "lucide-react";
import { get, useS, panel, store, city, set } from "./store.js";
import { landmarks, search, fmt } from "./geo.js";
import { go, view } from "./map.js";
const dict = {
  "Search city, road or landmark": [
    "शहर, सड़क या स्थल खोजें",
    "ସହର, ରାସ୍ତା ବା ସ୍ଥାନ ଖୋଜନ୍ତୁ",
  ],
  Traffic: ["यातायात", "ଟ୍ରାଫିକ୍"],
  Incidents: ["घटनाएँ", "ଘଟଣା"],
  Vehicles: ["वाहन", "ଗାଡ଼ି"],
  Routes: ["मार्ग", "ମାର୍ଗ"],
  Saved: ["सहेजे गए", "ସଞ୍ଚିତ"],
  Replay: ["प्लेबैक", "ପ୍ଲେବ୍ୟାକ୍"],
  Settings: ["सेटिंग्स", "ସେଟିଂସ୍"],
  Layers: ["परतें", "ସ୍ତର"],
  Directions: ["दिशाएँ", "ଦିଗ"],
  Language: ["भाषा", "ଭାଷା"],
  "Traffic flow": ["यातायात प्रवाह", "ଟ୍ରାଫିକ୍ ପ୍ରବାହ"],
  Fast: ["तेज़", "ଦ୍ରୁତ"],
  Slow: ["धीमा", "ଧୀର"],
  "Traffic overview": ["यातायात स्थिति", "ଟ୍ରାଫିକ୍ ସ୍ଥିତି"],
  "Avg. speed": ["औसत गति", "ହାରାହାରି ଗତି"],
  Congestion: ["भीड़", "ଭିଡ଼"],
  Updated: ["अपडेट", "ଅପଡେଟ୍"],
  "Map layers": ["नक्शे की परतें", "ମାନଚିତ୍ର ସ୍ତର"],
  "Map type": ["नक्शा प्रकार", "ମାନଚିତ୍ର ପ୍ରକାର"],
  "Dark mode": ["डार्क मोड", "ଡାର୍କ ମୋଡ୍"],
  "Popular places": ["लोकप्रिय स्थान", "ଲୋକପ୍ରିୟ ସ୍ଥାନ"],
  "Recent searches": ["हाल की खोजें", "ସାମ୍ପ୍ରତିକ ସନ୍ଧାନ"],
  Search: ["खोजें", "ଖୋଜନ୍ତୁ"],
  "3D buildings": ["3D इमारतें", "3D କୋଠା"],
  Weather: ["मौसम", "ପାଣିପାଗ"],
  "Current location": ["मेरा स्थान", "ବର୍ତ୍ତମାନ ସ୍ଥାନ"],
  "Route planner": ["यात्रा योजना", "ମାର୍ଗ ଯୋଜନା"],
  "Find routes": ["मार्ग खोजें", "ମାର୍ଗ ଖୋଜନ୍ତୁ"],
  "Starting point": ["प्रस्थान", "ଆରମ୍ଭ"],
  Destination: ["गंतव्य", "ଗନ୍ତବ୍ୟ"],
  Demo: ["डेमो", "ଡେମୋ"],
  "Report incident": ["घटना की सूचना", "ଘଟଣା ରିପୋର୍ଟ"],
  "Map labels": ["स्थान के नाम", "ସ୍ଥାନର ନାମ"],
  "Share map": ["नक्शा साझा करें", "ମାନଚିତ୍ର ସେୟାର"],
  "Traffic alerts": ["यातायात अलर्ट", "ଟ୍ରାଫିକ୍ ସତର୍କତା"],
  Closed: ["बंद", "ବନ୍ଦ"],
  Save: ["सहेजें", "ସଞ୍ଚୟ"],
  "Data sources": ["डेटा स्रोत", "ତଥ୍ୟ ଉତ୍ସ"],
  "Traffic replay": ["ट्रैफिक रीप्ले", "ଟ୍ରାଫିକ୍ ରିପ୍ଲେ"],
  "Traffic insights": ["यातायात विश्लेषण", "ଟ୍ରାଫିକ୍ ବିଶ୍ଳେଷଣ"],
};
export function t(n) {
  return get().lang === "en"
    ? n
    : (dict[n]?.[get().lang === "hi" ? 0 : 1] ?? n);
}
export function Icon({ title, children, action, active = false, cls = "" }) {
  return (
    <button
      type="button"
      className={"icon " + (active ? "active " : "") + cls}
      aria-label={title}
      title={title}
      onClick={action}
    >
      {children}
    </button>
  );
}
export function Toggle({ value, change, children }) {
  return (
    <button
      className="toggle"
      role="switch"
      aria-checked={value}
      onClick={change}
    >
      {children}
      <span className={"switch " + (value ? "on" : "")} />
    </button>
  );
}
export function Sheet({
  title,
  children,
  right = false,
  back = null,
  cls = "",
}) {
  return (
    <section
      className={"sheet glass " + (right ? "right " : "") + cls}
      aria-label={title}
    >
      <header>
        <h2>{t(title)}</h2>
        <Icon title="Close" action={() => panel(back)}>
          <X />
        </Icon>
      </header>
      <div className="body">{children}</div>
    </section>
  );
}
export function Row({ place, action, icon }) {
  return (
    <button className="row" onClick={action}>
      <span className="symbol">
        {icon || (place.kind === "road" ? <Milestone /> : <MapPin />)}
      </span>
      <div>
        <b>{place.name}</b>
        <small>{fmt(place.kind)}</small>
      </div>
    </button>
  );
}
export function Metrics({ items }) {
  return (
    <div className="metrics">
      {items.map(([k, v]) => (
        <span key={k}>
          {k}
          <b>{v}</b>
        </span>
      ))}
    </div>
  );
}
export function Finder({ pick = go, placeholder }) {
  const s = useS(),
    [q, query] = useState(""),
    [more, add] = useState([]),
    [status, msg] = useState("");
  const rows = q ? search(q, city) : [],
    matches = q
      ? [...rows, ...more].slice(0, 8)
      : s.recents.length
        ? s.recents
        : landmarks.slice(0, 5);
  useEffect(() => {
    add([]);
    msg("");
    if (q.trim().length < 3 || rows.length >= 4) return;
    const ctrl = new AbortController();
    const id = setTimeout(async () => {
      msg("Searching…");
      try {
        const r = await fetch(
          (import.meta.env.VITE_PHOTON_URL || "https://photon.komoot.io/api/") +
            "?limit=6&lang=en&lat=20.28&lon=85.83&q=" +
            encodeURIComponent(q),
          { signal: ctrl.signal },
        );
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!ctrl.signal.aborted) {
          msg("");
          add(
            data.features
              .map(({ geometry, properties: p }) => ({
                name: [
                  p.name || p.street,
                  p.city && p.name !== p.city ? p.city : "",
                  p.country,
                ]
                  .filter(Boolean)
                  .join(", "),
                kind: p.osm_value || p.type || "place",
                coord: geometry.coordinates,
              }))
              .filter((p) => p.name),
          );
        }
      } catch {
        if (!ctrl.signal.aborted)
          msg(
            "Online search unavailable. Try a local road, city, or coordinates.",
          );
      }
    }, 580);
    return () => {
      ctrl.abort();
      clearTimeout(id);
    };
  }, [q]);
  return (
    <>
      <div className="input">
        <Search />
        <input
          autoFocus
          placeholder={placeholder || t("Search city, road or landmark")}
          value={q}
          onChange={(e) => query(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches[0]) pick(matches[0]);
          }}
        />
        {q && (
          <Icon title="Clear" action={() => query("")}>
            <X />
          </Icon>
        )}
      </div>
      <div className="between">
        <h3>
          {q
            ? "Search results"
            : s.recents.length
              ? t("Recent searches")
              : t("Popular places")}
        </h3>
        {!q && s.recents.length > 0 && (
          <button className="link" onClick={() => store("recents", [])}>
            Clear
          </button>
        )}
      </div>
      {matches.map((p, i) => (
        <Row
          key={i}
          place={p}
          action={() => pick(p)}
          icon={!q && s.recents.length ? <History /> : undefined}
        />
      ))}
      {!matches.length && (
        <p>
          {status ||
            "No local results. Try another spelling or latitude, longitude."}
        </p>
      )}
    </>
  );
}
export function WeatherIcon({ code }) {
  return code == null ? (
    <CloudOff />
  ) : code === 0 ? (
    <Sun color="#f4ab15" fill="#ffbe36" />
  ) : code <= 2 ? (
    <CloudSun color="#f3a21b" fill="#fff2ba" />
  ) : code === 3 ? (
    <Cloud color="#8798b2" fill="#d5e0ee" />
  ) : code <= 48 ? (
    <CloudFog />
  ) : code >= 95 ? (
    <CloudLightning />
  ) : (
    <CloudRain color="#4780ce" />
  );
}
export const incidentIcon = (k) =>
  ({
    Accident: CarFront,
    Construction,
    "Traffic jam": TriangleAlert,
    Breakdown: TrafficCone,
    "Road closure": Ban,
    Waterlogging: CloudRain,
    Diversion: Signpost,
    "Public event": Users,
    Weather: CloudLightning,
  })[k] || TriangleAlert;
export const incidentColor = (i) =>
  i.kind === "Road closure"
    ? "#313648"
    : i.severity === "High"
      ? "#f03c48"
      : i.kind === "Waterlogging"
        ? "#2380ed"
        : i.kind === "Diversion"
          ? "#6c5cd5"
          : "#ff9226";
export function inspect(i) {
  panel("incident", i);
  view(i.coord, Math.max(15.25, get().zoom), 0, 0);
}
export function EventRow({ item: i }) {
  const I = incidentIcon(i.kind);
  return (
    <button className="row" onClick={() => inspect(i)}>
      <span
        className="symbol"
        style={{ background: incidentColor(i), color: "white" }}
      >
        <I />
      </span>
      <div>
        <b>{i.kind}</b>
        <small>{i.name}</small>
      </div>
      <small style={{ marginLeft: "auto", whiteSpace: "nowrap" }}>
        {i.delay ? "+" + i.delay + " min" : i.severity}
      </small>
    </button>
  );
}
