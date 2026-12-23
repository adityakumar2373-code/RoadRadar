import { dist } from "./geo.js";

// Keep only counters and the preceding fix. Never store a location trail.
export function startTrip() {
  return { metres: 0, seconds: 0, stopped: 0, speedSeconds: 0, gaps: 0 };
}

export function extendTrip(t, a, b) {
  if (!a || b.timestamp <= a.timestamp) return t;
  const seconds = (b.timestamp - a.timestamp) / 1000;
  const gap = () => ({ ...t, gaps: t.gaps + 1 });
  if (
    seconds > 15 ||
    ![a, b].every(
      (p) => Number.isFinite(p.accuracy) && p.accuracy >= 0 && p.accuracy <= 40,
    )
  )
    return gap();
  const distance = dist(a.coord, b.coord);
  const noise = a.accuracy + b.accuracy;
  if (distance > seconds * 70 + noise) return gap();
  const speeds = [a.speed, b.speed];
  const measured = speeds.every(
    (v) => Number.isFinite(v) && v >= 0 && v <= 250,
  );
  // A missing speed and overlapping accuracy circles tell us nothing about motion.
  if (!measured && distance <= noise) return gap();
  const metres = measured ? ((a.speed + b.speed) * seconds) / 7.2 : distance;
  return {
    ...t,
    metres: t.metres + metres,
    seconds: t.seconds + seconds,
    speedSeconds: t.speedSeconds + (measured ? seconds : 0),
    stopped: t.stopped + (measured && Math.max(...speeds) < 2 ? seconds : 0),
  };
}

export function duration(seconds) {
  const s = Math.round(seconds);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
