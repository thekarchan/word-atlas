import type { Atlas } from "../atlas/types";
import { go } from "../lib/router";
import { cue } from "../lib/sound";
import { buildSession } from "./session";
import { dayKey, store } from "./store";

export function startJourney(atlas: Atlas, opts?: { reviewOnly?: boolean; extra?: number }) {
  const { settings, progress } = store.get();
  if (!progress.session || progress.session.finished) {
    const today = progress.days[dayKey()];
    const plan = opts?.extra ? { ...settings, dailyNew: (today?.n ?? 0) + opts.extra } : settings;
    const session = buildSession(atlas, progress, plan, { reviewOnly: opts?.reviewOnly });
    if (!session.steps.length) return false;
    store.progress((state) => ({ ...state, session }));
  }
  if (settings.sfx) void cue("start");
  go({ page: "learn" });
  return true;
}
