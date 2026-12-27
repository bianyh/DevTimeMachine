// Read-only projection of one checkpoint file. A transcript cannot prove the
// state of the working tree. Apply only paired, successful, structured edits.
const Revision = (() => {
  const CP =
    typeof module !== "undefined" ? require("./checkpoint.js") : Checkpoint;
  const reject = (code) => {
    throw Error(code);
  };
  function relative(filename, root = "") {
    const clean = (s) =>
      String(s || "")
        .replaceAll("\\", "/")
        .replace(/^\.\//, "");
    const name = clean(filename),
      base = clean(root).replace(/\/+$/, "");
    if (!name || name.split("/").includes("..")) return "";
    if (/^(?:[A-Za-z]:|\/)/.test(name))
      return base && name.startsWith(base + "/")
        ? name.slice(base.length + 1)
        : "";
    return name;
  }
  function change(text, delta) {
    if (delta.incomplete) reject("truncated");
    if (delta.before == null) {
      if (!delta.full) reject("truncated");
      return delta.after;
    }
    if (!delta.before) {
      if (text === "") return delta.after;
      reject("ambiguous");
    }
    const first = text.indexOf(delta.before);
    if (first < 0) reject("mismatch");
    if (delta.all) {
      const increase = delta.after.length - delta.before.length;
      if (increase > 0) {
        let size = text.length;
        for (
          let i = first;
          i !== -1;
          i = text.indexOf(delta.before, i + delta.before.length)
        ) {
          size += increase;
          if (size > CP.MAX_BYTES) reject("limit");
        }
      }
      // A callback preserves literal replacement strings such as '$&'.
      return text.replaceAll(delta.before, () => delta.after);
    }
    if (text.indexOf(delta.before, first + 1) >= 0) reject("ambiguous");
    return (
      text.slice(0, first) +
      delta.after +
      text.slice(first + delta.before.length)
    );
  }
  function patches(raw) {
    // Keep the leading space on context lines and stop at each file boundary.
    const rows = raw.replace(/\r\n/g, "\n").split("\n");
    while (rows.at(-1) === "") rows.pop();
    const files = [];
    let file = null,
      hunk = null,
      ended = false,
      begun = false;
    for (const line of rows) {
      if (ended) reject("unsupported");
      if (line === "*** Begin Patch") {
        if (begun || file) reject("unsupported");
        begun = true;
        continue;
      }
      if (line === "*** End Patch") {
        ended = true;
        continue;
      }
      const m = line.match(
        /^\*\*\* (Update File|Add File|Delete File|Move to): (.+)$/,
      );
      if (m) {
        if (m[1] === "Move to" && file) file.kind = "Move to";
        file = { kind: m[1], path: m[2].trim(), hunks: [] };
        files.push(file);
        hunk = null;
        continue;
      }
      if (!file || hunk?.end) reject("unsupported");
      if (line === "*** End of File") {
        if (!hunk) reject("unsupported");
        hunk.end = true;
        continue;
      }
      if (/^@@(?: |$)/.test(line)) {
        hunk = null;
        continue;
      }
      if (!hunk) {
        hunk = { before: [], after: [], end: false };
        file.hunks.push(hunk);
      }
      if (![" ", "+", "-"].includes(line[0])) reject("unsupported");
      if (line[0] !== "+") hunk.before.push(line.slice(1));
      if (line[0] !== "-") hunk.after.push(line.slice(1));
    }
    if (
      (raw.startsWith("*** Begin Patch") && !ended) ||
      raw.endsWith("… [truncated]")
    )
      reject("truncated");
    return files;
  }
  function patch(text, file) {
    if (file.kind !== "Update File" || !file.hunks.length)
      reject("unsupported");
    const newline = text.includes("\r\n") ? "\r\n" : "\n";
    if (newline === "\r\n" && /(^|[^\r])\n/.test(text)) reject("mixed");
    const finalBreak = text.endsWith(newline);
    if ((text.match(/\n/g) || []).length > 200000) reject("limit");
    const original = text.split(newline);
    if (finalBreak) original.pop();
    const output = [];
    let lower = 0,
      work = 0;
    // The entire patch must match. Do not fall back to similar lines or whitespace.
    for (const { before, after, end } of file.hunks) {
      if (!before.length) reject("ambiguous");
      let match = -1;
      for (let i = lower; i <= original.length - before.length; i++) {
        if (end && i + before.length !== original.length) continue;
        let j = 0;
        for (; j < before.length; ++j) {
          if (++work > 5_000_000) reject("limit");
          if (original[i + j] !== before[j]) break;
        }
        if (j < before.length) continue;
        if (match !== -1) reject("ambiguous");
        match = i;
      }
      if (match === -1) reject("mismatch");
      for (let j = lower; j < match; j++) output.push(original[j]);
      for (const row of after) output.push(row);
      lower = match + before.length;
    }
    for (let j = lower; j < original.length; j++) output.push(original[j]);
    return output.join(newline) + (output.length && finalBreak ? newline : "");
  }
  const matches = (file, name, root) => relative(file, root) === name;
  function deltas(event, name, root) {
    if (event.changes?.length) {
      if (event.moreEdits) reject("truncated");
      return event.changes
        .filter((c) => matches(c.path, name, root))
        .map((delta) => (text) => change(text, delta));
    }
    const raw = event.patch || event.text || "";
    if (
      raw.startsWith("*** Begin Patch") ||
      raw.startsWith("*** Update File: ")
    ) {
      return patches(raw)
        .filter((p) => matches(p.path, name, root))
        .map((p) => (text) => patch(text, p));
    }
    return [];
  }
  function confirmed(raw) {
    let text = raw.trim();
    if (text.startsWith("{")) {
      try {
        const out = JSON.parse(text);
        if (
          out?.metadata?.exit_code !== undefined &&
          Number(out.metadata.exit_code) !== 0
        )
          return false;
        if (typeof out.output === "string") text = out.output.trim();
      } catch {
        return false;
      }
    }
    return /^(?:ok(?:\s*$|[.!\n])|success(?:fully)?\b|applied (?:the |changes|patch)\b|done\b|updated (?:the )?(?:file|following)|file (?:created|updated|written) successfully|(?:the )?file [^\n]{1,1000} (?:has been|was) (?:written|updated|edited|created) successfully|successfully (?:updated|edited|replaced|created)|已成功(?:修改|编辑|更新|写入))/i.test(
      text,
    );
  }
  function project(capture, name, events, selected, root = "") {
    const base = CP.validate(capture);
    const item = base.files.find((f) => f.path === name);
    if (!item) reject("missing");
    if (
      !Number.isInteger(selected) ||
      selected < 0 ||
      selected >= events.length
    )
      reject("range");
    const time = Date.parse(base.time),
      target = events[selected].time;
    const history = [];
    let text = item.text,
      applied = 0,
      blocked = "",
      unknown = 0,
      scanned = 0,
      last = time;
    if (!target) blocked = "unstamped";
    else if (target < time) blocked = "early";
    for (let index = 0; index <= selected && !blocked; index++) {
      const event = events[index];
      if (event.type !== "tool") continue;
      const writing =
        /^(?:Edit|MultiEdit|Write|apply_patch|functions\.apply_patch)$/i.test(
          event.title,
        );
      if (!writing) continue;
      const result = event.peer == null ? null : events[event.peer];
      if (result?.time && result.time <= time) continue;
      const files = event.paths || [];
      if (event.morePaths || !files.length) {
        if (result?.type === "result" && event.peer <= selected)
          blocked = "unsupported";
        continue;
      }
      if (!files.some((file) => matches(file, name, root))) {
        if (
          result?.type === "result" &&
          event.peer <= selected &&
          files.some(
            (file) =>
              !relative(file, root) &&
              String(file)
                .replaceAll("\\", "/")
                .endsWith("/" + name),
          )
        )
          unknown++;
        continue;
      }
      const point = { index, peer: event.peer, title: event.title, status: "" };
      history.push(point);
      if (!result || event.peer > selected || result.type !== "result") {
        // Pending and failed commands never change the projected file.
        point.status =
          result && event.peer <= selected && result.type === "error"
            ? "failed"
            : "pending";
        continue;
      }
      try {
        if (
          result.peer !== index ||
          result.call !== event.call ||
          !result.text.trim()
        )
          reject("unverified");
        if (
          /(?:apply_patch verification failed|patch failed|failed to find expected lines|(?:^|\n)(?:failed|error|aborted|canceled)\b)/im.test(
            result.text.slice(0, 512),
          )
        ) {
          point.status = "failed";
          continue;
        }
        if (!confirmed(result.text)) reject("unverified");
        if (!event.time || !result.time || !target) reject("unstamped");
        if (
          event.time <= time ||
          result.time < event.time ||
          result.time > target ||
          event.time < last
        )
          reject("overlap");
        const updates = deltas(event, name, root);
        if (!updates.length) reject("unsupported");
        let candidate = text;
        for (const apply of updates) {
          scanned += candidate.length;
          if (scanned > 60000000) reject("limit");
          candidate = apply(candidate);
          if (candidate.length > CP.MAX_BYTES) reject("limit");
        }
        if (new TextEncoder().encode(candidate).length > CP.MAX_BYTES)
          reject("limit");
        if (candidate.includes("\0")) reject("unsupported");
        text = candidate;
        last = result.time;
        point.status = "applied";
        applied++;
      } catch (err) {
        blocked = [
          "unverified",
          "limit",
          "ambiguous",
          "mismatch",
          "truncated",
          "unsupported",
          "mixed",
          "unstamped",
          "overlap",
        ].includes(err.message)
          ? err.message
          : "unsupported";
        point.status = blocked;
      }
    }
    if (unknown && !blocked) blocked = "root";
    const derived =
      !blocked && applied
        ? CP.validate({
            format: CP.FORMAT,
            time: new Date(target).toISOString(),
            files: [{ path: name, text }],
          })
        : null;
    return {
      before: item.text,
      text,
      history,
      applied,
      blocked,
      unknown,
      derived,
    };
  }
  return { relative, change, patches, patch, project };
})();
if (typeof module !== "undefined") module.exports = Revision;
