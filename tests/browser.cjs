const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { chromium } = require("playwright-core");
const file = (name, raw) => ({
  name,
  mimeType: "text/plain",
  buffer: Buffer.from(raw),
});
async function check(run) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1360, height: 900 },
      locale: "en-US",
    });
    const errors = [];
    p.setDefaultTimeout(6000);
    p.on("pageerror", (err) => errors.push(String(err)));
    const url =
      process.env.TEST_URL ||
      pathToFileURL(path.resolve(__dirname, "../index.html")).href;
    await p.goto(url);
    await p.evaluate(() => document.fonts.ready);
    const download = async (selector) => {
      const [d] = await Promise.all([
        p.waitForEvent("download"),
        p.click(selector),
      ]);
      return require("node:fs").readFileSync(await d.path());
    };
    await run(p, download);
    for (const width of [1280, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 850 });
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
        "horizontal overflow at " + width,
      );
    }
    assert.deepEqual(errors, []);
    console.log("Browser checks passed");
  } finally {
    await browser.close();
  }
}

check(async (p, download) => {
  await p.waitForSelector("#code .add");
  assert.equal(await p.innerText("#pos"), "12 / 22");
  await p.click("#prevError");
  assert.equal(await p.innerText("#title"), "Error");
  await p.click("[data-peer]");
  assert.equal(await p.innerText("#title"), "Shell");
  await p.click("#rangeStart");
  await p.click("#next");
  await p.click("#rangeEnd");
  await p.click("#export");
  await p.selectOption("#format", "jsonl");
  p.on("dialog", (d) => d.accept());
  const excerpt = await download("#download");
  assert.equal(excerpt.toString().trim().split("\n").length, 2);
  await p.click("#snap");
  await p.click("#sampleCheckpoint");
  assert.match(await p.innerText("#compare"), /\+  const term/);
  await p.click("#jump");
  assert.equal(await p.innerText("#pos"), "13 / 22");
  await p.click("#rateBtn");
  for (const field of ["input", "output", "cached", "write"])
    await p.fill("[name=" + field + "]", "1");
  await p.click("#rateForm button");
  assert.match(await p.innerText("#rateBtn"), /\$/);
  await p.click("[data-tab=turns]");
  assert.equal(await p.locator("#list button").count(), 2);
  await p.click("[data-tab=files]");
  await p.click("#list button:first-child");
  assert.match(await p.innerText("#clearPath"), /search/);
  await p.setInputFiles("#file", file("replay.jsonl", excerpt));
  await p.waitForSelector('#pos:has-text("1 / 2")');
  await p.click("[data-peer]");
  assert.match(await p.innerText("#code"), /Expected true/);
  await p.click("#mark");
  await p.click("[data-tab=marked]");
  assert.equal(await p.locator("#list button").count(), 1);
  await p.setInputFiles(
    "#file",
    file(
      "sample.jsonl",
      '{"type":"user","message":{"content":"dev@example.org <tag>"}}',
    ),
  );
  await p.waitForSelector('#code:has-text("[email]")');
  await p.click("#scrub");
  assert.match(await p.innerText("#code"), /dev@example.org/);
  assert.equal(await p.locator("tag").count(), 0);
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
