const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const CP = require("../checkpoint.js");
const Revision = require("../revision.js");
const { parse } = require("../session.js");
const name = "src/a.ts";
const capture = (text = "one\ntwo\nthree\n") => ({
  format: CP.FORMAT,
  time: new Date(500).toISOString(),
  files: [
    { path: name, text },
    { path: "other.js", text: "unused" },
  ],
});
const encoded = (rows) => rows.map((row) => JSON.stringify(row)).join("\n");
const events = (rows) => parse(encoded(rows)).events;
const patch = (hunk = "-two\n+second") =>
  "*** Begin Patch\n*** Update File: " +
  name +
  "\n@@\n" +
  hunk +
  "\n*** End Patch";
const codex = (
  input = patch(),
  output = "Success. Updated the following files:\nM " + name,
  start = 1000,
) => [
  {
    type: "response_item",
    timestamp: start,
    payload: {
      type: "custom_tool_call",
      name: "apply_patch",
      call_id: "tool" + start,
      input,
    },
  },
  {
    type: "response_item",
    timestamp: start + 100,
    payload: {
      type: "custom_tool_call_output",
      call_id: "tool" + start,
      output,
    },
  },
];
const claude = (fields, tool = "Edit", file = name, start = 1400) => [
  {
    type: "assistant",
    timestamp: start,
    message: {
      content: [
        {
          type: "tool_use",
          name: tool,
          id: "t" + start,
          input: { file_path: file, ...fields },
        },
      ],
    },
  },
  {
    type: "user",
    timestamp: start + 100,
    message: {
      content: [
        {
          type: "tool_result",
          tool_use_id: "t" + start,
          content: "The file " + file + " has been updated successfully.",
        },
      ],
    },
  },
];
const run = (rows, text, root) =>
  Revision.project(capture(text), name, events(rows), rows.length - 1, root);
const replace = { old_string: "two", new_string: "B" };
test("a preview stops before the tool result and exports just the chosen file afterwards", () => {
  const base = capture(),
    log = events(codex()),
    before = JSON.stringify(base);
  const waiting = Revision.project(base, name, log, 0);
  assert.equal(waiting.applied, 0);
  assert.equal(waiting.history[0].status, "pending");
  assert.equal(waiting.derived, null);
  const ready = Revision.project(base, name, log, 1);
  assert.equal(ready.applied, 1);
  assert.deepEqual(ready.derived.files, [
    { path: name, text: "one\nsecond\nthree\n" },
  ]);
  assert.equal(ready.derived.time, new Date(1100).toISOString());
  assert.equal(JSON.stringify(base), before);
  assert.throws(() => Revision.project(base, "src/other", log, 1), /missing/);
  assert.throws(() => Revision.project(base, name, log, 2), /range/);
});
test("a wrapped multi-file patch preserves CRLF, final newlines and literal space", () => {
  const raw = patch(" one\n-two\n+  two\n@@ more\n-three\n+three!").replace(
    "*** End Patch",
    "*** Update File: b.ts\n@@\n-foo\n+bar\n*** End Patch",
  );
  const wrapped = codex(
    { patch: raw },
    JSON.stringify({
      output: "Success. Updated the following files:\nM src/a.ts",
      metadata: { exit_code: 0 },
    }),
  );
  assert.equal(
    run(wrapped, "one\r\ntwo\r\nthree").text,
    "one\r\n  two\r\nthree!",
  );
  assert.equal(run(codex(), "one\ntwo\r\nthree").blocked, "mixed");
  assert.equal(
    run(codex(patch("-two\n+second\n*** End of File")), "two\ntwo\n").text,
    "two\nsecond\n",
  );
});
test("exact context only and every hunk in an edit must succeed", () => {
  for (const [raw, blocked] of [
    [patch("-one\n+first\n@@\n-missing\n+end"), "mismatch"],
    [patch("- two\n+space"), "mismatch"],
    [patch("+addition"), "ambiguous"],
    [patch().replace("*** End Patch", ""), "truncated"],
    [patch() + "\n*** Update File: src/a.ts\n-old\n+new", "unsupported"],
    [patch().replace("@@", "*** Move to: src/b.ts\n@@"), "unsupported"],
    [patch().replace("Update File", "Delete File"), "unsupported"],
  ]) {
    const state = run(codex(raw));
    assert.equal(state.blocked, blocked, raw);
    assert.equal(state.derived, null);
    assert.equal(state.text, capture().files[0].text);
  }
  assert.equal(run(codex(), "two\ntwo\n").blocked, "ambiguous");
});
test("absolute log paths require an exact recorded root, including Windows", () => {
  const row = claude(replace, "Edit", "/work/project/src/a.ts");
  assert.equal(run(row).blocked, "root");
  assert.equal(run(row, undefined, "/work/pro").blocked, "root");
  assert.equal(run(row, undefined, "/work/project/").text, "one\nB\nthree\n");
  assert.equal(
    run(claude(replace, "Edit", "C:\\code\\src\\a.ts"), undefined, "C:\\code")
      .applied,
    1,
  );
  assert.equal(Revision.relative("../src/a.ts", ""), "");
  assert.equal(run(claude(replace, "Edit", "other/src/a.ts")).applied, 0);
});
test("handles full writes, ordered MultiEdit and literal replace_all without expansion", () => {
  const first = claude({ content: "aba aba" }, "Write", name, 1200);
  const second = claude(
    {
      edits: [
        { old_string: "aba", new_string: "$&", replace_all: true },
        { old_string: "$& $&", new_string: "end" },
      ],
    },
    "MultiEdit",
  );
  const state = run([...first, ...second]);
  assert.equal(state.applied, 2);
  assert.equal(state.derived.files[0].text, "end");
  assert.equal(run(claude(replace), "two x two").blocked, "ambiguous");
  assert.equal(
    run(
      claude({
        old_string: "x",
        new_string: "y".repeat(8000),
        replace_all: true,
      }),
      "x".repeat(1000),
    ).blocked,
    "limit",
  );
  assert.equal(
    run(claude({ old_string: "1", new_string: "x".repeat(97000) }), "1")
      .blocked,
    "truncated",
  );
  assert.equal(
    run(claude({ edits: [replace, {}] }, "MultiEdit")).blocked,
    "truncated",
  );
  assert.equal(
    run(claude({ content: "x".repeat(96001) }, "Write")).blocked,
    "truncated",
  );
});
test("failed, incomplete, unknown and overlapping calls never count as confirmed", () => {
  for (const result of [
    "apply_patch verification failed: missing",
    "Failed to find expected lines",
    "Error: mismatch",
    '{"metadata":{"exit_code":1}}',
  ]) {
    const state = run(codex(patch(), result));
    assert.equal(state.history[0].status, "failed");
    assert.equal(state.derived, null);
  }
  for (const result of ["", "Abnormal termination", "No changes made"])
    assert.equal(run(codex(patch(), result)).blocked, "unverified");
  const unpaired = codex();
  unpaired[1].payload.call_id = "other";
  assert.equal(run(unpaired).history[0].status, "pending");
  const mixed = codex();
  mixed[0].timestamp = undefined;
  assert.equal(run(mixed).blocked, "unstamped");
  const past = codex(patch(), "ok", 250);
  assert.equal(run(past).blocked, "early");
  const [call1, res1] = codex(),
    [call2, res2] = claude(replace, "Edit", name, 1020);
  const clash = run([call1, call2, res1, res2]);
  assert.equal(clash.blocked, "overlap");
  assert.equal(clash.derived, null);
  const shell = codex();
  shell[0].payload.name = "exec_command";
  assert.equal(run(shell).history.length, 0);
});
test("CLI supports preview and single-file export and refuses to overwrite", (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dtm-proposal-"));
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }));
  const invoke = (...flags) =>
    spawnSync(
      process.execPath,
      [
        path.join(__dirname, "../tools/rebuild.cjs"),
        "base.dtm",
        "day.jsonl",
        name,
        ...flags,
      ],
      { cwd, encoding: "utf8" },
    );
  fs.writeFileSync(path.join(cwd, "base.dtm"), JSON.stringify(capture()));
  fs.writeFileSync(path.join(cwd, "day.jsonl"), encoded(codex()));
  const preview = invoke();
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /Preview only/);
  assert.equal(invoke("--to", "1", "--out", "result.dtm").status, 1);
  const output = path.join(cwd, "result.dtm");
  assert.equal(fs.existsSync(output), false);
  const success = invoke("--out", "result.dtm", "--to", "2");
  assert.equal(success.status, 0, success.stderr);
  const saved = fs.readFileSync(output, "utf8");
  assert.equal(
    CP.validate(JSON.parse(saved)).files[0].text,
    "one\nsecond\nthree\n",
  );
  assert.equal(invoke("--out", "result.dtm").status, 1);
  assert.equal(fs.readFileSync(output, "utf8"), saved);
  assert.equal(fs.existsSync(path.join(cwd, "src")), false);
});
