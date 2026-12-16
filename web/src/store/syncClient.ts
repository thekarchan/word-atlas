import { useSyncExternalStore } from "react";
import { flush, store } from "./store";
import { captureBaseline, mergeProgress } from "./syncMerge";
import { isBaseline, isReview, MAX_BATCH, OPEN_DATASET } from "./syncWire";
import type { Baseline, ReviewEvent } from "./syncWire";

type Device = { id: string; label: string; created_at: number };
type Link = { deviceId: string; profileId: string; active: boolean };
type View = {
  connected: boolean;
  busy: boolean;
  last: number | null;
  error: string;
  deviceId?: string;
};
const KEY = "word-atlas:sync-link";
const LOG = "word-atlas:sync-review:";
const BACKUP = "word-atlas:pre-sync-backup";
const getLink = (): Link | undefined => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null") || undefined;
  } catch {
    return undefined;
  }
};
const putLink = (value: Link) =>
  localStorage.setItem(KEY, JSON.stringify(value));
let view: View = {
  connected: !!getLink()?.active,
  busy: false,
  last: null,
  error: "",
  deviceId: getLink()?.deviceId,
};
const listeners = new Set<() => void>();
let cachedEvents: ReviewEvent[] = [];
let cursor = 0;
let cachedProfile: string | undefined;
let rerun = false;

function update(part: Partial<View>) {
  view = { ...view, ...part };
  listeners.forEach((l) => l());
}
export function useSyncStatus() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => view,
  );
}

const messages: Record<string, string> = {
  code: "配对码已失效或不正确，请检查或生成新的配对码。",
  disconnected: "此浏览器已解除配对。可重新连接已有进度。",
  connected: "此浏览器已连接。需要换一份进度时，请先解除配对。",
  rate: "配对或开通尝试过多，请稍后再试。",
  disabled: "此环境还未启用云同步，本机进度未受影响。",
  invalid: "同步数据无法读取，本机进度未受影响。",
};
async function api<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`/api/sync/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw new Error(messages.disabled);
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401) {
      const l = getLink();
      if (l?.active) putLink({ ...l, active: false });
      update({ connected: false });
    }
    throw new Error(
      messages[data.error as string] ?? "同步暂时不可用，本机进度仍保留。",
    );
  }
  return data as T;
}

function pending(profile: string): ReviewEvent[] {
  const prefix = LOG + profile + ":";
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .flatMap((k) => {
      try {
        const e: unknown = JSON.parse(localStorage.getItem(k) || "null");
        return isReview(e) ? [e] : [];
      } catch {
        return [];
      }
    });
}
export function noteReview(e: ReviewEvent) {
  const l = getLink();
  if (!l || store.get().progress.datasetId !== OPEN_DATASET) return;
  try {
    localStorage.setItem(LOG + l.profileId + ":" + e.id, JSON.stringify(e));
  } catch {
    update({
      error: "浏览器空间不足，离线同步队列写入失败；请先导出本机备份。",
    });
    return;
  }
  if (l.active) queueSync();
}

let timer: ReturnType<typeof setTimeout> | undefined;
function queueSync() {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), 700);
}

export async function syncNow() {
  const link = getLink();
  if (
    !link?.active ||
    store.get().progress.datasetId !== OPEN_DATASET ||
    !navigator.onLine
  )
    return;
  if (view.busy) {
    rerun = true;
    return;
  }
  update({ busy: true, error: "" });
  try {
    if (cachedProfile !== link.profileId) {
      cachedProfile = link.profileId;
      cachedEvents = [];
      cursor = 0;
    }
    const local = pending(link.profileId);
    const accepted: string[] = [];
    for (let i = 0; i < local.length; i += MAX_BATCH) {
      const sent = await api<{ accepted: string[] }>("events", {
        events: local.slice(i, i + MAX_BATCH),
      });
      accepted.push(...sent.accepted);
    }
    const { baselines } = await api<{ baselines: Baseline[] }>("pull", {
      cursor: 0,
      baselines: true,
    });
    if (!Array.isArray(baselines) || !baselines.every(isBaseline))
      throw new Error(messages.invalid);
    let res;
    let turns = 0;
    do {
      res = await api<{ events: ReviewEvent[]; cursor: number; more: boolean }>(
        "pull",
        { cursor },
      );
      if (
        !Array.isArray(res.events) ||
        !res.events.every((x) => isReview(x)) ||
        res.cursor < cursor ||
        (res.more && res.cursor === cursor)
      )
        throw new Error(messages.invalid);
      cachedEvents.push(...res.events);
      cursor = res.cursor;
      ++turns;
    } while (res.more && turns < 80);
    if (res.more) {
      rerun = true;
      return;
    }
    const latest = getLink();
    if (
      !latest?.active ||
      latest.profileId !== link.profileId ||
      store.get().progress.datasetId !== OPEN_DATASET
    )
      return;
    const before = store.get().progress;
    const merged = mergeProgress(baselines, [
      ...cachedEvents,
      ...pending(link.profileId),
    ]);
    const nextDays = { ...merged.days };
    for (const [day, d] of Object.entries(before.days)) {
      if (d.t)
        nextDays[day] = {
          ...(nextDays[day] ?? { n: 0, r: 0, c: 0, t: 0 }),
          t: d.t,
        };
    }
    if (
      JSON.stringify(before.cards) !== JSON.stringify(merged.cards) ||
      JSON.stringify(before.days) !== JSON.stringify(nextDays)
    ) {
      store.progress((p) => ({ ...p, cards: merged.cards, days: nextDays }));
      flush();
    }
    if (!store.get().saveError) {
      const known = new Set(cachedEvents.map((e) => e.id));
      for (const id of accepted)
        if (known.has(id))
          localStorage.removeItem(LOG + link.profileId + ":" + id);
    }
    update({
      last: Date.now(),
      connected: true,
      error: "",
      deviceId: link.deviceId,
    });
  } catch (e) {
    update({
      error:
        e instanceof Error && Object.values(messages).includes(e.message)
          ? e.message
          : "同步暂时不可用，本机进度仍保留。",
    });
  } finally {
    update({ busy: false });
    if (rerun) {
      rerun = false;
      queueSync();
    }
  }
}

export async function enroll(
  action: "create" | "join",
  label: string,
  code?: string,
) {
  const { progress } = store.get();
  if (progress.datasetId !== OPEN_DATASET)
    throw new Error("私人词库不支持云同步。");
  if (view.busy || getLink()?.active) throw new Error(messages.connected);
  update({ busy: true, error: "" });
  try {
    const prior = getLink();
    const baseline = captureBaseline(progress);
    // Abort rather than merging when the safety copy cannot be saved.
    const data = JSON.stringify({
      app: "word-atlas",
      version: 2,
      exported: new Date().toISOString(),
      progress: { ...progress, session: null },
      settings: store.get().settings,
    });
    localStorage.setItem(BACKUP, data);
    flush();
    const link = await api<{
      profileId: string;
      deviceId: string;
      recovery?: string;
    }>(action, { label, code, baseline, previousProfile: prior?.profileId });
    putLink({
      profileId: link.profileId,
      deviceId: link.deviceId,
      active: true,
    });
    update({ connected: true, deviceId: link.deviceId, error: "" });
    return link.recovery;
  } finally {
    update({ busy: false });
    if (getLink()?.active) queueSync();
  }
}

export const getPairCode = async () =>
  (await api<{ code: string }>("pair")).code;
export const resetRecovery = async () =>
  (await api<{ recovery: string }>("recovery")).recovery;
export const getDevices = async () =>
  (await api<{ devices: Device[] }>("devices")).devices;
export const revokeDevice = (deviceId: string) => api("revoke", { deviceId });
export const getSafetyCopy = () => localStorage.getItem(BACKUP);
export function forgetLocalSyncHistory() {
  const link = getLink();
  if (!link || link.active) return;
  for (const k of Object.keys(localStorage))
    if (k.startsWith(LOG + link.profileId + ":")) localStorage.removeItem(k);
  localStorage.removeItem(KEY);
}
export async function leave(deleteCloud = false) {
  const link = getLink();
  await api(deleteCloud ? "delete" : "leave");
  if (link) putLink({ ...link, active: false });
  if (deleteCloud) forgetLocalSyncHistory();
  cachedEvents = [];
  cursor = 0;
  cachedProfile = undefined;
  update({ connected: false, last: null, error: "", deviceId: undefined });
}

export function watchSync() {
  const focus = () => {
    if (document.visibilityState === "visible") void syncNow();
  };
  const timer = setInterval(focus, 45_000);
  const resub = store.subscribe(() => {
    if (
      store.get().progress.datasetId === OPEN_DATASET &&
      getLink()?.active &&
      !view.last &&
      !view.busy
    )
      queueSync();
  });
  const storage = (e: StorageEvent) => {
    if (e.key === KEY) {
      update({
        connected: !!getLink()?.active,
        deviceId: getLink()?.deviceId,
        last: null,
      });
      focus();
    }
  };
  window.addEventListener("online", focus);
  window.addEventListener("focus", focus);
  window.addEventListener("storage", storage);
  document.addEventListener("visibilitychange", focus);
  focus();
  return () => {
    resub();
    clearInterval(timer);
    window.removeEventListener("online", focus);
    window.removeEventListener("focus", focus);
    window.removeEventListener("storage", storage);
    document.removeEventListener("visibilitychange", focus);
  };
}
