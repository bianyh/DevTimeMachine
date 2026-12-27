const colors = {
  user: "#ffb1ce",
  reply: "#9dcaff",
  tool: "#c6afff",
  result: "#86e7c4",
  error: "#ff867e",
  done: "#ffce83",
  system: "#aca7b4",
  usage: "#97a4cc",
  checkpoint: "#cde889",
};
const labels = {
  all: t("All types", "全部"),
  user: t("Prompt", "提问"),
  reply: t("Assistant", "回复"),
  tool: t("Tool", "调用"),
  result: t("Output", "输出"),
  error: t("Error", "错误"),
  done: t("Done", "完成"),
  usage: t("Tokens", "用量"),
  system: t("Start", "开始"),
  checkpoint: t("Checkpoint", "快照"),
};
const rateNames = {
  input: t("Uncached input", "非缓存输入"),
  cached: t("Cache reads", "缓存读取"),
  write: t("Cache writes", "缓存写入"),
  output: t("Output", "输出"),
};
const dots = (type) => `<i class="dot" style="--dot:${colors[type]}"></i>`;
const mask = (s) => (privateView ? Replay.scrub(s) : String(s));
const money = (value) => "$" + value.toFixed(value < 0.01 ? 5 : 3);
const timestamp = (ms) => (ms ? new Date(ms).toISOString().slice(11, 19) : "—");
const pageSize = 80;
let events = [],
  metrics,
  turns,
  selected = 0,
  timer = null,
  tab = "events",
  page = 0,
  indices = [],
  marks = new Set(),
  rates = null;
let filePath = "",
  privateView = true,
  inPoint = 0,
  outPoint = 0,
  loaded = [],
  latestText = "",
  loading = 0;
function load(raw, demo = false) {
  const data = Session.parse(raw);
  if (!data.events.length)
    throw Error(
      t("No supported JSONL events found.", "没有找到可识别的 JSONL 事件。"),
    );
  stop();
  events = data.events;
  sessionIsDemo = demo;
  metrics = Session.stats(events);
  turns = Replay.grouped(events, Session.stats);
  marks.clear();
  tab = "events";
  page = 0;
  filePath = "";
  privateView = true;
  rates = null;
  inPoint = 0;
  outPoint = events.length - 1;
  if (demo) {
    marks.add(9);
    marks.add(11);
  } else clearVersions();
  $("q").value = "";
  $("kind").value = "all";
  $("seek").max = events.length - 1;
  $("mode").textContent = demo
    ? t("Demo · Search regression", "示例 · 搜索回归测试")
    : data.meta.vendor + " · " + fmt(events.length) + t(" events", " 条事件");
  $("legend").innerHTML = Object.keys(colors)
    .filter((k) => events.some((e) => e.type === k))
    .map(
      (k) =>
        `<button class="bare" data-kind="${k}">${dots(k)}${labels[k]}</button>`,
    )
    .join("");
  $("prevError").disabled = $("nextError").disabled = !metrics.errors;
  say(
    demo
      ? t(
          "Fictional session · Drop JSONL or .dtm files here.",
          "示例会话 · 将 JSONL 或 .dtm 文件拖入页面。",
        )
      : t("Local session · ", "本机会话 · ") +
          (data.meta.invalid + data.meta.skipped) +
          t(
            " unsupported or incomplete records skipped.",
            " 条无法识别或不完整的记录已跳过。",
          ),
  );
  selected = demo ? 11 : 0;
  stats();
  filter();
  show(selected);
}
function stats() {
  const cards = [
    [Replay.duration(metrics.end - metrics.start), t("Elapsed", "时长")],
    [compact(metrics.calls), t("Tool calls", "调用")],
    [fmt(metrics.errors), t("Errors", "错误")],
    [compact(metrics.tokens), t("Tokens", "令牌")],
  ];
  $("stats").innerHTML =
    cards
      .map(
        ([number, title]) =>
          `<div><strong>${number}</strong><span>${title}</span></div>`,
      )
      .join("") +
    `<button id="rateBtn"><strong>${rates ? money(Replay.cost(metrics.usage, rates)) : t("Rates", "费率")}</strong><span>${t("Cost ↗", "费用 ↗")}</span></button>`;
  $("rateBtn").onclick = () => {
    $("rates").innerHTML = Object.entries(rateNames)
      .map(
        ([key, label]) =>
          `<label>${label} · ${fmt(metrics.usage[key])}<input name="${key}" type="number" required min="0" max="100000" step="any" value="${rates?.[key] ?? ""}" placeholder="$/1M"></label>`,
      )
      .join("");
    $("pricing").showModal();
  };
}
$("rateForm").onsubmit = (e) => {
  e.preventDefault();
  rates = Object.fromEntries(new FormData(e.target));
  $("pricing").close();
  stats();
  list();
  show(selected);
};
$("kind").innerHTML = Object.entries(labels)
  .map(([value, text]) => `<option value="${value}">${text}</option>`)
  .join("");
function wave() {
  if (!events.length) return;
  const c = $("bars"),
    w = c.clientWidth,
    h = c.clientHeight,
    dpr = window.devicePixelRatio || 1,
    ctx = c.getContext("2d");
  c.width = w * dpr;
  c.height = h * dpr;
  ctx.scale(dpr, dpr);
  const n = events.length,
    bins = Math.min(Math.max(1, Math.floor(w / 5)), n),
    size = w / bins;
  for (let i = 0; i < bins; i++) {
    const start = Math.floor((i * n) / bins),
      end = Math.floor(((i + 1) * n) / bins);
    let event = events[start],
      len = 0,
      mark = false;
    for (let j = start; j < end; j++) {
      const e = events[j];
      if (marks.has(j)) mark = true;
      if (e.type === "error" || (e.text.length > len && event.type !== "error"))
        event = e;
      len = Math.max(len, e.text.length);
    }
    ctx.fillStyle = colors[event.type];
    ctx.globalAlpha =
      start > outPoint || end <= inPoint ? 0.16 : start > selected ? 0.45 : 1;
    const barHeight = Math.min(
      h - 16,
      9 + Math.log2(1 + len) * 5 + (event.type === "error" ? 12 : 0),
    );
    const width = Math.max(2, size - 3);
    // Individual records can be wider than a frame. Subdivide by line length.
    const parts = Math.max(1, Math.floor(width / 6));
    for (let part = 0; part < parts; part++) {
      const segment = event.text.slice(
        Math.floor((part * event.text.length) / parts),
        Math.floor(((part + 1) * event.text.length) / parts),
      );
      const height =
        parts === 1
          ? barHeight
          : barHeight *
            (0.33 + 0.67 * Math.min(1, (segment.trim().length + 1) / 8));
      const stripe = width / parts - (parts === 1 ? 0 : 2);
      ctx.beginPath();
      ctx.roundRect(
        i * size + 1 + (part * width) / parts,
        (h - height) / 2,
        stripe,
        height,
        Math.min(3, stripe / 2),
      );
      ctx.fill();
    }
    if (mark) {
      ctx.fillStyle = "#ffce83";
      ctx.fillRect(i * size + 1, h - 5, width, 3);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff";
  ctx.fillRect(((selected + 0.5) * w) / n - 1, 1, 2, h - 2);
}
new ResizeObserver(wave).observe($("wave"));
function filter(follow = true) {
  for (const b of $("tabs").children)
    b.classList.toggle("active", b.dataset.tab === tab);
  $("filters").hidden = !["events", "marked"].includes(tab);
  $("kind").hidden = tab === "marked";
  $("clearPath").hidden = !filePath || tab !== "events";
  $("clearPath").textContent = mask(filePath) + " ×";
  for (const b of $("legend").children)
    b.classList.toggle(
      "active",
      tab === "events" && b.dataset.kind === $("kind").value,
    );
  if (tab === "turns") indices = turns.map((_, i) => i);
  else if (tab === "files") indices = [...metrics.paths];
  else
    indices = Replay.search(events, {
      query: $("q").value,
      kind: tab === "marked" ? "marked" : $("kind").value,
      path: tab === "events" ? filePath : "",
      marks,
      redact: privateView,
    });
  const index =
    tab === "events" || tab === "marked" ? indices.indexOf(selected) : -1;
  page = follow && index >= 0 ? Math.floor(index / pageSize) : 0;
  list();
}
function list() {
  const start = page * pageSize,
    subset = indices.slice(start, start + pageSize);
  $("matches").textContent = indices.length
    ? start + 1 + "–" + (start + subset.length) + " / " + fmt(indices.length)
    : t("No results", "无结果");
  $("prevPage").disabled = page === 0;
  $("nextPage").disabled = start + pageSize >= indices.length;
  $("list").innerHTML =
    subset
      .map((idx, offset) => {
        let title,
          description,
          active,
          num,
          kind,
          time = "";
        if (tab === "files") {
          title = mask(idx.split("/").at(-1));
          description = mask(idx);
          active = filePath === idx;
          num = offset + 1 + start;
          kind = "tool";
        } else if (tab === "turns") {
          const s = turns[idx];
          title = mask(s.title);
          description = `${s.calls} ${t("calls", "调用")} · ${compact(s.tokens)} tk · ${rates ? money(Replay.cost(s.usage, rates)) : Replay.duration(s.end - s.start)}`;
          num = idx + 1;
          active = selected >= s.first && selected <= s.last;
          kind = "user";
        } else {
          const e = events[idx];
          title = mask(e.title);
          description = mask(Replay.summary(e).slice(0, 400));
          kind = e.type;
          active = selected === idx;
          num = marks.has(idx) ? "★" : idx + 1;
          time = timestamp(e.time);
        }
        return `<button data-item="${offset + start}" class="${active ? "active" : ""}"><small class="num">${num}</small>${dots(kind)}<span class="grow"><b class="clamp">${esc(title)}</b><small class="clamp">${esc(description)}</small></span><small class="time">${time}</small></button>`;
      })
      .join("") || "<p>" + t("No matching entries.", "没有匹配项。") + "</p>";
  const active = $("list").querySelector(".active");
  if (
    active &&
    (active.offsetTop < $("list").scrollTop ||
      active.offsetTop + active.offsetHeight >
        $("list").scrollTop + $("list").clientHeight)
  )
    $("list").scrollTop = active.offsetTop - 70;
}
function show(n, follow = true) {
  selected = clamp(n, 0, events.length - 1);
  const e = events[selected];
  $("seek").value = selected;
  $("pos").textContent = selected + 1 + " / " + fmt(events.length);
  $("mark").setAttribute("aria-pressed", marks.has(selected));
  $("scrub").setAttribute("aria-pressed", privateView);
  $("title").textContent = mask(e.title);
  $("eventType").textContent = labels[e.type];
  $("eventType").style.color = colors[e.type];
  $("time").textContent =
    timestamp(e.time) + (e.time ? " UTC" : "") + " · L" + e.line;
  let links = [];
  if (e.peer != null)
    links.push(
      `<button class="mini" data-peer>${t("Jump to", "转到")} ${esc(mask(events[e.peer].title.slice(0, 40)))} ↗</button>`,
    );
  for (const [i, path] of (e.paths ?? []).entries())
    links.push(
      `<button class="mini" data-path="${i}">${icon("file", 14)}${esc(mask(path))}</button>`,
    );
  if (e.duration)
    links.push("<small>" + Replay.duration(e.duration) + "</small>");
  if (e.usage)
    links.push(
      "<small>" +
        fmt(Session.sum(e.usage)) +
        " tk" +
        (rates ? " · " + money(Replay.cost(e.usage, rates)) : "") +
        "</small>",
    );
  $("links").innerHTML = links.join("");
  latestText = mask(Replay.changeText(e));
  const lines = latestText.split("\n");
  $("code").innerHTML =
    lines
      .slice(0, 1800)
      .map((s, i) => {
        const kind = s.startsWith("+")
          ? "add"
          : s.startsWith("-")
            ? "del"
            : s.startsWith("@@") || s.startsWith("***")
              ? "hunk"
              : "";
        return `<div class="line ${kind}"><span>${i + 1}</span><span>${esc(s)}</span></div>`;
      })
      .join("") +
    (lines.length > 1800
      ? "<small>… " +
        t(
          "Display limited to 1,800 lines. Copy for full event.",
          "仅展示前 1,800 行，复制可获取完整事件。",
        ) +
        "</small>"
      : "");
  $("code").scrollTop = 0;
  $("eventMeta").textContent =
    t("Export range ", "导出范围 ") + (inPoint + 1) + " — " + (outPoint + 1);
  $("back").disabled = selected === 0;
  $("next").disabled = selected === events.length - 1;
  if (follow && (tab === "events" || tab === "marked")) {
    const idx = indices.indexOf(selected);
    if (idx >= 0) page = Math.floor(idx / pageSize);
  }
  list();
  wave();
}
function byPath(path) {
  tab = "events";
  filePath = path;
  $("q").value = "";
  $("kind").value = "all";
  filter();
  if (indices.length && !indices.includes(selected)) show(indices[0]);
}
$("list").onclick = (e) => {
  const b = e.target.closest("[data-item]");
  if (!b) return;
  stop();
  const idx = indices[+b.dataset.item];
  if (tab === "files") byPath(idx);
  else show(tab === "turns" ? turns[idx].first : idx);
};
$("links").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  stop();
  if (b.hasAttribute("data-peer")) show(events[selected].peer);
  else byPath(events[selected].paths[+b.dataset.path]);
};
$("tabs").onclick = (e) => {
  const b = e.target.closest("[data-tab]");
  if (b) {
    tab = b.dataset.tab;
    filter();
  }
};
$("legend").onclick = (e) => {
  const b = e.target.closest("[data-kind]");
  if (!b) return;
  tab = "events";
  $("kind").value = $("kind").value === b.dataset.kind ? "all" : b.dataset.kind;
  filePath = "";
  $("q").value = "";
  filter();
};
$("prevPage").onclick = () => {
  page--;
  list();
  $("list").scrollTop = 0;
};
$("nextPage").onclick = () => {
  page++;
  list();
  $("list").scrollTop = 0;
};
let debounce;
$("q").oninput = () => {
  clearTimeout(debounce);
  debounce = setTimeout(() => filter(false), 150);
};
$("kind").onchange = () => filter(false);
$("clearPath").onclick = () => byPath("");
$("mark").onclick = () => {
  if (marks.has(selected)) marks.delete(selected);
  else marks.add(selected);
  filter();
  show(selected);
};
$("copy").onclick = () => copyText(latestText);
$("scrub").onclick = () => {
  privateView = !privateView;
  filter();
  show(selected);
  toast(
    privateView
      ? t("Best-effort masking on", "已开启基础脱敏")
      : t("Showing original text", "正在显示原始内容"),
  );
};
$("rangeStart").onclick = () => {
  inPoint = selected;
  outPoint = Math.max(inPoint, outPoint);
  show(selected);
};
$("rangeEnd").onclick = () => {
  outPoint = selected;
  inPoint = Math.min(inPoint, outPoint);
  show(selected);
};
$("resetRange").onclick = () => {
  inPoint = 0;
  outPoint = events.length - 1;
  show(selected);
};
function stop() {
  clearTimeout(timer);
  timer = null;
  $("play").innerHTML = icon("play") + t("Play", "播放");
  $("play").setAttribute("aria-label", t("Play", "播放"));
}
function schedule() {
  if (selected === events.length - 1) return stop();
  const ms = events[selected + 1].time - events[selected].time;
  const delay =
    $("speed").value === "actual" ? clamp(ms, 250, 5000) : +$("speed").value;
  timer = setTimeout(() => {
    show(selected + 1);
    schedule();
  }, delay);
}
function play() {
  if (timer != null) return stop();
  if (selected === events.length - 1) show(0);
  $("play").innerHTML = icon("pause") + t("Pause", "暂停");
  $("play").setAttribute("aria-label", t("Pause", "暂停"));
  schedule();
}
$("play").onclick = play;
$("speed").onchange = () => {
  if (timer != null) {
    clearTimeout(timer);
    schedule();
  }
};
$("seek").oninput = (e) => {
  stop();
  show(+e.target.value);
};
$("next").onclick = () => {
  stop();
  show(selected + 1);
};
$("back").onclick = () => {
  stop();
  show(selected - 1);
};
function errorJump(direction) {
  stop();
  for (let n = 1; n <= events.length; n++) {
    const i = (selected + n * direction + events.length) % events.length;
    if (events[i].type === "error") return show(i);
  }
}
$("nextError").onclick = () => errorJump(1);
$("prevError").onclick = () => errorJump(-1);

function preview() {
  const last =
    $("format").value === "handoff" ? Math.min(selected, outPoint) : outPoint;
  const data =
    last < inPoint
      ? ""
      : Replay.exportRange(
          events,
          inPoint,
          last,
          $("protect").checked,
          $("format").value,
          marks,
          $("savedOnly").checked,
        );
  $("preview").textContent =
    data.slice(0, 6000) +
    (data.length > 6000 ? "\n… " + t("Partial preview", "部分预览") : "");
  $("rangeLabel").textContent = data
    ? t("Events ", "事件 ") + (inPoint + 1) + " — " + (last + 1)
    : t(
        "Nothing selected. Change the range or add bookmarks.",
        "没有选中的事件，请调整范围或添加书签。",
      );
  $("download").disabled = !data;
  return data;
}
$("export").onclick = () => {
  stop();
  $("protect").checked = true;
  $("format").value = "markdown";
  $("savedOnly").checked = false;
  preview();
  $("share").showModal();
};
$("format").onchange =
  $("protect").onchange =
  $("savedOnly").onchange =
    preview;
$("download").onclick = () => {
  const data = preview();
  if (
    !data ||
    !confirm(
      t(
        "This file can contain private content, even with masking. Save locally?",
        "即使已脱敏，文件仍可能包含隐私信息。要在本地保存吗？",
      ),
    )
  )
    return;
  save(
    new Blob([data], { type: "text/plain" }),
    "session-" +
      $("format").value +
      ($("format").value === "jsonl" ? ".jsonl" : ".md"),
  );
  $("share").close();
};
let replaying = false,
  proposed = null,
  exampleOnly = false,
  sessionIsDemo = true;
const statusText = {
  applied: t("Applied", "已应用"),
  failed: t("Skipped failure", "失败已跳过"),
  pending: t("Awaiting result", "尚无回执"),
  early: t("Select an event after the checkpoint.", "请选择快照之后的事件。"),
  root: t(
    "Enter the original project directory below to map absolute paths.",
    "请在下方填写原项目目录以匹配绝对路径。",
  ),
  mixed: t("Mixed line endings.", "文件混用了多种换行符。"),
  overlap: t(
    "The edit overlaps the checkpoint or another edit.",
    "编辑时间与快照或另一条编辑重叠。",
  ),
  unstamped: t("A timestamp is missing.", "缺少时间戳。"),
  ambiguous: t("The change lacks unique context.", "无法唯一定位修改位置。"),
  mismatch: t("The original text did not match.", "找不到完全匹配的原文。"),
  truncated: t("The edit is incomplete.", "编辑内容不完整。"),
  limit: t("The change exceeds the replay limit.", "修改超出回放上限。"),
  unverified: t("Could not confirm success.", "无法确认修改成功。"),
  unsupported: t("Unsupported edit format.", "无法识别这项修改。"),
};
function clearVersions() {
  loaded = [];
  proposed = null;
  replaying = false;
  $("versions").hidden = true;
  $("captureIntro").hidden = false;
  $("compare").textContent = "";
  $("logRoot").value = "";
  $("audit").replaceChildren();
  $("outcome").textContent = "";
  $("path").replaceChildren();
  $("revision").replaceChildren();
  $("captureStatus").textContent = "";
}
function displayCapture(before, after, compare) {
  // Bound the visual diff separately. A download still contains the full file.
  const cap = 96000;
  const clipped = after.length > cap || (compare && before.length > cap);
  let start = 0;
  if (clipped && compare && before !== after) {
    const end = Math.min(before.length, after.length);
    let offset = 0;
    while (offset < end && before[offset] === after[offset]) offset++;
    start = Math.max(0, offset - 700);
  }
  const text = compare
    ? Replay.diff(
        before.slice(start, start + cap),
        after.slice(start, start + cap),
      )
    : after.slice(0, cap);
  const rows = mask(text.slice(0, cap)).split("\n");
  $("compare").innerHTML =
    rows
      .slice(0, 1800)
      .map((line) => {
        const cls = compare
          ? line[0] === "+"
            ? "add"
            : line[0] === "-"
              ? "del"
              : line.startsWith("@@")
                ? "hunk"
                : ""
          : "";
        return `<span class="${cls}">${esc(line) || " "}</span>`;
      })
      .join("\n") +
    (clipped || rows.length > 1800 || text.length > cap
      ? "\n… " + t("Partial preview", "仅预览部分文本")
      : "");
  $("compare").scrollTop = 0;
}
function compare() {
  if (!loaded.length) return;
  const i = +$("revision").value,
    chosen = loaded[i].files[+$("path").value];
  proposed = null;
  if (!replaying) {
    const old = loaded[i - 1]?.files.find((f) => f.path === chosen.path);
    displayCapture(old?.text, chosen.text, !!old);
    $("captureStatus").textContent =
      (old
        ? t("Compared with previous capture", "对比上一快照")
        : t("Full file view", "文件内容")) +
      " · " +
      t("Downloads keep the original text.", "下载保留未经脱敏的原始内容。");
    return;
  }
  const idx = +$("moment").value - 1;
  const file = Revision.project(
    loaded[i],
    chosen.path,
    events,
    idx,
    $("logRoot").value.trim(),
  );
  proposed = file.derived;
  $("propose").disabled = !proposed;
  $("momentLabel").textContent =
    `#${idx + 1} / ${fmt(events.length)}   ·   ${labels[events[idx].type]}   ·   ${timestamp(events[idx].time)}`;
  const outcome = $("outcome");
  outcome.className = file.blocked
    ? "blocked"
    : file.applied
      ? "confirmed"
      : "";
  outcome.textContent = file.blocked
    ? t("Stopped · ", "已停止 · ") + statusText[file.blocked]
    : file.applied
      ? fmt(file.applied) +
        t(" confirmed edit" + (file.applied === 1 ? "" : "s"), " 次已确认修改")
      : t(
          "No confirmed edits yet. Showing the checkpoint.",
          "尚无已确认的修改，当前显示基准快照。",
        );
  $("audit").innerHTML = file.history
    .slice(-100)
    .map((step) => {
      const applied = step.status === "applied",
        pos = step.index;
      const title = `#${pos + 1} · ${step.title} · ${statusText[step.status]} ↗`;
      return `<button class="mini ${applied ? "verified" : ""}" data-inspect="${pos}">${esc(title)}</button>`;
    })
    .join("");
  if (file.blocked === "root") $("pathMapping").open = true;
  displayCapture(
    file.before,
    file.text,
    file.applied > 0 && !$("whole").checked,
  );
  $("captureStatus").textContent = t(
    "Proposed version from structured edits. Shell commands and manual changes are missing. Downloads include unmasked source.",
    "候选版本仅根据结构化编辑推算，无法涵盖终端命令和手动修改。下载包含未经脱敏的源码。",
  );
}
function paths(keep = false) {
  const i = +$("revision").value;
  const old = keep ? $("path").selectedOptions[0]?.textContent : null;
  $("path").innerHTML = loaded[i].files
    .map((file, j) => `<option value="${j}">${esc(mask(file.path))}</option>`)
    .join("");
  if (old != null) {
    const index = loaded[i].files.findIndex((file) => mask(file.path) === old);
    if (index >= 0) $("path").value = index;
  }
  compare();
}
function setReplay(enable) {
  if (!loaded.length || (enable && sessionIsDemo !== exampleOnly)) return;
  replaying = enable;
  $("traceEdits").setAttribute("aria-pressed", enable);
  $("adjacent").setAttribute("aria-pressed", !enable);
  $("projection").hidden =
    $("propose").hidden =
    $("wholeLabel").hidden =
      !enable;
  $("version").hidden = enable;
  $("jump").textContent = enable
    ? t("View event", "查看事件")
    : t("Nearest event", "跳到最近事件");
  $("revision").value = enable ? 0 : loaded.length - 1;
  paths(true);
}
function versions(captures, example = false) {
  clearVersions();
  loaded = captures.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  exampleOnly = example;
  $("versions").hidden = false;
  $("captureIntro").hidden = true;
  $("revision").innerHTML = loaded
    .map((c, i) => `<option value="${i}">${i + 1} · ${esc(c.time)}</option>`)
    .join("");
  $("moment").max = events.length;
  $("moment").value = events.length;
  $("whole").checked = false;
  $("pathMapping").open = false;
  $("traceEdits").disabled = sessionIsDemo !== exampleOnly;
  $("traceEdits").title = $("traceEdits").disabled
    ? t(
        "Open a matching session and checkpoint first.",
        "请先打开对应会话与快照。",
      )
    : "";
  setReplay(false);
  if ($("traceEdits").disabled)
    $("captureStatus").textContent = t(
      "For replay, open a matching session first, then load its checkpoint.",
      "如需回放，请先打开对应会话，再载入该会话的快照。",
    );
}
$("snap").onclick = () => {
  stop();
  if (loaded.length) paths(true);
  $("checkpoints").showModal();
};
$("forget").onclick = clearVersions;
$("pickCheckpoint").onclick = () => $("captures").click();
$("sampleCheckpoint").onclick = () => versions([...Demo.snapshots], true);
$("revision").onchange = () => paths(true);
$("path").onchange = $("whole").onchange = compare;
$("logRoot").oninput = $("moment").oninput = compare;
$("traceEdits").onclick = () => {
  if (!replaying) setReplay(true);
};
$("adjacent").onclick = () => {
  if (replaying) setReplay(false);
};
$("atCursor").onclick = () => {
  $("moment").value = selected + 1;
  compare();
};
$("atEnd").onclick = () => {
  $("moment").value = events.length;
  compare();
};
function inspectEvent(index) {
  $("checkpoints").close();
  show(index);
}
$("audit").onclick = (e) => {
  const item = e.target.closest("[data-inspect]");
  if (item) inspectEvent(+item.dataset.inspect);
};
$("propose").onclick = () => {
  if (!proposed || !replaying) return;
  if (
    confirm(
      t(
        "Save this proposed version as a plaintext .dtm checkpoint with unmasked source? Review it before use.",
        "将候选版本保存为包含未经脱敏源码的明文 .dtm 快照吗？请在使用前核对。",
      ),
    )
  ) {
    save(
      new Blob([JSON.stringify(proposed)], { type: "application/json" }),
      "proposal-" + $("moment").value + ".dtm",
    );
  }
};

$("jump").onclick = () => {
  if (replaying) return inspectEvent(+$("moment").value - 1);
  const time = Date.parse(loaded[+$("revision").value].time);
  let best = -1;
  events.forEach((e, i) => {
    if (
      e.time &&
      (best < 0 || Math.abs(e.time - time) < Math.abs(events[best].time - time))
    )
      best = i;
  });
  if (best === -1) {
    $("captureStatus").textContent = t(
      "The log has no timestamps.",
      "日志没有时间戳。",
    );
    return;
  }
  $("checkpoints").close();
  show(best);
};
$("version").onclick = () => {
  const chosen = loaded[+$("revision").value].files[+$("path").value];
  if (
    confirm(
      t(
        "Download the original, unmasked file as plain text?",
        "确认下载未经脱敏的原始文本吗？",
      ),
    )
  )
    save(
      new Blob([chosen.text], { type: "text/plain" }),
      chosen.path.split("/").at(-1) + ".txt",
    );
};
async function files(input) {
  const serial = ++loading;
  try {
    if (!input.length) return;
    if (input.every((f) => f.name.endsWith(".dtm"))) {
      if (input.length > 16 || input.reduce((s, f) => s + f.size, 0) > 25e6)
        throw Error(
          t(
            "Select at most 16 captures totaling 25 MB.",
            "最多载入 16 份快照，合计 25 MB。",
          ),
        );
      const snapshots = await Promise.all(
        input.map(async (f) => Checkpoint.validate(JSON.parse(await f.text()))),
      );
      if (serial !== loading) return;
      stop();
      versions(snapshots);
      if (!$("checkpoints").open) $("checkpoints").showModal();
      return;
    }
    if (input.length !== 1 || input[0].size > 32e6)
      throw Error(
        t(
          "Open a single JSONL log up to 32 MB.",
          "请打开单个不超过 32 MB 的 JSONL 日志。",
        ),
      );
    const raw = await input[0].text();
    if (serial === loading) load(raw);
  } catch (err) {
    const message =
      err instanceof SyntaxError
        ? t("Invalid checkpoint format.", "快照格式错误。")
        : err.message;
    if ($("checkpoints").open) $("captureStatus").textContent = message;
    else toast(message);
  }
}
$("open").onclick = () => $("file").click();
$("file").onchange = $("captures").onchange = (e) => {
  files([...e.target.files]);
  e.target.value = "";
};
fileDrop(
  t("Drop a JSONL session or .dtm captures", "放下 JSONL 会话或 .dtm 快照"),
  files,
);
document.addEventListener("keydown", (e) => {
  if (typing(e)) return;
  if (e.key === "/") {
    e.preventDefault();
    tab = "events";
    filter();
    $("q").focus();
  }
  if (e.key === "ArrowRight") $("next").click();
  if (e.key === "ArrowLeft") $("back").click();
  if (e.key.toLowerCase() === "b") $("mark").click();
  if (e.key.toLowerCase() === "e") errorJump(e.shiftKey ? -1 : 1);
  if (e.code === "Space" && e.target.tagName !== "BUTTON") {
    e.preventDefault();
    play();
  }
});
guide(
  [
    t("Read a session", "查看会话"),
    t(
      "Drop a Codex or Claude Code JSONL file. Bars show text length. A red segment flags an error. Timed mode clamps gaps to 0.25–5 seconds.",
      "拖入 Codex 或 Claude Code 的 JSONL。条形高度表示文本长度，红色表示错误。按时间播放会将间隔限制在 0.25–5 秒。",
    ),
  ],
  [
    t("Move around", "快捷键"),
    t(
      "Space plays. Use ← → for events, E or Shift + E for errors, B for bookmarks and / for search. Filters change the index only.",
      "空格播放，左右键前后移动，E 或 Shift + E 跳转错误，B 收藏，/ 搜索。筛选仅影响左侧列表。",
    ),
  ],
  [
    t("Protect your data", "隐私保护"),
    t(
      "No network calls. Masking is a heuristic. Set in and out points before export. The handoff ends at the current event. No commands run.",
      "本地处理，不发送网络请求。脱敏可能有遗漏。导出前可设置范围，交接文档截至当前事件。程序不会执行日志命令。",
    ),
  ],
);
load(Demo.events, true);
if (params.get("tour") === "edit") {
  $("snap").click();
  $("sampleCheckpoint").click();
  $("traceEdits").click();
  $("moment").value = 13;
  compare();
}
