// A checkpoint is opt-in, plain UTF-8 and independent of an agent's transcript.
const Checkpoint = (() => {
  const FORMAT = "devtimemachine/checkpoint-v1";
  const MAX_FILES = 100;
  const MAX_BYTES = 2_000_000;
  const encoder = new TextEncoder();
  function safeName(name) {
    if (typeof name !== "string" || name.length > 400 || !name.length)
      throw Error("Expected a relative file path.");
    for (const part of name.split("/")) {
      if (
        !part ||
        part.startsWith(".") ||
        /[<>:"\\|?*\x00-\x1f]/.test(part) ||
        /[. ]$/.test(part) ||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
      )
        throw Error("Unsupported path. Use visible files and relative paths.");
      if (
        /^(node_modules|credentials|secrets?|id_rsa|id_ed25519)(\.|$)|\.(key|pem|p12|pfx|env)$/i.test(
          part,
        )
      )
        throw Error("Private or dependency files are excluded.");
    }
    return name;
  }
  function validate(obj) {
    if (
      obj?.format !== FORMAT ||
      !Array.isArray(obj.files) ||
      obj.files.length < 1 ||
      obj.files.length > MAX_FILES
    )
      throw Error("Expected a checkpoint containing 1–100 files.");
    const time = Date.parse(obj.time);
    if (!Number.isFinite(time)) throw Error("Invalid checkpoint time.");
    let size = 0;
    const seen = new Set();
    const files = obj.files.map((item) => {
      const path = safeName(item?.path);
      if (seen.has(path.toLowerCase()))
        throw Error("Duplicate path in checkpoint.");
      seen.add(path.toLowerCase());
      if (typeof item.text !== "string" || item.text.includes("\0"))
        throw Error("Expected UTF-8 text files.");
      size += encoder.encode(item.text).length;
      if (size > MAX_BYTES) throw Error("Checkpoint exceeds 2 MB.");
      return { path, text: item.text };
    });
    return { format: FORMAT, time: new Date(time).toISOString(), files };
  }
  return { FORMAT, MAX_FILES, MAX_BYTES, safeName, validate };
})();
if (typeof module !== "undefined") module.exports = Checkpoint;
