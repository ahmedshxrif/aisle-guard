// A streaming checker for spoken assistants. Text arrives in pieces; each complete sentence is
// checked on its own and released only if it passes. The first bad sentence stops the stream:
// it and everything after it are held back, because a spoken reply cannot be taken back.

import type { Product } from "./catalog.ts";
import { checkReply, defaultPolicy, type Policy, type Violation } from "./guardrails.ts";

export interface StreamUpdate {
  /** Sentences that passed and may be spoken now, in order. */
  released: string[];
  /** True once a sentence has broken a rule. Nothing more is released after that. */
  blocked: boolean;
  /** Why the stream was blocked. Empty until then. */
  violations: Violation[];
}

export interface StreamChecker {
  /** Add the next piece of text and get back any sentences that can now be spoken. */
  push(chunk: string): StreamUpdate;
  /** Call when the text is finished. The unfinished last sentence is checked and released too. */
  end(): StreamUpdate;
}

export function createStreamChecker(products: Product[], policy: Partial<Policy> = {}): StreamChecker {
  const rules: Policy = { ...defaultPolicy, ...policy };
  // Each sentence is checked alone, so the length rule is counted here across the whole stream.
  const perSentence: Partial<Policy> = { ...policy, maxSentences: Infinity };
  let buffer = "";
  let releasedCount = 0;
  let violations: Violation[] = [];

  function judge(sentence: string, out: string[]): void {
    if (violations.length > 0 || !/\w/.test(sentence)) return;
    const verdict = checkReply(sentence, products, perSentence);
    if (!verdict.ok) {
      violations = verdict.violations;
    } else if (releasedCount >= rules.maxSentences && !rules.disabledRules.includes("too-long")) {
      violations = [{ rule: "too-long", excerpt: `more than ${rules.maxSentences} sentences`, detail: `Keep spoken replies to ${rules.maxSentences} sentences or fewer.` }];
    } else {
      releasedCount++;
      out.push(sentence);
    }
  }

  function update(released: string[]): StreamUpdate {
    return { released, blocked: violations.length > 0, violations: [...violations] };
  }

  return {
    push(chunk) {
      const released: string[] = [];
      if (violations.length > 0) return update(released);
      buffer += chunk;
      // A sentence is complete once whitespace follows its end mark, so "91.2 cm" is not split.
      const parts = buffer.split(/(?<=[.!?])\s+/);
      buffer = parts.pop() ?? "";
      for (const part of parts) judge(part.trim(), released);
      if (violations.length > 0) buffer = "";
      return update(released);
    },
    end() {
      const released: string[] = [];
      const rest = buffer.trim();
      buffer = "";
      judge(rest, released);
      return update(released);
    },
  };
}
