import { Router } from "./router.js";
let router;
self.onmessage = ({ data: d }) => {
  if (d.roads) router = new Router(d.roads);
  if (d.start)
    self.postMessage({
      id: d.id,
      routes: router.routes(d.start, d.end, d.mode, d.flows),
    });
};
