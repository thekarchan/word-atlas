import assert from "node:assert/strict";
import { chromium, devices, webkit } from "playwright";

const origin = process.env.SPELL_TEST_URL || "http://127.0.0.1:5188";
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/, "Use a local build preview.");
const useChromium = process.env.SPELL_TEST_ENGINE !== "webkit";
const browser = useChromium
  ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] })
  : await webkit.launch();
const progressKey = "word-atlas:v2:word-atlas-open";

async function openSpelling(size) {
  const context = await browser.newContext({
    ...(size ? devices["iPhone 13"] : {}),
    viewport: size ?? { width: 1280, height: 800 },
    serviceWorkers: "block",
  });
  await context.addInitScript((key) => {
    localStorage.setItem("word-atlas:settings", JSON.stringify({
      onboarded: true, startupMotion: false, sfx: false, ambience: "off", autoplay: false,
    }));
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 2, datasetId: "word-atlas-open", cards: {}, bookmarks: ["ability"], days: {}, typing: [], mistakes: [],
      session: {
        id: "spell-preview", started: Date.now(), steps: [{ id: "port", kind: "spell" }, { id: "harbour", kind: "spell" }],
        index: 0, graded: {}, newIds: [], reviewIds: ["port", "harbour"],
      },
    }));
  }, progressKey);

  await context.route("https://assets.hellokar.org/**", (route) => route.abort());
  const page = await context.newPage();
  await page.goto(origin + "/#/learn");
  await page.getByText("港口；港口城市").waitFor();
  await page.getByText("We watched fishing boats returning to the", { exact: false }).waitFor();
  const field = page.getByRole("textbox", { name: "你的拼写 4 个字符" });
  const confirm = page.getByRole("button", { name: "确认", exact: false });
  await field.waitFor();
  return { context, page, field, confirm };
}

try {
  for (const width of [320, 390, 768]) {
    const { context, page, field, confirm } = await openSpelling({ width, height: 844 });
    assert.equal(await field.evaluate((e) => e === document.activeElement), false, "no mobile autofocus");
    const box = await field.boundingBox();
    const buttonBox = await confirm.boundingBox();
    assert.ok(box.y + box.height <= 340, JSON.stringify({ width, box }));
    assert.ok(buttonBox.y + buttonBox.height <= 385, JSON.stringify({ width, buttonBox }));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no horizontal overflow");
    assert.ok(parseFloat(await field.evaluate((e) => getComputedStyle(e).fontSize)) >= 16);
    await field.tap();
    // A short usable height models the space above a mobile keyboard.
    // It doesn't emulate iOS Safari's actual keyboard or address bar.
    await page.setViewportSize({ width, height: 400 });
    assert.ok(await field.evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight));
    assert.ok(await confirm.evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight));
    await field.fill("prt");
    await field.evaluate((e) => e.setSelectionRange(1, 1));
    await page.keyboard.insertText("o");
    assert.equal(await field.inputValue(), "port");
    assert.deepEqual(await field.evaluate((e) => [e.selectionStart, e.selectionEnd]), [2, 2]);
    await field.press("Shift+ArrowRight");
    assert.deepEqual(await field.evaluate((e) => [e.selectionStart, e.selectionEnd]), [2, 3]);
    await page.keyboard.insertText("x");
    assert.equal(await field.inputValue(), "poxt");
    assert.deepEqual(await field.evaluate((e) => [e.selectionStart, e.selectionEnd]), [3, 3]);
    await field.evaluate((e) => e.setSelectionRange(0, 0));
    await field.press("Delete");
    assert.equal(await field.inputValue(), "oxt");
    await page.getByRole("button", { name: "提示字母" }).tap();
    assert.equal(await field.inputValue(), "p");
    assert.deepEqual(await field.evaluate((e) => [e.selectionStart, e.selectionEnd]), [1, 1]);
    await page.keyboard.insertText("ort");
    await field.dispatchEvent("compositionstart");
    await page.locator("form.spell").evaluate((f) => f.requestSubmit());
    assert.equal(await page.getByText("答对了").count(), 0);
    await field.dispatchEvent("compositionend");
    await field.press("Enter");
    await page.getByText("答对了").waitFor();
    assert.equal(await field.count(), 0);
    await page.reload();
    await page.getByText("答对了").waitFor();
    await page.getByRole("button", { name: "继续" }).tap();
    const next = page.getByRole("textbox", { name: "你的拼写 7 个字符" });
    await next.waitFor();
    assert.equal(await next.inputValue(), "");
    assert.equal(await next.evaluate((e) => e === document.activeElement), false);
    await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key))?.session?.index === 1, progressKey);
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), progressKey);
    assert.equal(saved.bookmarks[0], "ability");
    assert.equal(Object.keys(saved.session.graded).length, 1);
    assert.equal(saved.session.index, 1);
    await next.fill("incorrect");
    await confirm.tap();
    await page.getByText("没关系，记住它").waitFor();
    await context.close();
    console.log(`PASS: ${width}px touch layout, caret insert/replace/delete, hint, IME guard, keyboard and touch submission, progress after reload`);
  }

  const { context, field, page } = await openSpelling();
  await page.waitForFunction(() => document.activeElement?.classList.contains("spell-input"));
  await field.fill("port");
  await field.press("Enter");
  await page.getByText("答对了").waitFor();
  await context.close();
  console.log("PASS: desktop autofocus and Enter");
} finally {
  await browser.close();
}
