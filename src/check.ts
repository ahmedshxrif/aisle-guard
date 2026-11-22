// The logic behind `aisle-guard check`, kept apart from the CLI so tests can call it directly.

import { checkReply, describeBacking, type Policy, type Verdict } from "./guardrails.ts";
import type { Product } from "./catalog.ts";

export interface CheckArgs {
  product?: string;
  file?: string;
  catalog?: string;
  policy?: string;
  json: boolean;
  explain: boolean;
  reply: string;
}

export function parseCheckArgs(args: string[]): CheckArgs {
  const parsed: CheckArgs = { json: false, explain: false, reply: "" };
  const words: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--json") parsed.json = true;
    else if (arg === "--explain") parsed.explain = true;
    else if (arg === "--product") parsed.product = args[++i] ?? "";
    else if (arg === "--file") parsed.file = args[++i] ?? "";
    else if (arg === "--catalog") parsed.catalog = args[++i] ?? "";
    else if (arg === "--policy") parsed.policy = args[++i] ?? "";
    else words.push(arg);
  }
  parsed.reply = words.join(" ");
  return parsed;
}

// One reply per line. Blank lines are skipped, and so is a stray \r from a Windows file.
export function splitReplies(text: string): string[] {
  return text.split("\n").map((line) => line.replace(/\r$/, "")).filter((line) => line.trim() !== "");
}

export interface CheckResult {
  output: string;
  blocked: boolean;
}

// Shape documented in the README: one object per reply, one per line.
// With --explain each object also carries "backing": the spec line behind every figure that passed.
export function formatJson(replies: string[], verdicts: Verdict[], explain = false): string {
  return replies
    .map((reply, i) => JSON.stringify({ reply, ok: verdicts[i]!.ok, violations: verdicts[i]!.violations, ...(explain && { backing: verdicts[i]!.backing }) }))
    .join("\n");
}

function formatText(replies: string[], verdicts: Verdict[], explain = false): string {
  const lines: string[] = [];
  const several = replies.length > 1;
  verdicts.forEach((verdict, i) => {
    const label = several ? ` (line ${i + 1}) ${replies[i]}` : "";
    if (verdict.ok) {
      lines.push(several ? `OK${label}` : "OK: this reply can be spoken.");
    } else {
      lines.push(several ? `BLOCKED${label}` : "BLOCKED:");
      for (const v of verdict.violations) lines.push(`  [${v.rule}] "${v.excerpt}" - ${v.detail}`);
    }
    if (explain) for (const b of verdict.backing) lines.push(`  backed: ${describeBacking(b)}`);
  });
  return lines.join("\n");
}

export function checkReplies(replies: string[], products: Product[], json: boolean, policy: Partial<Policy> = {}, explain = false): CheckResult {
  const verdicts = replies.map((reply) => checkReply(reply, products, policy));
  return {
    output: json ? formatJson(replies, verdicts, explain) : formatText(replies, verdicts, explain),
    blocked: verdicts.some((v) => !v.ok),
  };
}

// `chat` takes the same two files as `check`.
export function parseChatArgs(args: string[]): { catalog?: string; policy?: string } {
  const { catalog, policy } = parseCheckArgs(args);
  return { ...(catalog !== undefined && { catalog }), ...(policy !== undefined && { policy }) };
}
