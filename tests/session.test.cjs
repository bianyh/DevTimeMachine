const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parse, stats, state } = require("../session.js");
const lines = (...events) => events.map((e) => JSON.stringify(e)).join("\n");
const codex = (type, extra, time = 100) => ({
  type: "response_item",
  timestamp: time,
  payload: { type, ...extra },
});
test("Codex pairs interleaved tools and removes mirrored messages", () => {
  const { events } = parse(
    lines(
      codex("message", {
        role: "user",
        content: [{ type: "input_text", text: "Try again" }],
      }),
      codex("user_message", { message: "Try again" }),
      codex("user_message", { message: "Try again" }),
      codex("function_call", {
        name: "exec_command",
        call_id: "a",
        arguments: '{"cmd":"npm test"}',
      }),
      codex("custom_tool_call", {
        name: "apply_patch",
        call_id: "b",
        input: "*** Update File: src/app.js\n-abc\n+def",
      }),
      codex("custom_tool_call_output", { call_id: "b", output: "ok" }, 300),
      codex(
        "function_call_output",
        { call_id: "a", output: "Process exited with code 1" },
        420,
      ),
    ),
  );
  assert.equal(stats(events).prompts, 2);
  assert.equal(state(events[2]), "test");
  assert.equal(events[2].duration, 320);
  assert.equal(events[2].peer, 5);
  assert.deepEqual(events[4].paths, ["src/app.js"]);
  assert.equal(events[5].peer, 2);
  assert.equal(state(events[5]), "error");
});
test("cumulative Codex tokens count cache reads once", () => {
  const count = (n) =>
    codex("token_count", {
      info: {
        total_token_usage: {
          input_tokens: n,
          cached_input_tokens: 10,
          output_tokens: 2,
        },
      },
    });
  const { events } = parse(lines(count(25), count(25), count(100)));
  assert.deepEqual(stats(events).usage, {
    input: 90,
    cached: 10,
    write: 0,
    output: 2,
  });
  assert.equal(stats(events).tokens, 102);
});
test("Claude usage repeats across content fragments, tool output can be structured", () => {
  const claude = (content, n) => ({
    type: "assistant",
    message: {
      id: "m1",
      model: "demo",
      content,
      usage: {
        input_tokens: 5,
        output_tokens: n,
        cache_creation_input_tokens: 2,
        cache_read_input_tokens: 6,
      },
    },
  });
  const { events } = parse(
    lines(
      claude([{ type: "text", text: "Editing…" }], 1),
      claude(
        [
          {
            type: "tool_use",
            id: "edit",
            name: "Edit",
            input: { file_path: "x.js", old_string: "x", new_string: "y" },
          },
        ],
        4,
      ),
      {
        type: "user",
        message: {
          content: [
            {
              type: "tool_result",
              tool_use_id: "edit",
              content: [{ type: "text", text: "done" }],
            },
          ],
        },
      },
    ),
  );
  assert.equal(stats(events).tokens, 17);
  assert.deepEqual(events[1].changes, [
    { path: "x.js", before: "x", after: "y" },
  ]);
  assert.equal(events[2].text, "done");
  assert.equal(events[2].peer, 1);
});
test("ignores unsupported blocks, incomplete lines and excess text", () => {
  const { meta, events } = parse(
    "oops\n" +
      lines(
        {
          type: "assistant",
          message: { content: [{ type: "thinking", thinking: "skip" }] },
        },
        { type: "tool", title: "run", text: "0123456789" },
      ) +
      "\n{",
    { maxText: 4 },
  );
  assert.equal(meta.skipped, 1);
  assert.equal(meta.invalid, 2);
  assert.equal(events.length, 1);
  assert.ok(events[0].text.startsWith("0123"));
});
test("field types cannot add arbitrary event types or nonnumeric token totals", () => {
  const { events } = parse(
    lines(
      {
        title: "ok",
        type: "<img>",
        text: "x",
        usage: { input: "x", output: -4 },
      },
      { type: "tool", title: "spawn_agent", text: "Go" },
    ),
  );
  assert.equal(events[0].type, "reply");
  assert.equal(stats(events).tokens, 0);
  assert.equal(state(events[1]), "sync");
});
test("normalized user events are not interpreted as Claude envelopes", () => {
  const { events } = parse(
    lines({ type: "user", title: "Prompt", text: "abc", time: 1000 }),
  );
  assert.equal(events[0].text, "abc");
  assert.equal(events[0].time, 1000);
});
