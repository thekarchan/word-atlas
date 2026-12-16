import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.SYNC_TEST_URL || "http://127.0.0.1:8788";
if (
  !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin) &&
  !process.env.ALLOW_ISOLATED_PREVIEW
) {
  throw new Error(
    "Refusing to create test data outside local or explicitly isolated preview.",
  );
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox"],
});
const storageKey = "word-atlas:v2:word-atlas-open";
const makeState = (key, at) => ({
  version: 2,
  datasetId: "word-atlas-open",
  cards: {
    [key]: {
      due: at + 60_000,
      s: 1,
      d: 5,
      el: 0,
      sd: 0,
      ls: 0,
      reps: 1,
      lapses: 0,
      st: 1,
      last: at,
      seen: at,
    },
  },
  bookmarks: [],
  days: {},
  typing: [],
  session: null,
  mistakes: [],
});
async function prepare(name, key, viewport) {
  const ctx = await browser.newContext({ viewport });
  // Static test data: no external media or actual user data.
  await ctx.route("https://assets.hellokar.org/**", (r) => r.abort());
  if (key)
    await ctx.addInitScript(
      ({ storageKey, state }) => {
        if (!localStorage.getItem(storageKey))
          localStorage.setItem(storageKey, JSON.stringify(state));
        if (!localStorage.getItem("word-atlas:settings"))
          localStorage.setItem(
            "word-atlas:settings",
            JSON.stringify({
              onboarded: true,
              startupMotion: false,
              autoplay: false,
              sfx: false,
              ambience: "off",
            }),
          );
      },
      { storageKey, state: makeState(key, Date.now() - 180_000) },
    );
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  await page.goto(origin + "/#/me");
  await page.getByRole("heading", { name: "进度同步" }).waitFor();
  await page.getByLabel("设备名称").fill(name);
  return { ctx, page };
}
async function api(ctx, path, body = {}) {
  return ctx.request.post(origin + "/api/sync/" + path, {
    data: body,
    headers: { origin },
  });
}
const checkKeys = async (page, keys) => {
  await page.waitForFunction(
    ({ key, keys }) => {
      const p = JSON.parse(localStorage.getItem(key) || "{}");
      return keys.every((k) => Object.hasOwn(p.cards ?? {}, k));
    },
    { key: storageKey, keys },
  );
};
try {
  const mac = await prepare("Mac", "library", { width: 1280, height: 800 });
  const phone = await prepare("iPhone", "thursday", {
    width: 390,
    height: 844,
  });
  const ipad = await prepare("iPad", "book", { width: 820, height: 1180 });
  const privateSession = await browser.newContext();
  assert.equal(
    (await api(privateSession, "pull", { cursor: 0 })).status(),
    401,
  );
  await mac.page.getByRole("button", { name: "开启同步", exact: true }).click();
  await mac.page.getByText("请保存恢复码。", { exact: false }).waitFor();
  await mac.page.getByRole("button", { name: "配对另一台设备" }).click();
  const copy = mac.page.getByRole("button", { name: "复制配对码" });
  await copy.waitFor();
  const card = mac.page.locator(".sync-secret").filter({ has: copy });
  const pair = await card.locator("code").innerText();
  assert.equal(await card.locator("img").count(), 0);
  await mac.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await copy.click();
  await card.getByText("已复制").waitFor();
  assert.equal(await mac.page.evaluate(() => navigator.clipboard.readText()), pair);
  await phone.page.getByRole("button", { name: "连接已有进度" }).click();
  await phone.page.getByLabel("配对码或恢复码").fill(pair);
  await phone.page.getByRole("button", { name: "连接", exact: true }).click();
  await checkKeys(phone.page, ["library", "thursday"]);
  await mac.page.getByRole("button", { name: "立即同步" }).click();
  await checkKeys(mac.page, ["library", "thursday"]);
  assert.equal(
    (
      await api(privateSession, "join", {
        code: pair,
        baseline: { cards: {}, days: {} },
      })
    ).status(),
    404,
  );
  console.log(
    "PASS: two legacy browsers merge; copied pairing code; one-use code rejected after redemption",
  );
  await mac.page.getByRole("button", { name: "配对另一台设备" }).click();
  const latest = await api(mac.ctx, "pair");
  const { code } = await latest.json();
  await ipad.page.getByRole("button", { name: "连接已有进度" }).click();
  await ipad.page.getByLabel("配对码或恢复码").fill(code);
  await ipad.page.getByRole("button", { name: "连接", exact: true }).click();
  await checkKeys(ipad.page, ["library", "thursday", "book"]);
  // Request a study session and ensure the first card is loaded before going offline.
  await ipad.page.getByRole("link", { name: "今日", exact: true }).click();
  await ipad.page
    .getByRole("button", { name: /开始|继续/ })
    .first()
    .click();
  await ipad.page.waitForURL("**/#/learn");
  const advance = ipad.page.getByRole("button", { name: "认识了" });
  const opts = ipad.page.locator(".options button");
  await ipad.page.waitForFunction(
    () =>
      document.querySelector(".options button") ||
      Array.from(document.querySelectorAll("button")).some((b) =>
        b.textContent.includes("认识了"),
      ),
  );
  if (await advance.isVisible()) await advance.click();
  await opts.first().waitFor();
  await ipad.ctx.setOffline(true);
  await opts.first().click();
  await ipad.page.waitForFunction(() =>
    Object.keys(localStorage).some((x) =>
      x.startsWith("word-atlas:sync-review:"),
    ),
  );
  const queued = await ipad.page.evaluate(() =>
    JSON.parse(
      localStorage.getItem(
        Object.keys(localStorage).find((x) =>
          x.startsWith("word-atlas:sync-review:"),
        ),
      ),
    ),
  );
  await ipad.ctx.setOffline(false);
  for (let i = 0; i < 35; i++) {
    const response = await api(mac.ctx, "pull", { cursor: 0 });
    if ((await response.json()).events.some((x) => x.id === queued.id)) break;
    if (i === 34)
      throw new Error("Offline review did not upload when online again");
    await new Promise((r) => setTimeout(r, 200));
  }
  // Delivering the same request again must not increment history.
  assert.equal(
    (await api(ipad.ctx, "events", { events: [queued, queued] })).status(),
    200,
  );
  const after = await (await api(mac.ctx, "pull", { cursor: 0 })).json();
  assert.equal(after.events.filter((x) => x.id === queued.id).length, 1);
  console.log(
    "PASS: third browser reviews offline, reconnects, upload retry stores one event",
  );
  const devices = await (await api(mac.ctx, "devices")).json();
  await api(mac.ctx, "revoke", {
    deviceId: devices.devices.find((x) => x.label === "iPad").id,
  });
  assert.equal((await api(ipad.ctx, "pull", { cursor: 0 })).status(), 401);
  const recovery = (await (await api(mac.ctx, "recovery")).json()).recovery;
  const recovered = await api(privateSession, "join", {
    code: recovery,
    baseline: { cards: {}, days: {} },
    label: "Recovered",
  });
  assert.equal(recovered.status(), 200);
  assert.equal(
    (await api(privateSession, "pull", { cursor: 0 })).status(),
    200,
  );
  await api(mac.ctx, "delete");
  assert.equal((await api(phone.ctx, "pull", { cursor: 0 })).status(), 401);
  console.log("PASS: device revocation, recovery, and cloud-only deletion");
} finally {
  await browser.close();
}
