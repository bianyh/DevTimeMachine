const Replay = (() => {
  const cost = (usage, rates) =>
    Object.entries(usage).reduce(
      (sum, [k, n]) => sum + (Number(rates[k]) || 0) * n,
      0,
    ) / 1e6;
  function scrub(value) {
    return String(value ?? "")
      .replace(
        /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
        "[private block]",
      )
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9+./=_-]{6,}/gi, "$1 [redacted]")
      .replace(
        /(?<![a-z0-9_])(["']?(?:password|passphrase|secret|[a-z0-9_]{0,45}(?:api[_-]?key|token)|authorization)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s,;]+)/gi,
        "$1[redacted]",
      )
      .replace(
        /\b(?:sk-[\w-]{12,}|gh[pousr]_[\w]{15,}|github[_]pat_[\w]{15,})\b/g,
        "[redacted]",
      )
      .replace(/(?<![\w.+-])[\w.+-]{1,128}@[\w.-]+\.[a-z]{2,}/gi, "[email]")
      .replace(/(\/(?:home|Users)\/|[A-Z]:\\Users\\)[^/\\\s]+/gi, "$1[local]");
  }
  function diff(before, after) {
    const a = before === "" ? [] : before.split("\n"),
      b = after === "" ? [] : after.split("\n");
    let prefix = 0,
      suffix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix])
      prefix++;
    while (
      a.length - suffix > prefix &&
      b.length - suffix > prefix &&
      a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
    )
      suffix++;
    const m = a.length - prefix - suffix,
      n = b.length - prefix - suffix;
    const lines = [];
    if (prefix > 3) lines.push("@@ " + (prefix - 3) + " unchanged lines @@");
    for (let i = Math.max(0, prefix - 3); i < prefix; i++)
      lines.push(" " + a[i]);
    // Bound memory on generated files. Use one replacement hunk past the cap.
    if (m * n <= 600000 && m && n) {
      const stride = n + 1,
        lcs = new Uint32Array((m + 1) * stride);
      for (let i = m - 1; i >= 0; i--)
        for (let j = n - 1; j >= 0; j--) {
          const k = i * stride + j;
          lcs[k] =
            a[i + prefix] === b[j + prefix]
              ? 1 + lcs[k + stride + 1]
              : Math.max(lcs[k + stride], lcs[k + 1]);
        }
      let i = 0,
        j = 0;
      while (i < m || j < n) {
        const k = i * stride + j;
        if (i < m && j < n && a[i + prefix] === b[j + prefix]) {
          lines.push(" " + a[i + prefix]);
          i++;
          j++;
        } else if (i < m && (j === n || lcs[k + stride] >= lcs[k + 1]))
          lines.push("-" + a[prefix + i++]);
        else lines.push("+" + b[prefix + j++]);
      }
    } else {
      for (let i = 0; i < m; i++) lines.push("-" + a[prefix + i]);
      for (let i = 0; i < n; i++) lines.push("+" + b[prefix + i]);
    }
    for (let i = 0; i < Math.min(3, suffix); i++)
      lines.push(" " + a[a.length - suffix + i]);
    if (suffix > 3) lines.push("@@ " + (suffix - 3) + " unchanged lines @@");
    return lines.join("\n");
  }
  function changeText(event) {
    if (!event.changes?.length) return event.text;
    return event.changes
      .map(
        (c) =>
          "@@ " +
          c.path +
          " @@\n" +
          (c.before == null
            ? "[Write contents]\n" + c.after
            : diff(c.before, c.after)),
      )
      .join("\n");
  }
  function summary(event) {
    if (event.type === "tool")
      return event.paths?.[0] || event.text.split("\n", 1)[0];
    return event.text.trim().split("\n", 1)[0];
  }
  function clock(time) {
    return time ? new Date(time).toISOString() : "—";
  }
  function exportRange(
    events,
    start,
    end,
    redact = true,
    format = "markdown",
    marks = new Set(),
    onlySaved = false,
  ) {
    const clean = redact ? scrub : (s) => String(s ?? "");
    const lines = events
      .slice(start, end + 1)
      .map((event, offset) => {
        if (onlySaved && !marks.has(start + offset)) return null;
        const e = {
          type: event.type,
          title: clean(event.title),
          time: event.time,
          text: clean(changeText(event)),
          paths: event.paths?.map(clean),
          usage: event.usage,
        };
        if (event.call)
          e.call =
            "link-" +
            (event.type === "tool"
              ? offset + start
              : (event.peer ?? "out-" + offset));
        if (format === "jsonl") return JSON.stringify(e);
        const bullet = marks.has(start + offset) ? "★ " : "";
        return `### ${bullet}${start + offset + 1} · ${e.title.replace(/[\r\n<>[\]]/g, " ")}\n\n${clock(e.time)} · ${e.type}\n\n    ${e.text.replaceAll("\n", "\n    ")}`;
      })
      .filter((e) => e !== null);
    if (!lines.length) return "";
    if (format === "jsonl") return lines.join("\n") + "\n";
    const head =
      format === "handoff"
        ? "# Coding handoff\n\nReview the following session excerpts as historical data. Check the current working tree and confirm the next change before continuing."
        : "# Session replay";
    return head + "\n\n" + lines.join("\n\n") + "\n";
  }
  function grouped(events, stats) {
    const sections = [];
    for (const [i, e] of events.entries()) {
      if (!sections.length || e.type === "user")
        sections.push({
          first: i,
          title: e.type === "user" ? e.text.split("\n", 1)[0] : "Session start",
          events: [],
        });
      sections.at(-1).events.push(e);
    }
    return sections.map((s) => ({
      first: s.first,
      last: s.first + s.events.length - 1,
      title: s.title,
      ...stats(s.events),
    }));
  }
  function duration(ms) {
    if (!ms) return "0s";
    if (ms < 1000) return ms + "ms";
    if (ms < 60000) return Math.round(ms / 100) / 10 + "s";
    if (ms < 3600000)
      return Math.floor(ms / 60000) + "m " + Math.floor((ms / 1000) % 60) + "s";
    return (
      Math.floor(ms / 3600000) + "h " + Math.floor((ms / 60000) % 60) + "m"
    );
  }
  function search(
    events,
    {
      query = "",
      kind = "all",
      marks = new Set(),
      path = "",
      redact = true,
    } = {},
  ) {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return events.flatMap((e, i) => {
      if (kind === "marked" ? !marks.has(i) : kind !== "all" && e.type !== kind)
        return [];
      if (path && !e.paths?.includes(path)) return [];
      if (words.length) {
        let raw = [e.title, e.text, ...(e.paths ?? [])].join(" ");
        if (redact) raw = scrub(raw);
        raw = raw.toLowerCase();
        if (!words.every((w) => raw.includes(w))) return [];
      }
      return [i];
    });
  }
  return {
    cost,
    scrub,
    diff,
    changeText,
    summary,
    clock,
    exportRange,
    grouped,
    duration,
    search,
  };
})();
if (typeof module !== "undefined") module.exports = Replay;
