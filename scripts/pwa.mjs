import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
const files = readdirSync("dist", { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== "sw.js")
  .map((f) => (f.parentPath + "/" + f.name).replaceAll("\\", "/").slice(4))
  .sort();
const digest = createHash("sha256");
for (const f of files) digest.update(f).update(readFileSync("dist" + f));
const core = files.filter(
  (f) =>
    !f.startsWith("/models/") &&
    (!f.startsWith("/data/") || f === "/data/city.bin") &&
    (!f.includes(".woff2") || f.includes("-latin-")),
);
writeFileSync(
  "dist/sw.js",
  `
const version="roadradar-${digest.digest("hex").slice(0, 14)}",files=new Set(${JSON.stringify(files)})
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(${JSON.stringify(core)})).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('roadradar-')&&k!==version).map(k=>caches.delete(k)))).then(()=>clients.claim())))
self.addEventListener('fetch',e=>{
 const req=e.request,u=new URL(req.url),file=u.pathname==='/'?'/index.html':u.pathname
 if(req.method!=='GET'||u.origin!==location.origin||!files.has(file)||req.headers.has('authorization'))return
 e.respondWith(caches.open(version).then(async c=>{
 const saved=await c.match(file)
 if(saved)return saved
 const r=await fetch(req)
 if(r.ok)await c.put(file,r.clone())
 return r
 }))
})
`,
);
