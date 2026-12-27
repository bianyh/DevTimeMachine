const $ = (id) => document.getElementById(id),
  say = (s) => ($("notice").textContent = s),
  esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (x) => "&#" + x.charCodeAt(0) + ";");
function save(blob, name) {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function parseLog(raw) {
  let events = [];
  for (let line of raw.split("\n")) {
    try {
      let r = JSON.parse(line),
        p = r.payload || r,
        kind = p.type,
        time = r.timestamp || r.time || "",
        m = r.message || p;
      function push(type, title, text) {
        if (text != null)
          events.push({
            time,
            type,
            title,
            text:
              typeof text === "string" ? text : JSON.stringify(text, null, 2),
          });
      }
      if (r.type === "response_item" || r.type === "event_msg") {
        if (kind === "function_call" || kind === "custom_tool_call") {
          let a = p.arguments ?? p.input;
          try {
            a = JSON.parse(a);
          } catch {}
          push("tool", p.name, a?.cmd ?? a);
        }
        if (
          kind === "function_call_output" ||
          kind === "custom_tool_call_output"
        )
          push("result", "Output", p.output);
        if (kind === "user_message" || kind === "agent_message")
          push(
            kind === "user_message" ? "user" : "reply",
            kind === "user_message" ? "Prompt" : "Assistant",
            p.message,
          );
        if (kind === "token_count" && p.info?.total_token_usage)
          push("usage", "Cumulative tokens", p.info.total_token_usage);
        if (kind === "task_complete")
          push("done", "Completed", p.last_agent_message || "Task complete");
      } else if (["assistant", "user"].includes(r.type)) {
        for (let c of Array.isArray(m.content)
          ? m.content
          : [{ type: "text", text: m.content }]) {
          if (c.type === "text")
            push(
              r.type === "user" ? "user" : "reply",
              r.type === "user" ? "Prompt" : "Assistant",
              c.text,
            );
          if (c.type === "tool_use") push("tool", c.name, c.input);
          if (c.type === "tool_result")
            push("result", c.is_error ? "Error" : "Output", c.content);
        }
      } else if (r.title && r.text) push(r.type || "reply", r.title, r.text);
    } catch {}
  }
  return events;
}

let events = [
    ["user", "Prompt", "Add a dark mode toggle to the settings screen."],
    ["tool", "Read", "src/settings.ts"],
    ["result", "Output", 'export const theme = "light"'],
    [
      "tool",
      "apply_patch",
      '*** Update File: src/settings.ts\n@@\n- export const theme = "light"\n+ export const theme = localStorage.getItem("theme") ?? "light"\n+ export function toggleTheme() {\n+   const next = theme === "light" ? "dark" : "light"\n+   localStorage.setItem("theme", next)\n+ }',
    ],
    ["tool", "Shell", "npm test"],
    ["result", "Error", "ReferenceError: localStorage is not defined"],
    ["tool", "Edit", "+ const storage = globalThis.localStorage"],
    ["tool", "Shell", "npm test"],
    ["result", "Output", "12 tests passed"],
    ["reply", "Assistant", "Theme preferences now persist."],
    ["usage", "Cumulative tokens", "8,421"],
    ["done", "Completed", "Ready for review."],
  ].map(([type, title, text], i) => ({
    type,
    title,
    text,
    time: "10:42:" + String(i * 4).padStart(2, "0"),
  })),
  index = 3,
  timer;
function color(e) {
  return e.title === "Error"
    ? "#ff7869"
    : { tool: "#c6acff", user: "#f2a1cb", result: "#8de4c8", done: "#facb75" }[
        e.type
      ] || "#98bdf6";
}
function list() {
  let q = $("q").value.toLowerCase(),
    matches = events
      .map((e, i) => i)
      .filter((i) =>
        (events[i].title + " " + events[i].text).toLowerCase().includes(q),
      );
  let from = Math.max(0, matches.indexOf(index) - 12);
  $("list").innerHTML =
    matches
      .slice(from, from + 100)
      .map(
        (i) =>
          `<button data-i="${i}" class="row ${i === index ? "active" : ""}"><small>${String(i + 1).padStart(2, "0")}</small><span style="color:${color(events[i])}">●</span>${esc(events[i].title.slice(0, 36))}</button>`,
      )
      .join("") || "<p>No matches</p>";
  let a = $("list").querySelector(".active");
  if (a) $("list").scrollTop = a.offsetTop - 110;
}
function show(i) {
  index = Math.max(0, Math.min(events.length - 1, i));
  let e = events[index];
  for (let k of ["title", "time"]) $(k).textContent = e[k];
  $("kind").textContent = e.type;
  $("kind").style.color = color(e);
  $("detail").innerHTML = e.text
    .slice(0, 50000)
    .split("\n")
    .map(
      (l) =>
        `<span style="color:${l.startsWith("+") ? "#8de4c8" : l.startsWith("-") ? "#ff877b" : "inherit"}">${esc(l)}</span>`,
    )
    .join("\n");
  $("pos").textContent = index + 1 + " / " + events.length;
  $("seek").max = events.length - 1;
  $("seek").value = index;
  $("wave").innerHTML = Array.from(
    { length: Math.min(events.length, 200) },
    (_, j) => {
      let i = Math.floor((j * events.length) / Math.min(events.length, 200)),
        a = events[i];
      return `<button aria-label="Event ${i + 1}" data-i="${i}" style="background:${color(a)};height:${Math.min(100, 15 + Math.log2(a.text.length + 1) * 8)}%;opacity:${i <= index ? 1 : 0.35}"></button>`;
    },
  ).join("");
  list();
}
function stop() {
  clearInterval(timer);
  timer = null;
  $("play").textContent = "▶ Play";
}
function play() {
  if (timer) return stop();
  if (index === events.length - 1) show(0);
  $("play").textContent = "Ⅱ Pause";
  timer = setInterval(() => {
    show(index + 1);
    if (index === events.length - 1) stop();
  }, +$("speed").value);
}
$("play").onclick = play;
$("speed").onchange = () => {
  if (timer) {
    stop();
    play();
  }
};
$("back").onclick = () => show(index - 1);
$("next").onclick = () => show(index + 1);
$("seek").oninput = (e) => show(+e.target.value);
$("q").oninput = list;
$("list").onclick = $("wave").onclick = (e) => {
  let b = e.target.closest("button");
  if (b) show(+b.dataset.i);
};
$("file").onchange = async (e) => {
  let f = e.target.files[0];
  if (!f) return;
  stop();
  let data = parseLog(await f.text());
  if (!data.length) return say("No supported events found");
  events = data;
  $("mode").textContent = f.name;
  $("q").value = "";
  show(0);
  say("Local session · Review private content before export.");
};
$("export").onclick = () => {
  if (
    confirm(
      "Export the full session including prompts and outputs? Review it for private data before sharing.",
    )
  )
    save(
      new Blob([
        events
          .map(
            (e) =>
              "## " +
              e.time +
              " " +
              e.title +
              "\n\n    " +
              e.text.replaceAll("\n", "\n    "),
          )
          .join("\n\n"),
      ]),
      "session.md",
    );
};
show(index);
say("Bar height represents event length · Click to seek.");
