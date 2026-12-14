import assert from "node:assert/strict";
import test from "node:test";
import worker, { PilotQuota } from "./worker.mjs";

function requestPlan({ existingParagraph = false } = {}){
  const origin = "https://pilot.test";
  const blocks = ["A title", "continued", "Some body text", "More body text"].map((text, index) => ({
    id:`b${index + 1}`, text, current:index < 2 ? "H1" : "P",
    box:[10, index * 40, 250, index * 40 + 30], existing:existingParagraph && index === 2
  }));
  const request = new Request(`${origin}/assist`, {
    method:"POST",
    headers:{ Origin:origin, Authorization:"Bearer test-invite" },
    body:JSON.stringify({ planVersion:2, context:{ direction:"ltr", precedingHeading:null },
      image:"data:image/jpeg;base64,/9j/2Q==", blocks })
  });
  return worker.fetch(request, {
    ALLOWED_ORIGINS:origin, PILOT_KEYS:'["test-invite"]', PILOT_QUOTA_MODE:"provider",
    AI:{ async run(){ return { response:{ tags:[[["b1", "b2"], "H1"], [["b3", "b4"], "P"]] } }; } }
  });
}

test("keeps the grouped heading when a model also groups new paragraph blocks", async () => {
  const response = await requestPlan();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { tags:[[["b1", "b2"], "H1"], [["b3"], "P"], [["b4"], "P"]] });
});

test("rejects a model group that includes an existing tag", async () => {
  const response = await requestPlan({ existingParagraph:true });
  assert.equal(response.status, 502);
});

test("caps anonymous requests independently for each Cloudflare client address", async () => {
  const origin = "https://pilot.test";
  const buckets = new Map();
  let inferences = 0;
  const env = {
    PILOT_PUBLIC_ORIGIN:origin, PILOT_IP_HASH_KEY:"test-only-hash-key", PILOT_QUOTA_MODE:"provider",
    AI:{ async run(){ inferences++; return { response:{ tags:[["b1", "P"]] } }; } },
    QUOTA:{
      idFromName:name => name,
      get(name){
        assert.match(name, /^ip:[0-9a-f]{64}$/);
        if (!buckets.has(name)){
          const data = new Map();
          let pending = Promise.resolve();
          const quota = new PilotQuota({ storage:{ transaction(fn){
            const result = pending.then(() => fn({ get:key => data.get(key), put:(key, value) => data.set(key, value) }));
            pending = result.catch(() => {});
            return result;
          } } }, env);
          buckets.set(name, { data, fetch:(url, init) => quota.fetch(new Request(url, init)) });
        }
        return buckets.get(name);
      }
    }
  };
  const page = { image:"data:image/jpeg;base64,/9j/2Q==", blocks:[{ id:"b1", text:"Test", current:"P", box:[0,0,100,100] }] };
  const send = (ip, { caller = origin, body = page } = {}) => worker.fetch(new Request(`${origin}/assist`, {
    method:"POST", headers:{ Origin:caller, "CF-Connecting-IP":ip, "X-Forwarded-For":"192.0.2.100" },
    body:JSON.stringify(body)
  }), env);

  assert.equal((await send("192.0.2.1", { caller:"https://other.test" })).status, 403);
  assert.equal((await send("192.0.2.1", { body:{} })).status, 400);
  assert.equal(buckets.size, 0);

  const requests = await Promise.all(Array.from({ length:31 }, () => send("192.0.2.1")));
  assert.equal(requests.filter(result => result.status === 200).length, 30);
  const limited = requests.find(result => result.status === 429);
  assert.equal((await limited.json()).code, "ip_daily_limit");
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
  assert.equal(inferences, 30);

  const firstAddress = buckets.values().next().value;
  assert.equal((await send("192.0.2.2")).status, 200);
  firstAddress.data.get("usage").day--;
  assert.equal((await send("192.0.2.1")).status, 200);
  assert.equal(inferences, 32);
});

test("reports the Workers AI daily allowance separately from the app quota", async () => {
  const origin = "https://pilot.test";
  const response = await worker.fetch(new Request(`${origin}/assist`, {
    method:"POST", headers:{ Origin:origin, Authorization:"Bearer test-invite" },
    body:JSON.stringify({ image:"data:image/jpeg;base64,/9j/2Q==", blocks:[{ id:"b1", text:"Test", current:"P", box:[0,0,100,100] }] })
  }), {
    ALLOWED_ORIGINS:origin, PILOT_KEYS:'["test-invite"]', PILOT_QUOTA_MODE:"provider",
    AI:{ async run(){ throw new Error("AiError: 3036: Account limited"); } }
  });
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, "provider_daily_limit");
});
