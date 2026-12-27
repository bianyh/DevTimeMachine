const { test } = require("node:test");
const assert = require("node:assert/strict");
const Session = require("../session.js");
const R = require("../replay.js");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { execFileSync } = require("node:child_process");
const Checkpoint = require("../checkpoint.js");
const tool = path.join(__dirname, "../tools/checkpoint.cjs");
const events = [
  { type: "user", time: 10, title: "Prompt", text: "Hello dev@example.org" },
  {
    type: "tool",
    time: 100,
    title: "Edit",
    text: "edit widget",
    paths: ["src/a.ts"],
    call: "change",
    peer: 2,
  },
  {
    type: "error",
    time: 140,
    title: "Error",
    text: "not found",
    call: "change",
    peer: 1,
  },
  { type: "user", time: 500, title: "Prompt", text: "retry" },
  {
    type: "reply",
    time: 550,
    title: "Assistant",
    text: "ok",
    usage: { input: 3, output: 5, cached: 20, write: 1 },
  },
];
test("turns separate prompts, costs use all four token categories", () => {
  const turns = R.grouped(events, Session.stats);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].errors, 1);
  assert.equal(turns[1].tokens, 29);
  assert.equal(
    R.cost(turns[1].usage, { input: 1, output: 2, cached: 0.1, write: 5 }),
    20 / 1e6,
  );
});
test("query searches masked text and composes filters", () => {
  assert.deepEqual(R.search(events, { query: "example" }), []);
  assert.deepEqual(R.search(events, { query: "example", redact: false }), [0]);
  assert.deepEqual(
    R.search(events, { kind: "tool", path: "src/a.ts", query: "widget edit" }),
    [1],
  );
  assert.deepEqual(
    R.search(events, { kind: "marked", marks: new Set([1, 2]) }),
    [1, 2],
  );
});
test("normalized replay round trips linked tool output and prompt", () => {
  const text = R.exportRange(events, 0, 4, true, "jsonl");
  const result = Session.parse(text);
  assert.equal(result.events.length, 5);
  assert.equal(result.events[0].text, "Hello [email]");
  assert.equal(result.events[2].peer, 1);
  assert.equal(Session.stats(result.events).tokens, 29);
  assert.doesNotMatch(text, /example\.org/);
  assert.match(R.exportRange(events, 0, 2, true, "handoff"), /handoff/);
  assert.equal(
    R.exportRange(events, 0, 2, true, "markdown", new Set(), true),
    "",
  );
  assert.doesNotMatch(
    R.exportRange(events, 0, 4, true, "markdown", new Set([2]), true),
    /widget/,
  );
});
test("diff aligns unchanged lines with bounded context", () => {
  assert.equal(R.diff("a\nb\nc", "a\nz\nc"), " a\n-b\n+z\n c");
  assert.equal(R.diff("", "foo"), "+foo");
  assert.equal(
    R.changeText({ changes: [{ path: "main", before: "x", after: "y" }] }),
    "@@ main @@\n-x\n+y",
  );
  assert.match(R.diff("x\n".repeat(900), "y\n".repeat(900)), /-x/);
});
test("masks email, local account paths and assignment values", () => {
  assert.equal(
    R.scrub('/home/sample/src private@example.com api_key="example token"'),
    "/home/[local]/src [email] api_key=[redacted]",
  );
});
test("CLI captures and restores exact UTF-8 files without overwriting either directory", (t) => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), "dtm-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = (...args) =>
    execFileSync(process.execPath, [tool, ...args], {
      cwd: dir,
      stdio: "pipe",
    });
  fs.mkdirSync(path.join(dir, "src"));
  const original = '\uFEFFconst message = "你好";\r\n';
  fs.writeFileSync(path.join(dir, "src/main.js"), original);
  cli("save", "first.dtm", "src/main.js");
  assert.throws(() => cli("save", "first.dtm", "src/main.js"));
  fs.writeFileSync(path.join(dir, "src/main.js"), "edited");
  cli("restore", "first.dtm", "restored");
  assert.equal(
    fs.readFileSync(path.join(dir, "restored/src/main.js"), "utf8"),
    original,
  );
  assert.throws(() => cli("restore", "first.dtm", "src"));
  assert.equal(
    fs.readFileSync(path.join(dir, "src/main.js"), "utf8"),
    "edited",
  );
});
test("rejects invalid checkpoint entries", () => {
  for (const name of [
    ".env",
    "/a",
    "../notes",
    "a/./b",
    "a\\b",
    "b/key.pem",
    "a//b",
  ])
    assert.throws(() => Checkpoint.safeName(name));
  assert.throws(() =>
    Checkpoint.validate({
      format: Checkpoint.FORMAT,
      time: new Date().toISOString(),
      files: [
        { path: "x", text: "a" },
        { path: "X", text: "a" },
      ],
    }),
  );
});
