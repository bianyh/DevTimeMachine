// Work with an explicit capture and transcript only. Logged paths are labels.
const fs = require("node:fs");
const Checkpoint = require("../checkpoint.js");
const Revision = require("../revision.js");
const Session = require("../session.js");
const usage =
  "Usage: node tools/rebuild.cjs before.dtm log.jsonl src/file.js [--to event] [--root /project] [--out review.dtm]";
function input(name, limit) {
  const stat = fs.lstatSync(name);
  if (!stat.isFile() || stat.size > limit)
    throw Error("Expected a regular input file within the size limit.");
  return new TextDecoder("utf-8", { fatal: true }).decode(
    fs.readFileSync(name),
  );
}
function main([snapshot, log, path, ...flags]) {
  if (!snapshot?.endsWith(".dtm") || !log || !path || flags.length % 2)
    throw Error(usage);
  const args = new Map();
  for (let i = 0; i < flags.length; i += 2) {
    const name = flags[i],
      value = flags[i + 1];
    if (
      !["--root", "--to", "--out"].includes(name) ||
      args.has(name) ||
      !value ||
      value.startsWith("--")
    )
      throw Error(usage);
    args.set(name, value);
  }
  if (args.has("--out") && !args.get("--out").endsWith(".dtm"))
    throw Error(usage);
  if (args.has("--to") && !/^[1-9]\d*$/.test(args.get("--to")))
    throw Error(usage);
  Checkpoint.safeName(path);
  const base = Checkpoint.validate(JSON.parse(input(snapshot, 13000000)));
  const { events, meta } = Session.parse(input(log, 32000000));
  if (!events.length) throw Error("No supported events.");
  const to = Number(args.get("--to") || events.length);
  const projection = Revision.project(
    base,
    path,
    events,
    to - 1,
    args.get("--root"),
  );
  console.log(
    `Event ${to} of ${events.length} · ${projection.applied} confirmed edits`,
  );
  if (meta.invalid)
    console.warn(
      `Skipped ${meta.invalid} invalid log records. The timeline may be incomplete.`,
    );
  for (const point of projection.history) {
    console.log(`#${point.index + 1}  ${point.title}  ${point.status}`);
  }
  if (projection.blocked === "root")
    throw Error(
      "Supply the exact recorded project directory with --root to map absolute paths.",
    );
  if (projection.blocked)
    throw Error("Replay stopped: " + projection.blocked + ". No file written.");
  if (!projection.derived)
    throw Error("No confirmed edit for this path in the selected range.");
  if (args.has("--out")) {
    fs.writeFileSync(args.get("--out"), JSON.stringify(projection.derived), {
      flag: "wx",
      mode: 0o600,
    });
    console.log(
      "Saved one unmasked file in a plaintext checkpoint. Compare it with your working tree before using it.",
    );
  } else
    console.log(
      "Preview only. Use --out review.dtm to save a proposed checkpoint.",
    );
  return projection;
}
if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(
      e instanceof SyntaxError ? "Invalid checkpoint JSON." : e.message,
    );
    process.exitCode = 1;
  }
}
module.exports = { main };
