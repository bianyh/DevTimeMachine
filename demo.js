// A fictional two-turn session. It stays separate from imported sessions.
const Demo = (() => {
  const start = Date.UTC(2026, 3, 7, 10, 42, 0);
  const before = `export function matches(label, query) {
  return label.includes(query)
}
`;
  const after = `export function matches(label, query) {
  const term = query.trim().toLowerCase()
  if (!term) return true
  return label.toLowerCase().includes(term)
}
`;
  const path = "src/search.ts";
  const events = [
    [
      "user",
      "Prompt",
      "Search should ignore case and whitespace. Add a regression test.",
    ],
    [
      "reply",
      "Assistant",
      "I’ll check how search handles input and run the existing tests.",
    ],
    ["tool", "Read", path, "1"],
    ["result", "Output", before, "1"],
    ["tool", "Read", "tests/search.test.ts", "2"],
    ["result", "Output", 'expect(matches("Orbit", "Orb")).toBe(true)', "2"],
    [
      "tool",
      "Edit",
      '*** Update File: tests/search.test.ts\n@@\n+expect(matches("Orbit", " ORB  ")).toBe(true)',
      "3",
    ],
    ["result", "Output", "Applied changes", "3"],
    ["tool", "Shell", "npm test -- search", "4"],
    [
      "error",
      "Error",
      "FAIL tests/search.test.ts:16\nExpected true, received false.",
      "4",
    ],
    [
      "reply",
      "Assistant",
      "The needle needs to be trimmed. Both strings should use the same case.",
    ],
    [
      "tool",
      "Edit",
      "*** Update File: src/search.ts\n@@\n export function matches(label, query) {\n-  return label.includes(query)\n+  const term = query.trim().toLowerCase()\n+  if (!term) return true\n+  return label.toLowerCase().includes(term)\n }",
      "5",
    ],
    ["result", "Output", "Applied changes to src/search.ts", "5"],
    ["tool", "Shell", "npm test -- search", "6"],
    ["result", "Output", "PASS tests/search.test.ts\n8 tests passed", "6"],
    ["user", "Prompt", "Can you cover an empty query as well?"],
    [
      "tool",
      "Edit",
      '*** Update File: tests/search.test.ts\n@@\n+expect(matches("Orbit", "  ")).toBe(true)',
      "7",
    ],
    ["result", "Output", "Test added.", "7"],
    ["tool", "Shell", "npm test", "8"],
    ["result", "Output", "All 43 tests passed.", "8"],
    [
      "reply",
      "Assistant",
      "Search now ignores case and surrounding spaces. Blank queries match everything.",
    ],
    ["done", "Completed", "Ready for review."],
  ]
    .map(([type, title, text, call], i) =>
      JSON.stringify({
        type,
        title,
        text,
        call,
        time: start + 3400 * i,
        paths: ["Read", "Edit"].includes(title)
          ? [text.includes("tests/") ? "tests/search.test.ts" : path]
          : [],
        usage:
          i % 3 === 1
            ? { input: 750 + 43 * i, cached: i * 80, output: 420 + 12 * i }
            : undefined,
      }),
    )
    .join("\n");
  const snapshots = [before, after].map((text, i) => ({
    time: new Date(start + 3400 * (i ? 12 : 3)).toISOString(),
    format: Checkpoint.FORMAT,
    files: [{ path, text }],
  }));
  return { events, snapshots };
})();
