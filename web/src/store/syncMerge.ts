import { review } from "./srs";
import type { Progress } from "./store";
import type { Baseline, ReviewEvent } from "./syncWire";

export function captureBaseline(p: Progress): Baseline {
  return {
    cards: p.cards,
    days: Object.fromEntries(
      Object.entries(p.days).map(([day, d]) => [day, { ...d, t: 0 }]),
    ),
  };
}

// Old backups contain snapshots, not event history. Keep the newest card per
// word and the single most complete daily count, never add those histories.
export function mergeProgress(base: Baseline[], reviews: ReviewEvent[]) {
  const cards: Progress["cards"] = Object.create(null);
  const days: Progress["days"] = Object.create(null);
  const cutoffs: Record<string, number> = Object.create(null);
  const time = (c: Progress["cards"][string]) => c.last ?? c.seen;
  for (const b of base) {
    for (const [id, c] of Object.entries(b.cards)) {
      const prev = cards[id];
      if (
        !prev ||
        time(c) > time(prev) ||
        (time(c) === time(prev) &&
          (c.reps > prev.reps ||
            (c.reps === prev.reps && JSON.stringify(c) > JSON.stringify(prev))))
      ) {
        cards[id] = c;
        cutoffs[id] = time(c);
      }
    }
    for (const [day, d] of Object.entries(b.days)) {
      const old = days[day];
      if (
        !old ||
        d.r > old.r ||
        (d.r === old.r && (d.c > old.c || (d.c === old.c && d.n > old.n)))
      )
        days[day] = { ...d, t: 0 };
    }
  }
  const seen = new Set<string>();
  for (const e of [...reviews].sort(
    (a, b) => a.at - b.at || a.id.localeCompare(b.id),
  )) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    // A separately imported snapshot can be newer than an event. It is not
    // possible to reconstruct the exact overlapping history before enrollment.
    if (e.at <= (cutoffs[e.word] ?? 0)) continue;
    const wasNew = !cards[e.word];
    cards[e.word] = review(cards[e.word], e.grade, e.at, e.retention);
    const d = days[e.day] ?? { n: 0, r: 0, c: 0, t: 0 };
    days[e.day] = {
      ...d,
      n: d.n + Number(wasNew && e.newWord),
      r: d.r + 1,
      c: d.c + Number(e.correct),
    };
  }
  return { cards, days };
}
