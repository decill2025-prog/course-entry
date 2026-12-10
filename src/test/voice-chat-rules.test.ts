import { describe, expect, it } from "vitest";
import { buildChatSystemPrompt, cleanChat, DEEPGRAM_TTS_MODELS, isGhostTranscript, isGreeting, speechText, validateQuizQuestions } from "@/lib/ai.functions";

describe("Nexus chat greeting", () => {
  it("treats hi as a greeting", () => expect(isGreeting("hi")).toBe(true));
  it("treats how far as a greeting", () => expect(isGreeting("How far?")).toBe(true));
  it("does not treat a study question as a greeting", () => expect(isGreeting("hi explain recursion")).toBe(false));
});
describe("speech-to-text silence filter", () => {
  it("drops a lone 'Thank you'", () => expect(isGhostTranscript("Thank you.")).toBe(true));
  it("keeps real speech", () => expect(isGhostTranscript("Thank you, now explain Ohm's law")).toBe(false));
});
describe("chat code blocks", () => {
  it("keeps fenced code intact for copying", () => {
    const t = cleanChat("Use this:\n```python\nprint('hi')\n```");
    expect(t).toContain("```python");
    expect(t).toContain("print('hi')");
  });
  it("strips markdown noise from prose", () => expect(cleanChat("a **bold** idea")).toBe("a bold idea"));
  it("never reads code aloud", () => expect(speechText("Look:\n```js\nlet x = 1;\n```")).not.toContain("let x"));
});

describe("cross-course coding and speech voice", () => {
  it("offers requested Python help to Forestry students", () => {
    const prompt = buildChatSystemPrompt("Forestry", "200L");
    expect(prompt).toContain("For any course");
    expect(prompt).toContain("including Python when suitable");
    expect(prompt).toContain("forestry inventory");
  });
  it("uses the requested Aura-2 voice with a Deepgram backup", () => {
    expect(DEEPGRAM_TTS_MODELS).toEqual(["aura-2-athena-en", "aura-2-asteria-en"]);
  });
});

describe("quiz safety checks", () => {
  const question = { q: "Which option is correct?", options: ["A", "B", "C", "D"], answer: 1, why: "The lesson states B." };
  it("accepts exactly four well-formed questions", () => expect(validateQuizQuestions([question, question, question, question])).toHaveLength(4));
  it("rejects an answer index outside the choices", () => expect(validateQuizQuestions([{ ...question, answer: 4 }, question, question, question])).toEqual([]));
  it("rejects duplicate choices that could make answers ambiguous", () => expect(validateQuizQuestions([{ ...question, options: ["A", "A", "C", "D"] }, question, question, question])).toEqual([]));
});

import { speakable } from "@/lib/ai.functions";
import { nextTopic } from "@/lib/feed-engine";
import { describe as d2, it as i2, expect as e2 } from "vitest";
d2("final fixes", () => {
  i2("voice text has no slashes or e.g.", () => { e2(speakable("Input/output, e.g. a mouse")).toBe("Input or output, for example a mouse"); });
  i2("daily topic changes each day and is the same for coursemates", () => {
    const a = nextTopic("100 Level", "B.Sc Computer Science", "Computing", new Set(), new Date("2026-11-05"));
    const b = nextTopic("100 Level", "B.Sc Computer Science", "Computing", new Set(), new Date("2026-11-05"));
    const c = nextTopic("100 Level", "B.Sc Computer Science", "Computing", new Set(), new Date("2026-11-06"));
    e2(a).toEqual(b); e2(a).not.toEqual(c);
  });
});
