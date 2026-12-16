import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.STARTUP_TEST_URL || "http://127.0.0.1:5188";
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/, "Use a local build preview.");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox"],
});
const indexPath = /\/assets\/atlas-index-[a-f0-9]{20}\.json$/;
try {
  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let freshIndexRequests = 0;
  await fresh.route(indexPath, async (route) => { freshIndexRequests++; await gate; await route.continue(); });
  await fresh.route("https://assets.hellokar.org/**", (route) => route.abort());
  const page = await fresh.newPage();
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await page.getByRole("dialog", { name: "欢迎" }).waitFor();
  assert.equal(freshIndexRequests, 0, "initial settings do not download the word index");
  await page.getByRole("button", { name: /出发/ }).click();
  await page.getByRole("button", { name: "开始今天的旅程" }).click();
  await page.getByRole("button", { name: "正在准备学习…" }).waitFor();
  assert.equal(await page.locator(".today:not(.today-startup)").count(), 0);
  release();
  await page.waitForURL("**/#/learn");
  await page.getByRole("button", { name: "认识了" }).waitFor();
  await fresh.close();
  console.log("PASS: welcome and start can be used before the index responds; queued start opens a real first card");

  const returning = await browser.newContext({ serviceWorkers: "block" });
  await returning.addInitScript(() => {
    localStorage.setItem("word-atlas:settings", JSON.stringify({ onboarded: true, startupMotion: false }));
    localStorage.setItem("word-atlas:v2:word-atlas-open", JSON.stringify({
      version: 2, datasetId: "word-atlas-open", cards: {}, bookmarks: ["ability"],
      days: { "2026-12-16": { r: 10, c: 7, n: 3, t: 120 } },
      typing: [], session: null, mistakes: [],
    }));
  });
  const me = await returning.newPage();
  let indexRequests = 0;
  me.on("request", (r) => {
    if (indexPath.test(new URL(r.url()).pathname) || r.url().endsWith("/atlas/index.json")) indexRequests++;
  });
  await me.goto(origin + "/#/me");
  await me.getByRole("heading", { name: "你的星空" }).waitFor();
  await me.getByRole("heading", { name: "进度同步" }).waitFor();
  assert.equal(await me.locator(".stat-strip").getByText("70", { exact: false }).count(), 1);
  assert.equal(indexRequests, 0, "My progress should need no index request");
  await me.locator(".topbar-logo").click();
  await me.locator(".today:not(.today-startup) .journey button").first().waitFor();
  assert.equal(indexRequests, 1, "learning fetches the fingerprinted atlas only once");
  await me.locator('.topnav a[href="#/atlas"]').click();
  await me.getByRole("button", { name: "列表视图" }).click();
  await me.locator(".row-ipa").first().filter({ hasText: /[a-z]/i }).waitFor();
  assert.equal(await returning.request.get(origin + "/word/ability/").then((r) => r.status()), 200);
  await returning.close();
  console.log("PASS: saved progress and pairing render with no index request; learning loads the index once");
} finally {
  await browser.close();
}
