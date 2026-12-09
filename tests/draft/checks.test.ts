import { describe, expect, it } from "vitest";
import { copyChecks } from "../../src/draft/index.ts";

const opts = { maxWords: 20, bannedWords: ["stellar"] };
const failing = (text: string, o = opts) => copyChecks(text, o).filter((c) => !c.passed).map((c) => c.id);

describe("copyChecks", () => {
  it("returns the six checks in a fixed order, each with a one-line detail", () => {
    const checks = copyChecks("Hi Sam, can I send you my CV?", opts);
    expect(checks.map((c) => c.id)).toEqual([
      "word-limit",
      "no-em-dash",
      "banned-words",
      "no-placeholders",
      "no-exclamation-runs",
      "plain-start",
    ]);
    expect(checks.every((c) => c.passed && c.detail.length > 0 && !c.detail.includes("\n"))).toBe(true);
  });

  const table: [string, string, string[]][] = [
    ["clean note", "Hi Sam, can I send you my CV?", []],
    ["em dash", "Hi Sam \u2014 can I send you my CV?", ["no-em-dash"]],
    ["spaced en dash", "Hi Sam \u2013 can I send you my CV?", ["no-em-dash"]],
    ["en dash in a range is fine", "I have 2019\u20132022 of experience.", []],
    ["hype word", "A revolutionary product.", ["banned-words"]],
    ["hype word is case-insensitive", "We LEVERAGE data.", ["banned-words"]],
    ["hyphenated hype phrase", "A cutting-edge team.", ["banned-words"]],
    ["filler phrase", "I hope this finds you well.", ["banned-words"]],
    ["pipeline banned word", "A stellar team.", ["banned-words"]],
    ["whole words only", "Leveraged and ninjas are different words, and so is unlocking.", []],
    ["curly placeholder", "Hi {name}, hello.", ["no-placeholders"]],
    ["square placeholder", "Hi [Name], hello.", ["no-placeholders"]],
    ["TODO", "Hi Sam, TODO add detail.", ["no-placeholders"]],
    ["todo inside a word is fine", "Hi Sam, I like todoist.", []],
    ["one exclamation", "Congrats on the round!", []],
    ["two exclamations apart", "Congrats! Great news!", ["no-exclamation-runs"]],
    ["exclamation run", "Congrats!!", ["no-exclamation-runs"]],
    ["stock opener", "Dear Sir/Madam, hello.", ["plain-start"]],
    ["to whom", "To whom it may concern, hello.", ["plain-start"]],
    ["dear person is fine", "Dear Alex, hello.", []],
  ];
  it.each(table)("%s", (_name, text, expected) => {
    expect(failing(text)).toEqual(expected);
  });

  it("counts words and reports the overshoot", () => {
    const text = Array.from({ length: 25 }, () => "word").join(" ");
    const check = copyChecks(text, opts).find((c) => c.id === "word-limit");
    expect(check?.passed).toBe(false);
    expect(check?.detail).toBe("25 words, 5 over the limit of 20");
    expect(copyChecks("word ".repeat(20), opts)[0]?.passed).toBe(true);
  });

  it("names the banned words it found", () => {
    const check = copyChecks("A seamless, stellar rockstar.", opts).find((c) => c.id === "banned-words");
    expect(check?.detail).toBe("found: seamless, rockstar, stellar");
  });

  it("treats pipeline banned words as plain text, not patterns", () => {
    expect(failing("Any text at all.", { maxWords: 20, bannedWords: ["(a+)+$", ".*"] })).toEqual([]);
  });
});
