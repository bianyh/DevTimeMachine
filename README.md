<div align="center">
  <a href="https://bianyh.github.io/DevTimeMachine/"><img width="56" height="56" src="assets/icon.svg" alt=""></a>
  <h1>DevTimeMachine</h1>
  <p><strong>Find the failed test, inspect the edit that fixed it, and hand off a reproducible excerpt.</strong></p>
  <p><a href="https://bianyh.github.io/DevTimeMachine/"><strong>▶ Try it in your browser</strong></a>　·　<a href="https://github.com/bianyh/DevTimeMachine/archive/refs/heads/main.zip">Download ZIP</a>　·　<a href="https://bianyh.github.io/AgentTown/gallery/">Project gallery</a>　·　<a href="README.zh-CN.md">简体中文</a></p>
  <a href="https://bianyh.github.io/DevTimeMachine/"><img src="demo.gif" width="100%" alt="DevTimeMachine · interactive demo with fictional data"></a>
</div>

## Solve the demo in a minute

[Open the player](https://bianyh.github.io/DevTimeMachine/). Press **E** to find a failed test. Follow **Jump to Shell** to see the command. Use **→** to step through the fix. The colored timeline encodes event type and approximate text length. Underlines mark saved events.

| Task | How |
| --- | --- |
| Replay your own session | Drop one local Codex CLI rollout or Claude Code JSONL file up to 32 MB. No upload or login. |
| Find an expensive turn | Click **Rates** to enter your own prices per million tokens. **Turns** groups events from each prompt to the next. |
| Review a file | Use **Files** to filter recorded paths. Structured Edit blocks are shown as line diffs. |
| Save a walkthrough | Mark useful events with **B**, set the in/out points, then export Markdown or JSONL. |
| Continue elsewhere | Choose the handoff format. It stops at the current event or the end of the selected range, whichever comes first. |

**Space** plays or pauses. **← / →** move one event, **E / Shift + E** navigate errors, **/** searches. The index can be filtered while playback still follows the original order. Timed playback clamps gaps to 0.25–5 seconds.

## Restore real files with opt-in checkpoints

A tool call may show only part of a file. Capture full UTF-8 files explicitly before a risky change. Run these commands in your own working directory, pointing to the downloaded helper.

```sh
node /path/to/DevTimeMachine/tools/checkpoint.cjs save before.dtm src/main.js README.md
# After editing, capture a second version
node /path/to/DevTimeMachine/tools/checkpoint.cjs save after.dtm src/main.js README.md
node /path/to/DevTimeMachine/tools/checkpoint.cjs restore before.dtm recovered-copy
```

Open both `.dtm` files under **Checkpoints**. Compare matching paths, jump to the nearest timestamp, or save a file as text. Restore requires a **new directory** and leaves the working tree alone. Review the recovered files before copying them back. The tool accepts up to 100 visible files totaling 2 MB per capture. Missing files stop the capture. Symlinks, hidden paths and common private file types are rejected.

> [!IMPORTANT]
> A checkpoint contains **unencrypted source text**. Keep it outside version control. The viewer never executes logged commands. Checkpoints restore chosen files only, and cannot recreate the runtime environment, credentials or agent state.

## What did this file look like at event 13?

[Try the edit timeline](https://bianyh.github.io/DevTimeMachine/?tour=edit) and move the slider from **12** to **13**. The call at #12 is still pending. Only the matching success message at #13 changes the preview. Click the edit badge to inspect the recorded call.

For your own work, open the **original** JSONL session first. Under **Checkpoints** load a capture made before the edit, choose **Replay edits**, select a file, then move the slider. Supply the original project directory if the log uses absolute paths. The directory is used only as a string prefix.

```sh
# Preview the confirmed edits through the 13th displayed event
node tools/rebuild.cjs before.dtm session.jsonl src/main.js --to 13
# Save the latest proposal, then inspect it in a new directory
node tools/rebuild.cjs before.dtm session.jsonl src/main.js --root /work/project --out review.dtm
node tools/checkpoint.cjs restore review.dtm review-folder
```

A proposal contains one unmasked file. Replay handles exact Codex `Update File` patches and Claude Code `Edit`, `MultiEdit` and `Write` records with matching, recognized success messages. It skips failed or pending calls. Ambiguous context, partial edits, mixed line endings in patches, conflicting timestamps or unknown results can stop replay. Use the last matching checkpoint for reliable recovery.

A transcript is incomplete evidence. Manual edits, shell commands, skipped lines, renames, file creation and deletion are outside this model. The candidate may differ from what was on disk. Always review the diff.

## Reading the numbers

The parser pairs calls and results by ID and understands Codex cumulative usage and Claude message usage. Cache reads, cache creation, uncached input and output are priced separately. One rate card applies to the whole log. Missing usage, mixed models and incomplete sessions affect estimates. Use the result for planning.

Unknown lines and standalone reasoning blocks are ignored. Each event body is capped at 96,000 characters. The detail view displays up to 1,800 lines. JSONL export contains normalized events and can be reopened here or in [AgentTown](https://github.com/bianyh/AgentTown). Masking is best effort for common identifiers, home paths and assignment values. Read the full export before sharing. Bookmarks and rates live only in this tab.

## Run locally

Extract the ZIP and run the built-in local server from the project directory with Node.js 22+. It serves only app files on loopback and requires no npm install. You can also generate a self-contained `DevTimeMachine.html` with `node tools/portable.cjs` and open it directly. The demo and local imports work offline.

```sh
node tools/serve.cjs
```

Open [127.0.0.1:8085](http://127.0.0.1:8085/). Press **?** for help. Switch between English and Chinese in the header.

## Tests and contributions

Use Node.js 22+ for the tests. The browser checks use Playwright Core. The default engine is Chromium. Set `BROWSER=firefox` or `BROWSER=webkit` for another Playwright engine and `BROWSER_PATH` to specify a matching binary.

```sh
node --test tests/*.test.cjs
npm install --no-save --package-lock=false playwright-core
CHROME=/path/to/chromium node tests/browser.cjs
```

When reporting a bug, include a minimal example with fictional data, browser version and expected behavior. Please keep private files out of issues and pull requests.

## License

[MIT](LICENSE) · Self-hosted fonts distributed via Fontsource · [jetbrains-mono](assets/jetbrains-mono-LICENSE.txt) · [manrope](assets/manrope-LICENSE.txt)
