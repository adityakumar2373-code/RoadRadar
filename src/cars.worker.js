import { Simulation } from "./sim.js";
let sim, paused, rate, running;
self.onmessage = ({ data: d }) => {
  if (d.roads) sim = new Simulation(d.roads, d.objects);
  if (d.view) sim.update(d.view, d.flows);
  paused = d.paused;
  rate = d.rate;
  running = d.running;
};
setInterval(() => {
  if (!sim?.view || !running) return;
  if (!paused) for (let n = 0; n < rate; n++) sim.tick(1 / 15);
  else if (!sim.refresh) {
    sim.populate();
    sim.refresh = 1;
  }
  self.postMessage({
    cars: sim.active.map((a) => a.car),
    signals: [...sim.signals.values()]
      .filter((s) => sim.match(s.coord, sim.view.box))
      .map((s) => [s.coord, sim.red(s, 0)]),
  });
}, 1000 / 15);
