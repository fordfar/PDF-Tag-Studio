import assert from "node:assert/strict";
import test from "node:test";
import worker, { PilotQuota } from "./worker.mjs";

function requestPlan({ existingParagraph = false, sample, run } = {}){
  const origin = "https://pilot.test";
  const blocks = ["A title", "continued", "Some body text", "More body text"].map((text, index) => ({
    id:`b${index + 1}`, text, current:index < 2 ? "H1" : "P",
    box:[10, index * 40, 250, index * 40 + 30], existing:existingParagraph && index === 2
  }));
  const request = new Request(`${origin}/assist`, {
    method:"POST",
    headers:{ Origin:origin, Authorization:"Bearer test-invite" },
    body:JSON.stringify({ planVersion:2, context:{ direction:"ltr", precedingHeading:null },
      image:"data:image/jpeg;base64,/9j/2Q==", blocks:sample || blocks })
  });
  return worker.fetch(request, {
    ALLOWED_ORIGINS:origin, PILOT_KEYS:'["test-invite"]', PILOT_QUOTA_MODE:"provider",
    AI:{ run:run || (async () => ({ response:{ tags:[[["b1", "b2"], "H1"], [["b3", "b4"], "P"]] } })) }
  });
}

function requestDocument({ pages, run }){
  const origin = "https://pilot.test";
  const request = new Request(`${origin}/assist`, {
    method:"POST",
    headers:{ Origin:origin, Authorization:"Bearer test-invite" },
    body:JSON.stringify({ planVersion:3, pages })
  });
  return worker.fetch(request, {
    ALLOWED_ORIGINS:origin, PILOT_KEYS:'["test-invite"]', PILOT_QUOTA_MODE:"provider",
    AI:{ run:run || (async () => ({ response:{ pages:pages.map(page => ({
      index:page.index, tags:page.blocks.map(block => [[block.id], "P"])
    })) } })) }
  });
}

const documentPage = (index, blocks) => ({
  index, context:{ direction:"ltr", precedingHeading:null },
  image:"data:image/jpeg;base64,/9j/2Q==", blocks
});

test("analyzes multiple document pages and validates page-local block IDs", async () => {
  const pages = [
    documentPage(0, [block("b1", "Soil basics", "P", [0,0,500,40]), block("b2", "Test before fertilizing.", "P", [0,50,500,90])]),
    documentPage(1, [block("b1", "Questions? Contact your local garden center.", "P", [0,0,600,40])])
  ];
  const response = await requestDocument({ pages, run:async (model, input) => {
    assert.equal(input.messages[1].content.filter(part => part.type === "image_url").length, 2);
    return { response:{ pages:[
      { index:1, tags:[[["b1"], "P"]] },
      { index:0, tags:[[["b1", "b2"], "H1"]] }
    ] } };
  } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { pages:[
    { index:0, tags:[[["b1", "b2"], "H1"]] },
    { index:1, tags:[[["b1"], "P"]] }
  ] });
});

test("rejects incomplete or duplicate document page plans", async () => {
  const pages = [
    documentPage(0, [block("b1", "First page", "P", [0,0,500,40])]),
    documentPage(1, [block("b1", "Second page", "P", [0,0,500,40])])
  ];
  for (const responsePages of [
    [{ index:0, tags:[[["b1"], "P"]] }],
    [{ index:0, tags:[[["b1"], "P"]] }, { index:0, tags:[[["b1"], "P"]] }]
  ]){
    const response = await requestDocument({ pages, run:async () => ({ response:{ pages:responsePages } }) });
    assert.equal(response.status, 502);
    assert.equal((await response.json()).code, "invalid_tag_plan");
  }
});

test("limits document batches by page count and total text blocks", async () => {
  const tooManyPages = Array.from({ length:5 }, (_, i) =>
    documentPage(i, [block("b1", `Page ${i}`, "P", [0,0,500,40])]));
  const tooManyBlocks = [documentPage(0, Array.from({ length:97 }, (_, i) =>
    block(`b${i+1}`, `Text ${i}`, "P", [0,i,500,i+1])))];
  assert.equal((await requestDocument({ pages:tooManyPages })).status, 400);
  assert.equal((await requestDocument({ pages:tooManyBlocks })).status, 400);
});

test("keeps the grouped heading when a model also groups new paragraph blocks", async () => {
  const response = await requestPlan();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { tags:[[["b1", "b2"], "H1"], [["b3"], "P"], [["b4"], "P"]] });
});

test("rejects a model group that includes an existing tag", async () => {
  const response = await requestPlan({ existingParagraph:true });
  assert.equal(response.status, 502);
});

const block = (id, text, current, box, lineCount = 1) => ({ id, text, current, box, lineCount, existing:false });

test("groups consecutive centered title lines and keeps the body separate", async () => {
  const sample = [
    block("b1", "CITY GARDENS", "H1", [263, 129, 737, 176]),
    block("b2", "IN SMALL", "H2", [348, 185, 652, 233]),
    block("b3", "SPACES", "P", [393, 244, 607, 285]),
    block("b4", "Use a windowsill or balcony to grow edible plants.", "P", [88, 409, 727, 448], 2)
  ];
  const response = await requestPlan({ sample, run:async () => ({ response:{ tags:[[["b1", "b2", "b3", "b4"], "H1"]] } }) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { tags:[[["b1", "b2", "b3"], "H1"], [["b4"], "P"]] });
});

test("splits the observed AI column groups into headings and paragraphs in reading order", async () => {
  const sample = [
    block("b1", "Rainy-Day Market Guide", "H1", [78, 44, 793, 87]),
    block("b2", "A visitor guide for the covered weekend market.", "P", [78, 109, 554, 126]),
    block("b3", "Arriving", "H2", [78, 182, 226, 209]),
    block("b4", "During the market", "H2", [549, 182, 889, 209]),
    block("b5", "Use the entrance beside the bus stop. The path from the curb is covered.", "P", [78, 228, 453, 267], 2),
    block("b6", "The first aisle is for produce. The second aisle has crafts.", "P", [549, 228, 829, 267], 2),
    block("b7", "Look for seating near the far wall. Keep the center aisle clear.", "P", [549, 324, 881, 363], 2),
    block("b8", "Tip: The information desk has a large-print map and spare bags.", "P", [95, 335, 402, 372], 2),
    block("b9", "Ask the desk about lost items. The desk closes at the final bell.", "P", [549, 419, 865, 458], 2),
    block("b10", "If you brought an umbrella, fold it before entering the covered area.", "P", [78, 440, 411, 479], 2),
    block("b11", "Visitor information | Market guide", "P", [78, 692, 364, 706])
  ];
  const tags = [[['b1'], 'H1'], [['b2'], 'P'], [['b3','b5','b8','b10'], 'H2'], [['b4','b6','b7','b9'], 'H2'], [['b11'], 'P']];
  const result = await requestPlan({ sample, run:async () => ({ response:{ tags } }) });
  assert.equal(result.status, 200);
  const ordered = [0, 1, 2, 4, 7, 9, 3, 5, 6, 8, 10];
  assert.deepEqual(await result.json(), { tags:ordered.map(index => [[sample[index].id], sample[index].current]) });
});

test("keeps aligned prose, distant headings and other columns outside a heading group", async () => {
  const sample = [
    block("b1", "Directions", "H2", [40, 120, 290, 155]),
    block("b2", "Enter by the side door.", "P", [40, 164, 290, 184]),
    block("b3", "Opening hours", "H2", [40, 300, 290, 335]),
    block("b4", "Market notes", "H2", [580, 354, 800, 389])
  ];
  const plans = [
    [[['b1', 'b2'], 'H2'], [['b3'], 'H2'], [['b4'], 'H2']],
    [[['b1'], 'H2'], [['b2'], 'P'], [['b3', 'b4'], 'H2']],
    [[['b1', 'b3'], 'H2'], [['b2'], 'P'], [['b4'], 'H2']]
  ];
  for (const tags of plans){
    const response = await requestPlan({ sample, run:async () => ({ response:{ tags } }) });
    const byId = new Map(sample.map(item => [item.id, item.current]));
    assert.deepEqual(await response.json(), { tags:tags.flatMap(([ids]) => ids.map(id => [[id], byId.get(id)])) });
  }
});

test("distinguishes a provider failure, invalid JSON and an incomplete plan", async () => {
  const cases = [
    [async () => { throw new Error("Synthetic provider failure"); }, "model_request_failed"],
    [async () => ({ response:'{"tags":[' }), "invalid_plan_json"],
    [async () => ({ response:{ tags:[[["b1"], "H1"]] } }), "invalid_tag_plan"]
  ];
  for (const [run, code] of cases){
    const response = await requestPlan({ run });
    assert.equal(response.status, 502);
    assert.equal((await response.json()).code, code);
  }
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
