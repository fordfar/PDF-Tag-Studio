import assert from "node:assert/strict";
import test from "node:test";
import worker from "./worker.mjs";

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
