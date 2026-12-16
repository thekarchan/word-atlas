import type { CardState, Grade } from "./srs";
import type { DayStat } from "./store";

export type Baseline = {
  cards: Record<string, CardState>;
  days: Record<string, DayStat>;
};
export type ReviewEvent = {
  id: string;
  word: string;
  at: number;
  day: string;
  grade: Grade;
  retention: number;
  correct: boolean;
  newWord: boolean;
};

export const OPEN_DATASET = "word-atlas-open";
export const MAX_BATCH = 60;
export const MAX_BODY = 1_600_000;
export const PAGE_SIZE = 300;
export const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const num = (x: unknown, min: number, max: number) =>
  typeof x === "number" && Number.isFinite(x) && x >= min && x <= max;
const keys = (x: Record<string, unknown>, allowed: string[]) =>
  Object.keys(x).every((k) => allowed.includes(k));
const word = (s: unknown) =>
  typeof s === "string" &&
  /^[a-z0-9][a-z0-9.'_-]{0,79}$/.test(s) &&
  s !== "constructor" &&
  s !== "prototype";
const day = (s: unknown) =>
  typeof s === "string" && /^20\d\d-\d\d-\d\d$/.test(s);

function card(x: unknown): x is CardState {
  return (
    isObj(x) &&
    keys(x, [
      "due",
      "s",
      "d",
      "el",
      "sd",
      "ls",
      "reps",
      "lapses",
      "st",
      "seen",
      "last",
    ]) &&
    num(x.due, 0, 8640000000000000) &&
    num(x.seen, 0, 8640000000000000) &&
    (x.last === undefined || num(x.last, 0, 8640000000000000)) &&
    num(x.s, 0, 1e9) &&
    num(x.d, 0, 11) &&
    num(x.el, 0, 1e9) &&
    num(x.sd, 0, 1e9) &&
    num(x.ls, 0, 1e9) &&
    num(x.reps, 0, 1e9) &&
    num(x.lapses, 0, 1e9) &&
    [0, 1, 2, 3].includes(x.st as number)
  );
}

export function isBaseline(x: unknown): x is Baseline {
  return (
    isObj(x) &&
    keys(x, ["cards", "days"]) &&
    isObj(x.cards) &&
    isObj(x.days) &&
    Object.keys(x.cards).length <= 10000 &&
    Object.keys(x.days).length <= 10000 &&
    Object.entries(x.cards).every(([k, v]) => word(k) && card(v)) &&
    Object.entries(x.days).every(
      ([k, v]) =>
        day(k) &&
        isObj(v) &&
        keys(v, ["n", "r", "c", "t"]) &&
        num(v.n, 0, 1e6) &&
        num(v.r, 0, 1e6) &&
        num(v.c, 0, v.r as number) &&
        v.t === 0,
    )
  );
}

export function isReview(x: unknown, now = Date.now()): x is ReviewEvent {
  return (
    isObj(x) &&
    keys(x, [
      "id",
      "word",
      "at",
      "day",
      "grade",
      "retention",
      "correct",
      "newWord",
    ]) &&
    typeof x.id === "string" &&
    /^[a-f0-9-]{36}$/.test(x.id) &&
    word(x.word) &&
    day(x.day) &&
    num(x.at, 1, now + 86400000) &&
    [1, 2, 3, 4].includes(x.grade as number) &&
    num(x.retention, 0.7, 0.97) &&
    typeof x.correct === "boolean" &&
    typeof x.newWord === "boolean"
  );
}
