import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeProgress, captureBaseline } from "./syncMerge";
import { emptyProgress } from "./store";
import { review, Rating } from "./srs";
import { isBaseline, isReview } from "./syncWire";
import type { ReviewEvent } from "./syncWire";

const day = "2026-12-16",
  at = Date.UTC(2026, 11, 16, 1);
const a = review(undefined, Rating.Good, at - 90000);
const b = review(undefined, Rating.Again, at - 80000);
const older = {
  cards: { apple: a },
  days: { [day]: { n: 1, c: 1, r: 1, t: 0 } },
};
const newer = {
  cards: { apple: b, pear: a },
  days: { [day]: { n: 2, c: 1, r: 2, t: 0 } },
};
const e: ReviewEvent = {
  id: "00000000-0000-4000-8000-000000000001",
  word: "apple",
  day,
  at,
  grade: Rating.Good,
  retention: 0.9,
  correct: true,
  newWord: false,
};
test("two legacy devices: retain both vocabularies, newest same-word snapshot, do not sum counters", () => {
  const got = mergeProgress([older, newer], []);
  assert.deepEqual({ ...got.cards }, { apple: b, pear: a });
  assert.equal(got.days[day].r, 2);
  assert.deepEqual(got, mergeProgress([newer, older], []));
});
test("duplicate offline events and reversed arrivals converge without double counting", () => {
  const second: ReviewEvent = {
    ...e,
    id: "00000000-0000-4000-8000-000000000002",
    at: at + 60000,
    grade: Rating.Easy,
  };
  const one = mergeProgress([newer], [second, e, e]);
  const two = mergeProgress([newer], [e, second]);
  assert.deepEqual(one, two);
  assert.deepEqual(
    one.cards.apple,
    review(review(b, e.grade, e.at), second.grade, second.at),
  );
  assert.equal(one.days[day].r, 4);
});
test("baseline uploads exclude private progress fields and scrub study time", () => {
  const p = emptyProgress("word-atlas-open");
  p.days[day] = { n: 1, r: 1, c: 1, t: 50 };
  p.bookmarks = ["apple"];
  const result = captureBaseline(p);
  assert.deepEqual(Object.keys(result).sort(), ["cards", "days"]);
  assert.equal(result.days[day].t, 0);
  assert.ok(isBaseline(result));
  assert.equal(isBaseline({ ...result, session: {} }), false);
  assert.equal(
    isReview({ ...e, value: "do not send answer content" }, at),
    false,
  );
});
