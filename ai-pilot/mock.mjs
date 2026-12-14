import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import worker, { PilotQuota } from "./worker.mjs";

const port = Number(process.env.PORT || 3002);
const host = process.env.LISTEN_HOST || "127.0.0.1";
const origin = process.env.MOCK_ORIGIN || `http://127.0.0.1:${port}`;
const key = "local-mock";
const assets = new URL("../", import.meta.url);
let pending = Promise.resolve();
const records = new Map();
const env = {
  ALLOWED_ORIGINS:origin, PILOT_KEYS:JSON.stringify([key]), DAILY_LIMIT:"2", TESTER_DAILY_LIMIT:"2",
  AI:{ async run(_model, { messages }) {
    const layout = JSON.parse(messages[1].content[0].text);
    if (Array.isArray(layout.pages)){
      return { response:{ pages:layout.pages.map(page => ({
        index:page.index, tags:page.blocks.map(({ id, current }) => [[id], current])
      })) } };
    }
    return { response:{ tags:layout.blocks.map(({ id, current }) => [[id], current]) } };
  }}
};
const quota = new PilotQuota({ storage:{
  transaction(fn){
    const tx = { get:async k => structuredClone(records.get(k)), put:async (k,v) => records.set(k, structuredClone(v)) };
    const next = pending.then(() => fn(tx));
    pending = next.catch(() => {});
    return next;
  }
}}, env);
env.QUOTA = { idFromName:name => name, get:() => ({ fetch:(url, init) => quota.fetch(new Request(url, init)) }) };

createServer(async (req, res) => {
  try {
    const path = new URL(req.url, origin).pathname;
    if (path === "/assist"){
      const body = req.method === "POST" ? Readable.toWeb(req) : undefined;
      const response = await worker.fetch(new Request(origin + path, {
        method:req.method, headers:req.headers, body, ...(body ? { duplex:"half" } : {})
      }), env);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      return res.end(await response.text());
    }
    const file = path === "/" ? "index.html" : path.slice(1);
    if (file !== "index.html" && file !== "pdf.png" && !/^images\/[a-z0-9_.-]+$/i.test(file)){
      res.writeHead(404).end(); return;
    }
    const mime = { html:"text/html", png:"image/png", svg:"image/svg+xml", ico:"image/x-icon", webmanifest:"application/manifest+json" };
    const data = await readFile(new URL(file, assets));
    res.writeHead(200, { "Content-Type":mime[file.split(".").pop()] || "application/octet-stream" });
    res.end(file === "index.html" ? data.toString().replace("<body>", "<body data-ai-mock>") : data);
  } catch { res.writeHead(500).end(); }
}).listen(port, host, () => {
  console.log(`Mock pilot: ${origin}/?ai-pilot=${encodeURIComponent(origin + "/assist")}`);
  console.log(`Mock access key: ${key}. Two batch requests per run.`);
});
