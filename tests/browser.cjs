const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const engine = process.env.BROWSER || "chromium";
if (!["chromium", "firefox", "webkit"].includes(engine))
  throw Error("Unknown BROWSER");
const driver = require("playwright-core")[engine];
const file = (name, raw) => ({
  name,
  mimeType: "text/plain",
  buffer: Buffer.from(raw),
});
async function check(run) {
  const browser = await driver.launch({
    executablePath:
      process.env.BROWSER_PATH ||
      (engine === "chromium" ? process.env.CHROME : undefined),
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1360, height: 900 },
      locale: "en-US",
    });
    const errors = [];
    p.setDefaultTimeout(15000);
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
    console.log(engine + " browser checks passed");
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
  await p.click("#traceEdits");
  assert.match(await p.innerText("#outcome"), /1 confirmed edit/);
  assert.equal(await p.locator("#compare .add").count(), 3);
  await p.evaluate(() => {
    const e = document.getElementById("moment");
    e.value = 12;
    e.dispatchEvent(new Event("input"));
  });
  assert.equal(await p.isDisabled("#propose"), true);
  assert.match(await p.innerText("#audit"), /Awaiting result/);
  assert.doesNotMatch(await p.innerText("#compare"), /trim/);
  await p.locator("#moment").press("ArrowRight");
  assert.match(await p.innerText("#audit"), /Applied/);
  await p.check("#whole");
  assert.match(await p.innerText("#compare"), /term = query.trim/);
  const proposal = JSON.parse((await download("#propose")).toString());
  assert.equal(proposal.files.length, 1);
  assert.equal(proposal.files[0].path, "src/search.ts");
  assert.match(proposal.files[0].text, /term = query.trim/);
  await p.click("#adjacent");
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
  await p.click("#snap");
  assert.equal(await p.isVisible("#versions"), false);
  await p.keyboard.press("Escape");
  // Exercise the real Claude JSONL + .dtm reader, including an absolute path.
  const edit = {
    type: "tool_use",
    name: "Edit",
    id: "t",
    input: {
      file_path: "/project/src/demo.js",
      old_string: "value",
      new_string: "newValue",
    },
  };
  const result = {
    type: "tool_result",
    tool_use_id: "t",
    content: "The file /project/src/demo.js has been updated successfully.",
  };
  const log = [
    { type: "assistant", timestamp: 1100, message: { content: [edit] } },
    { type: "user", timestamp: 1200, message: { content: [result] } },
  ]
    .map((row) => JSON.stringify(row))
    .join("\n");
  await p.setInputFiles("#file", file("tool.jsonl", log));
  await p.waitForSelector('#title:has-text("Edit")');
  const checkpoint = {
    format: "devtimemachine/checkpoint-v1",
    time: new Date(1000).toISOString(),
    files: [{ path: "src/demo.js", text: "value\n" }],
  };
  await p.setInputFiles(
    "#captures",
    file("capture.dtm", JSON.stringify(checkpoint)),
  );
  await p.click("#traceEdits");
  assert.match(await p.innerText("#outcome"), /directory/);
  assert.equal(await p.isDisabled("#propose"), true);
  await p.fill("#logRoot", "/project");
  assert.equal(await p.isDisabled("#propose"), false);
  assert.match(await p.innerText("#compare"), /newValue/);
  await p.setViewportSize({ width: 320, height: 740 });
  assert.ok(
    await p
      .locator("#checkpoints")
      .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  );
  await p.click("#audit button");
  assert.equal(await p.innerText("#pos"), "1 / 2");
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
