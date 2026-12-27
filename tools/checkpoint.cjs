// Run in your working directory. Source files are never modified.
const fs = require("node:fs");
const path = require("node:path");
const Checkpoint = require("../checkpoint.js");
function capture(files) {
  if (!files.length || files.length > Checkpoint.MAX_FILES)
    throw Error("Specify 1–100 individual files.");
  let bytes = 0;
  const selected = files.map((input) => {
    const relative = Checkpoint.safeName(input.split(path.sep).join("/"));
    let source = process.cwd();
    for (const part of relative.split("/")) {
      source = path.join(source, part);
      if (fs.lstatSync(source).isSymbolicLink())
        throw Error("Choose regular files, not links.");
    }
    const stat = fs.statSync(source);
    if (!stat.isFile()) throw Error("Specify individual files.");
    bytes += stat.size;
    if (bytes > Checkpoint.MAX_BYTES)
      throw Error("Selected files exceed 2 MB.");
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(fs.readFileSync(source));
    return { path: relative, text };
  });
  return Checkpoint.validate({
    format: Checkpoint.FORMAT,
    time: new Date().toISOString(),
    files: selected,
  });
}
function restore(value, folder) {
  const { files } = Checkpoint.validate(value);
  const dir = path.resolve(folder);
  fs.mkdirSync(dir, { mode: 0o700 });
  for (const file of files) {
    const target = path.join(dir, file.path);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, file.text, { flag: "wx", mode: 0o600 });
  }
  return files.length;
}
function main([action, name, ...args]) {
  if (action === "save" && name?.endsWith(".dtm")) {
    const data = capture(args);
    fs.writeFileSync(name, JSON.stringify(data), { flag: "wx", mode: 0o600 });
    console.log(
      "Saved " +
        data.files.length +
        " files. The checkpoint contains plaintext. Keep it private.",
    );
  } else if (
    action === "restore" &&
    name?.endsWith(".dtm") &&
    args.length === 1
  ) {
    if (fs.statSync(name).size > 13_000_000)
      throw Error("Checkpoint file too large.");
    const count = restore(JSON.parse(fs.readFileSync(name, "utf8")), args[0]);
    console.log(
      "Restored " +
        count +
        " files in " +
        args[0] +
        ". Review before using them.",
    );
  } else
    throw Error(
      "Usage: node tools/checkpoint.cjs save before.dtm src/main.js README.md\n       node tools/checkpoint.cjs restore before.dtm new-folder",
    );
}
if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
module.exports = { capture, restore };
