import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalog, checkReply, describeBacking, findProduct } from "../src/index.ts";
import { checkReplies, parseCheckArgs, splitReplies } from "../src/check.ts";

const fridge = findProduct("fridge-650")!;
const mixed = "It holds 650 litres.\nIt never breaks and costs 999 dirhams.\n\nIt is 91.2 cm wide.\n";
const cli = (args: string[], input?: string) =>
  spawnSync(process.execPath, ["src/cli.ts", "check", ...args], { input, encoding: "utf8" });

test("arguments are parsed in any order", () => {
  const a = parseCheckArgs(["--json", "hello", "--product", "fridge-650", "world"]);
  assert.deepEqual(a, { json: true, explain: false, product: "fridge-650", reply: "hello world" });
});

test("replies are split by line, skipping blanks and carriage returns", () => {
  assert.deepEqual(splitReplies("a\r\n\n  \nb\n"), ["a", "b"]);
});

test("json output has one object per reply", () => {
  const replies = splitReplies(mixed);
  const result = checkReplies(replies, [fridge], true);
  const rows = result.output.split("\n").map((l) => JSON.parse(l));
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.ok), [true, false, true]);
  assert.deepEqual(rows[1].violations.map((v: { rule: string }) => v.rule).sort(), ["absolute-claim", "price"]);
  assert.equal(rows[0].reply, "It holds 650 litres.");
  assert.equal(result.blocked, true);
});

test("a single reply keeps the original text output", () => {
  assert.equal(checkReplies(["It holds 650 litres."], [fridge], false).output, "OK: this reply can be spoken.");
});

test("a file of mixed replies exits 1 and names the bad line", () => {
  const file = join(mkdtempSync(join(tmpdir(), "ag-")), "replies.txt");
  writeFileSync(file, mixed);
  const r = cli(["--file", file, "--product", "fridge-650"]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /OK \(line 1\)/);
  assert.match(r.stdout, /BLOCKED \(line 2\)/);
  assert.match(r.stdout, /\[price\]/);
});

test("standard input works when no reply is given", () => {
  const r = cli(["--json", "--product", "fridge-650"], mixed);
  assert.equal(r.status, 1);
  assert.equal(r.stdout.trim().split("\n").length, 3);
  const clean = cli(["--json", "--product", "fridge-650"], "It holds 650 litres.\n");
  assert.equal(clean.status, 0);
  assert.equal(JSON.parse(clean.stdout).ok, true);
});

test("a missing file and empty input are usage errors", () => {
  assert.equal(cli(["--file", "/nonexistent/x.txt"]).status, 2);
  assert.equal(cli([], "\n\n").status, 2);
});

test("the argument form still works", () => {
  const r = cli(["It never breaks and costs 999 dirhams", "--product", "fridge-650"]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^BLOCKED:/);
  assert.ok(catalog.length > 0);
});

test("checkReply returns the spec line behind each figure", () => {
  const v = checkReply("It holds 650 litres and is 91.2 cm wide.", [fridge]);
  assert.equal(v.ok, true);
  assert.deepEqual(v.backing, [
    { excerpt: "650 litres", value: 650, unit: "l", label: "Capacity", productId: "fridge-650" },
    { excerpt: "91.2 cm", value: 91.2, unit: "cm", label: "Width", productId: "fridge-650" },
  ]);
  assert.equal(describeBacking(v.backing[0]!), "650 litres -> Capacity: 650 l (fridge-650)");
});

test("a blocked figure has no backing, and a policy figure says so", () => {
  assert.deepEqual(checkReply("It runs at 20 dB.", [fridge]).backing, []);
  const v = checkReply("It leaves 4 cm free.", [fridge], { allowedNumbers: [{ value: 4, unit: "cm" }] });
  assert.equal(v.ok, true);
  assert.equal(v.backing[0]!.label, "Allowed by policy");
  assert.equal(v.backing[0]!.productId, undefined);
  assert.equal(describeBacking(v.backing[0]!), "4 cm -> Allowed by policy: 4 cm");
});

test("--explain lists the backing in text and json", () => {
  const text = cli(["It holds 650 litres.", "--product", "fridge-650", "--explain"]);
  assert.equal(text.status, 0);
  assert.equal(text.stdout.trim(), "OK: this reply can be spoken.\n  backed: 650 litres -> Capacity: 650 l (fridge-650)");
  const json = JSON.parse(cli(["It holds 650 litres.", "--product", "fridge-650", "--explain", "--json"]).stdout);
  assert.equal(json.backing[0].label, "Capacity");
  const plain = JSON.parse(cli(["It holds 650 litres.", "--product", "fridge-650", "--json"]).stdout);
  assert.equal("backing" in plain, false);
  assert.doesNotMatch(cli(["It holds 650 litres.", "--product", "fridge-650"]).stdout, /backed/);
});
