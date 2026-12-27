# DevTimeMachine

Replay local Codex and Claude Code sessions, step by step.

![DevTimeMachine screenshot with example data](preview.png)

## Run locally

Download the [ZIP](https://github.com/bianyh/DevTimeMachine/archive/refs/heads/main.zip) and open `index.html` in a modern desktop browser. For a stable local origin and access to browser features that require localhost, run the following from the project folder.

```sh
python3 -m http.server 8085 --bind 127.0.0.1
```

Open http://127.0.0.1:8085. No build, account or package installation required.

## Replay a session

Open a local Codex CLI rollout or Claude Code JSONL file. Seek with the slider, search text, click an event or play at 1× to 4×. Playback uses equal time per event. The bars sample up to 200 events. Search displays a window of up to 100 matches. The detail pane displays up to 50,000 characters.

The parser reads common prompts, replies, tool calls, outputs and Codex usage events, skipping unknown records. This viewer has no shell access and cannot roll files back or rerun commands. Markdown export includes **all parsed events**, potentially including private prompts and command output. Keep logs and exports private.

## Development

Edit the plain HTML, CSS and JavaScript directly. Reload the page to test. The preview uses fictional demo data. Contributions with a reproducible example are welcome. Please remove personal information from examples and screenshots.

## License

[MIT](LICENSE)
