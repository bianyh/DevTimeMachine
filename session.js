/* Normalized, read-only view of JSONL coding sessions.
 * Shared schema for AgentTown and DevTimeMachine. No message is executed. */
const Session = (() => {
  const str = (x) =>
    typeof x === "string" ? x : (JSON.stringify(x, null, 2) ?? "");
  const clipped = (value, n = 96000) => {
    const s = str(value);
    return s.length <= n ? s : s.slice(0, n) + "\n… [truncated]";
  };
  const number = (v) => (Number.isFinite(+v) ? Math.max(0, +v) : 0);
  const types = new Set([
    "user",
    "reply",
    "tool",
    "result",
    "error",
    "done",
    "usage",
    "system",
    "checkpoint",
  ]);
  function metrics(u = {}, vendor = "codex") {
    const cached = number(u.cached_input_tokens ?? u.cache_read_input_tokens);
    const write = number(u.cache_creation_input_tokens);
    const input = number(u.input_tokens);
    // Codex includes cache reads in input. Claude reports them separately.
    return {
      input: vendor === "codex" ? Math.max(0, input - cached) : input,
      cached,
      write,
      output: number(u.output_tokens),
    };
  }
  function sum(usage) {
    return Object.values(usage).reduce((a, b) => a + b, 0);
  }
  function body(content) {
    if (!Array.isArray(content)) return str(content);
    return content
      .map((c) => c?.text ?? (typeof c === "string" ? c : ""))
      .filter(Boolean)
      .join("\n");
  }
  function toolInfo(tool, args) {
    if (typeof args === "string") {
      try {
        args = JSON.parse(args);
      } catch {
        /* custom patches use plain text */
      }
    }
    const patch =
      typeof args === "string" ? args : (args?.patch ?? args?.input ?? "");
    const paths = [args?.file_path, args?.path, args?.filename].filter(
      (p) => typeof p === "string",
    );
    if (typeof patch === "string")
      for (const m of patch.matchAll(
        /^\*\*\* (?:Add File|Delete File|Update File|Move to): (.+)$/gm,
      ))
        paths.push(m[1].trim());
    const command = args?.cmd ?? args?.command;
    const text = command
      ? Array.isArray(command)
        ? command.join(" ")
        : command
      : args;
    const name = String(tool || "Tool");
    const changes = [];
    if (paths.length && typeof args === "object") {
      for (const edit of (Array.isArray(args?.edits)
        ? args.edits
        : [args]
      ).slice(0, 100)) {
        if (typeof edit?.new_string === "string")
          changes.push({
            path: paths[0],
            before: clipped(edit.old_string ?? ""),
            after: clipped(edit.new_string),
            ...(edit.replace_all === true ? { all: true } : {}),
            ...(typeof edit.old_string !== "string" ||
            edit.old_string.length > 96000 ||
            edit.new_string.length > 96000
              ? { incomplete: true }
              : {}),
          });
        else if (/write/i.test(name) && typeof edit?.content === "string")
          changes.push({
            path: paths[0],
            after: clipped(edit.content),
            full: edit.content.length <= 96000,
          });
      }
    }
    return {
      title: name,
      text: clipped(text),
      paths: [...new Set(paths)].slice(0, 200),
      changes,
      ...(Array.isArray(args?.edits) && args.edits.length !== changes.length
        ? { moreEdits: true }
        : {}),
      ...(typeof patch === "string" &&
      patch.startsWith("*** ") &&
      patch !== text
        ? { patch: clipped(patch) }
        : {}),
      ...(paths.length > 200 ? { morePaths: true } : {}),
    };
  }
  function parse(raw, options = {}) {
    const rows = [],
      meta = { vendor: "JSONL", model: "", name: "", skipped: 0, invalid: 0 },
      seenUsage = new Map();
    let codexTotals = metrics(),
      line = 0;
    for (const source of raw.split(/\r?\n/)) {
      line++;
      if (!source.trim()) continue;
      let r;
      try {
        r = JSON.parse(source);
      } catch {
        meta.invalid++;
        continue;
      }
      if (!r || typeof r !== "object") {
        meta.invalid++;
        continue;
      }
      const p = r.payload || {},
        date = r.timestamp ?? r.time ?? "",
        time = typeof date === "number" ? date : Date.parse(date);
      const stamp =
          Number.isFinite(time) && Math.abs(time) < 8.64e15 ? time : 0,
        start = rows.length;
      const emit = (type, title, text, more = {}) => {
        const event = {
          time: stamp,
          type,
          title: clipped(title, 500),
          text: clipped(text, options.maxText),
          line,
          ...more,
        };
        if (options.maxText) event.text = clipped(event.text, options.maxText);
        if (options.compact) {
          delete event.changes;
          delete event.patch;
        }
        rows.push(event);
        return event;
      };
      const tool = (name, input, id) => {
        const detail = toolInfo(name, input);
        emit("tool", detail.title, detail.text, {
          call: str(id),
          paths: detail.paths,
          changes: detail.changes,
          ...(detail.moreEdits ? { moreEdits: true } : {}),
          ...(detail.morePaths ? { morePaths: true } : {}),
          ...(detail.patch ? { patch: detail.patch } : {}),
        });
      };
      const result = (id, out, bad = false) => {
        const s = body(out);
        // Some Codex results wrap the command output and exit code in JSON.
        if (s.trimStart().startsWith("{")) {
          try {
            const result = JSON.parse(s);
            if (
              result?.metadata?.exit_code != null &&
              Number(result.metadata.exit_code) !== 0
            )
              bad = true;
          } catch {
            /* plain output */
          }
        }
        bad =
          bad ||
          /(?:Process exited with code |exit code[:= ]+)[1-9]\d*|^error:|^Traceback \(most recent call last\)/im.test(
            s.slice(0, 4000),
          );
        emit(bad ? "error" : "result", bad ? "Error" : "Output", s, {
          call: str(id),
        });
      };
      if (
        ["session_meta", "turn_context", "response_item", "event_msg"].includes(
          r.type,
        )
      ) {
        meta.vendor = "Codex";
        if (typeof p.model === "string") meta.model = p.model;
        if (r.type === "session_meta") {
          meta.name = String(p.id ?? "");
          continue;
        }
        if (r.type === "turn_context") continue;
        switch (p.type) {
          case "function_call":
          case "custom_tool_call":
            tool(p.name, p.arguments ?? p.input, p.call_id);
            break;
          case "function_call_output":
          case "custom_tool_call_output":
            result(
              p.call_id,
              p.output,
              ["failed", "cancelled", "canceled"].includes(p.status),
            );
            break;
          case "user_message":
          case "agent_message":
            emit(
              p.type === "user_message" ? "user" : "reply",
              p.type === "user_message" ? "Prompt" : "Assistant",
              p.message,
            );
            break;
          case "message": {
            if (!["user", "assistant"].includes(p.role)) break;
            const value = body(p.content);
            if (value)
              emit(
                p.role === "user" ? "user" : "reply",
                p.role === "user" ? "Prompt" : "Assistant",
                value,
                { fallback: true },
              );
            break;
          }
          case "token_count": {
            const total = p.info?.total_token_usage;
            if (!total) break;
            const next = metrics(total);
            const usage = Object.fromEntries(
              Object.keys(next).map((k) => [
                k,
                Math.max(0, next[k] - codexTotals[k]),
              ]),
            );
            codexTotals = next;
            if (sum(usage)) emit("usage", "Tokens", str(total), { usage });
            break;
          }
          case "turn_aborted":
          case "error":
            emit(
              "error",
              "Interrupted",
              p.message ?? p.reason ?? "Turn interrupted",
            );
            break;
          case "task_complete":
            emit("done", "Completed", p.last_agent_message || "Task complete");
            break;
          case "task_started":
            emit("system", "Started", "Task started");
            break;
        }
      } else if (
        ["assistant", "user"].includes(r.type) &&
        !(r.title && r.text != null)
      ) {
        meta.vendor = "Claude Code";
        const m = r.message ?? r;
        if (typeof m.model === "string" && m.model !== "<synthetic>")
          meta.model = m.model;
        if (typeof r.sessionId === "string") meta.name = r.sessionId;
        const content = Array.isArray(m.content)
          ? m.content
          : [{ type: "text", text: typeof m === "string" ? m : m.content }];
        for (const c of content) {
          if (!c) continue;
          if (
            (c.type === "text" || typeof c === "string") &&
            (c.text || typeof c === "string")
          )
            emit(
              r.type === "user" ? "user" : "reply",
              r.type === "user" ? "Prompt" : "Assistant",
              c.text ?? c,
            );
          if (c.type === "tool_use") tool(c.name, c.input, c.id);
          if (c.type === "tool_result")
            result(c.tool_use_id, c.content, !!c.is_error);
        }
        if (m.usage && r.type === "assistant") {
          const usage = metrics(m.usage, "claude");
          // One message can be split across records. Keep its most recent counts.
          if (m.id && seenUsage.has(m.id)) seenUsage.get(m.id).usage = usage;
          else if (sum(usage)) {
            const target =
              rows.length > start
                ? rows.at(-1)
                : emit("usage", "Tokens", "Reported by Claude Code");
            target.usage = usage;
            if (m.id) seenUsage.set(m.id, target);
          }
        }
      } else if (typeof r.title === "string" && r.text != null) {
        const more = {};
        if (r.call) more.call = str(r.call);
        if (Array.isArray(r.paths))
          more.paths = r.paths
            .filter((x) => typeof x === "string")
            .slice(0, 200);
        if (Array.isArray(r.paths) && r.paths.length > 200)
          more.morePaths = true;
        if (r.usage)
          more.usage = Object.fromEntries(
            Object.keys(metrics()).map((k) => [k, number(r.usage[k])]),
          );
        emit(types.has(r.type) ? r.type : "reply", r.title, r.text, more);
      }
      if (rows.length === start) meta.skipped++;
    }
    // Remove mirrored Codex message records, preserving repeated real turns.
    const canonical = new Set(
      rows
        .filter((e) => !e.fallback && (e.type === "reply" || e.type === "user"))
        .map((e) => e.type + e.text),
    );
    const events = rows.filter(
      (e) => !e.fallback || !canonical.has(e.type + e.text),
    );
    const open = new Map();
    events.forEach((e, i) => {
      if (e.call && e.type === "tool") open.set(e.call, i);
      if (e.call && ["error", "result"].includes(e.type) && open.has(e.call)) {
        const j = open.get(e.call);
        events[j].peer = i;
        e.peer = j;
        open.delete(e.call);
        e.paths = events[j].paths;
        if (e.time >= events[j].time && events[j].time)
          events[j].duration = e.time - events[j].time;
      }
    });
    return { events, meta };
  }
  function stats(events) {
    const usage = metrics(),
      tools = new Map(),
      paths = new Set();
    let errors = 0,
      prompts = 0,
      calls = 0,
      start = 0,
      end = 0;
    for (const e of events) {
      if (e.usage) for (const k in usage) usage[k] += number(e.usage[k]);
      if (e.type === "tool") {
        calls++;
        tools.set(e.title, (tools.get(e.title) || 0) + 1);
      }
      if (e.type === "error") errors++;
      if (e.type === "user") prompts++;
      if (e.time) {
        start = start ? Math.min(e.time, start) : e.time;
        end = Math.max(end, e.time);
      }
      for (const path of e.paths ?? []) paths.add(path);
    }
    return {
      errors,
      prompts,
      calls,
      tools,
      paths,
      usage,
      tokens: sum(usage),
      start,
      end,
    };
  }
  function state(event) {
    if (!event) return "idle";
    const command = event.title + " " + event.text.slice(0, 480);
    switch (event.type) {
      case "done":
        return "done";
      case "error":
        return "error";
      case "user":
      case "system":
        return "plan";
      case "tool":
        if (
          /\b(test|pytest|vitest|jest|lint|tsc|cargo test|playwright|mocha|unittest)\b/i.test(
            command,
          )
        )
          return "test";
        if (
          /(spawn_agent|send_message|delegate|handoff|askuserquestion)|^Agent\b|^Task\b/i.test(
            event.title,
          )
        )
          return "sync";
        if (
          /^(Read|Grep|Glob|Search|WebFetch)\b|\b(cat|ls|rg|git diff|git status|grep|find)\b/i.test(
            command,
          )
        )
          return "read";
        return "code";
      case "reply":
        return "reply";
      default:
        return "read";
    }
  }
  return { parse, stats, state, sum };
})();
if (typeof module !== "undefined") module.exports = Session;
