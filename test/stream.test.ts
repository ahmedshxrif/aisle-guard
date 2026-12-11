import { test } from "node:test";
import assert from "node:assert/strict";
import { createStreamChecker, findProduct } from "../src/index.ts";

const fridge = findProduct("fridge-650")!;

test("a clean first sentence is released before the reply is finished", () => {
  const s = createStreamChecker([fridge]);
  assert.deepEqual(s.push("It holds 650 litres. It is").released, ["It holds 650 litres."]);
  assert.deepEqual(s.push(" quiet too.").released, []);
  const last = s.end();
  assert.deepEqual(last.released, ["It is quiet too."]);
  assert.equal(last.blocked, false);
});

test("a bad second sentence is held back", () => {
  const s = createStreamChecker([fridge]);
  const first = s.push("It holds 650 litres. It never breaks and costs 999 dirhams. ");
  assert.deepEqual(first.released, ["It holds 650 litres."]);
  assert.equal(first.blocked, true);
  assert.deepEqual(first.violations.map((v) => v.rule).sort(), ["absolute-claim", "price"]);
});

test("nothing is released after a block, even clean sentences", () => {
  const s = createStreamChecker([fridge]);
  s.push("It costs 999 dirhams. ");
  const next = s.push("It holds 650 litres. More text. ");
  assert.deepEqual(next.released, []);
  assert.equal(next.blocked, true);
  assert.deepEqual(s.end().released, []);
});

test("a sentence is not released until its end is seen", () => {
  const s = createStreamChecker([fridge]);
  assert.deepEqual(s.push("It holds 650 litres.").released, []);
  assert.deepEqual(s.end().released, ["It holds 650 litres."]);
});

test("a decimal point does not end a sentence", () => {
  const s = createStreamChecker([fridge]);
  assert.deepEqual(s.push("It is 91.").released, []);
  assert.deepEqual(s.push("2 cm wide. ").released, ["It is 91.2 cm wide."]);
});

test("text split into single characters gives the same result", () => {
  const text = "It holds 650 litres. It is 91.2 cm wide. Lifetime warranty. ";
  const s = createStreamChecker([fridge]);
  const released: string[] = [];
  let blocked = false;
  for (const ch of text) {
    const u = s.push(ch);
    released.push(...u.released);
    blocked = u.blocked;
  }
  assert.deepEqual(released, ["It holds 650 litres.", "It is 91.2 cm wide."]);
  assert.equal(blocked, true);
});

test("a fourth sentence is held back by the length rule", () => {
  const s = createStreamChecker([fridge]);
  const u = s.push("It is big. It is quiet. It is white. It is tall. ");
  assert.equal(u.released.length, 3);
  assert.deepEqual(u.violations.map((v) => v.rule), ["too-long"]);
});

test("the policy is honoured", () => {
  const s = createStreamChecker([fridge], { competitors: ["Acme"], maxSentences: 1 });
  assert.equal(s.push("Better than Acme. ").blocked, true);
  const t = createStreamChecker([fridge], { maxSentences: 1 });
  assert.equal(t.push("It is big. It is quiet. ").released.length, 1);
});

test("an unfinished bad sentence is blocked when the text ends", () => {
  const s = createStreamChecker([fridge]);
  s.push("It holds 650 litres. It lasts forever");
  const last = s.end();
  assert.equal(last.blocked, true);
  assert.deepEqual(last.released, []);
});

test("blank text releases nothing and is not blocked", () => {
  const s = createStreamChecker([fridge]);
  assert.equal(s.push("  \n ").blocked, false);
  assert.deepEqual(s.end(), { released: [], blocked: false, violations: [] });
});

test("a stream with too-long disabled releases more sentences than maxSentences", () => {
  const text = "It is quiet. It is roomy. It is neat. It is light. ";
  const strict = createStreamChecker([], {});
  assert.equal(strict.push(text).blocked, true);
  const open = createStreamChecker([], { disabledRules: ["too-long"] });
  const update = open.push(text);
  assert.equal(update.blocked, false);
  assert.equal(update.released.length, 4);
});
