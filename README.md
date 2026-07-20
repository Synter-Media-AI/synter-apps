# Synter Native AI Apps

Small, polished, open-source sample applications for the [Synter](https://syntermedia.ai) platform: cross-channel advertising for AI agents and developers. Manage Google, Meta, LinkedIn, Microsoft, Reddit, TikTok, and X from one API, with 19 platforms for reporting and 14+ for writes.

Each app is self-contained, honest about what the SDK actually does today, and runnable in minutes with an API key from [syntermedia.ai/developer](https://syntermedia.ai/developer).

## The apps

| App | Stack | What it shows |
| --- | --- | --- |
| [`campaign-pulse/`](./campaign-pulse) | Next.js (App Router), TypeScript | A server-rendered "morning pulse" dashboard: enabled campaigns, 7-day totals, and a daily spend sparkline via `@synterai/sdk-js`. The API key never reaches the browser. |
| [`daily-digest/`](./daily-digest) | Python | A cron-friendly script that prints a tidy terminal digest of performance and daily spend via the `synter` PyPI package, with a `--json` mode. |
| [`agent-optimizer/`](./agent-optimizer) | TypeScript (tsx) | The agent safety contract: find the worst-CPA campaign, prepare a budget shift, confirm the target with a name readback, and write only with an explicit `--apply`. |

## The Synter developer surface

| Surface | Install | Notes |
| --- | --- | --- |
| TypeScript SDK | `npm install @synterai/sdk-js` | [npm](https://www.npmjs.com/package/@synterai/sdk-js). Server-side only; the key is a secret. |
| Python SDK | `pip install synter` | [PyPI](https://pypi.org/project/synter/). Sync `Synter` and async `AsyncSynter` clients. |
| Rust SDK | `cargo add synter` | [crates.io](https://crates.io/crates/synter) |
| CLI | `npm install -g synter` | [npm](https://www.npmjs.com/package/synter). `synter login`, `synter pull google -d 7`, `synter execute <script> --arg key=value --json` |
| Hosted MCP | `https://mcp.syntermedia.ai` | 140+ tools for Claude Code, Claude Desktop, Cursor, Codex, ChatGPT, and VS Code, with an `X-Synter-Key` header. Dry-run-by-default `execute` with target readback. |
| VS Code extension | `SynterAI.synter-vscode` | [Marketplace](https://marketplace.visualstudio.com/items?itemName=SynterAI.synter-vscode) |
| Claude Code plugin | [Synter-Media-AI/plugin](https://github.com/Synter-Media-AI/plugin) | Skills and MCP config for agentic advertising workflows |

Docs live at [docs.syntermedia.ai](https://docs.syntermedia.ai).

## Getting started

1. Create an API key (`syn_...`) at [syntermedia.ai/developer](https://syntermedia.ai/developer).
2. Pick an app directory and follow its README.
3. Keys are secrets: use environment variables, never commit them, and never ship them to a browser.

## License

MIT. See [LICENSE](./LICENSE).
