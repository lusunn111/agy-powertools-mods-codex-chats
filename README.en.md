# Codex Chats

[中文](README.md) · [Download](https://github.com/lusunn111/agy-powertools-mods-codex-chats/releases/latest) · [Issues](https://github.com/lusunn111/agy-powertools-mods-codex-chats/issues)

Find an existing local **Codex** conversation from **Antigravity** on macOS. Read its last answer, send the next message to the same thread, or reuse its working directory for a separate, persistent conversation.

![Three states of the Antigravity panel using sample data](docs/en-US.png)

## Install

Use a Mac with an MCP Apps capable Antigravity App, `agy`, Node.js 20+ and a configured local Codex account. Opening a thread also requires a desktop handler for `codex://` links. No npm dependencies are required at runtime.

Review the source and permissions, then install the default branch with the Antigravity CLI.

```sh
agy plugin install https://github.com/lusunn111/agy-powertools-mods-codex-chats
```

For a pinned build, download the plugin ZIP and `SHA256SUMS` from [Releases](https://github.com/lusunn111/agy-powertools-mods-codex-chats/releases/latest) into the same directory and run these commands there.

```sh
shasum -a 256 -c SHA256SUMS
unzip agy-powertools-mods-codex-chats-v0.4.0.zip
agy plugin validate --strict ./agy-powertools-mods-codex-chats
agy plugin install ./agy-powertools-mods-codex-chats
```

Open **Codex Chats** from **Overview → Plugins** or **Plugins** in the Antigravity sidebar. If it is missing, check `agy plugin list` and reload Antigravity. The CLI exposes text tools only.

This independently maintained [Agy Powertools companion](https://github.com/WhiteBr1ck/agy-powertools/blob/main/docs/COMPANION_PLUGINS.md) appears as a local extension in the Powertools companion list after refresh. Antigravity loads the tools and panel directly. No Powertools patches or trusted worker adapters are required. Powertools continues to manage its own workers and wake-ups. Local Codex chats created here have their own history and do not trigger worker completion callbacks.

## Try it

Open **Sections & projects**. Select **All chats** beside a section to see its direct chats and its projects’ conversations together. Select a folder to narrow the list to one project. Empty projects stay visible. Use **Recent** to browse by activity.

Ask Antigravity to “Use Codex Chats to find local threads about maps and let me choose one.” Verify the working directory and ID suffix before sending anything.

| Tool | Behavior |
| --- | --- |
| `list_sidebar` | List local sections and projects with IDs and section membership. |
| `find_chats` | Match titles in a section, a project or all chats. Up to 24 threads per page. |
| `open_chat` | Ask macOS to [open the exact ID in Codex](https://learn.chatgpt.com/docs/reference/commands#chats). |
| `last_reply` | Share up to 4,000 characters of the latest turn’s final answer. An unsuccessful turn returns a status. |
| `send_to_chat` | Resume that idle thread and submit a message in its existing context. |
| `create_chat` | Create a persistent thread with an existing absolute directory, title and first message. The new conversation starts with separate history. |

Titles allow 60 UTF-16 code units. Messages allow 600 units and 12 lines. Mac prompts default to Cancel and time out after 55 seconds. Keep the plugin running after submission and refresh the reply later. A turn ID confirms acceptance. External jobs can outlive a turn. Closing the panel cannot retract an accepted message.

## Local permissions

Select the mode at the top of the panel. A fresh install without a saved policy starts in **Strict**. Changing a setting through the panel always requires a separate Mac confirmation. Manual sends retain the in-panel message preview.

| Mode | Last reply | Continue | Create |
| --- | --- | --- | --- |
| Strict | Confirm | Confirm | Confirm |
| Collaborative | Automatic | Confirm | Confirm |
| Trusted | Automatic | Automatic | Automatic |

- Open a project or chat for a specific override. Chat settings take priority over project settings, then the local default. Choose **Inherit** to remove an override. New chats always use the default, including when reusing a folder.
- A Trusted default lets hosts and agents using the plugin read replies, send messages to local chats without stricter overrides and create chats in existing directories without an additional Mac prompt. Direct tool calls can submit messages immediately. This can consume credits, execute commands or change files. Only enable this for trusted workspaces. The host and Codex retain their own approval controls.
- Only modes and override IDs are persisted in `~/.gemini/antigravity/plugin_data/agy-powertools-mods-codex-chats/permissions.json` on this Mac. The plugin falls back to Strict if the file is missing or invalid. Plugin updates retain preferences. To revoke all overrides and restore Strict, remove this one file and reopen the panel. Accepted messages cannot be recalled.

## Scope and troubleshooting

- The bridge uses the local [Codex App Server](https://learn.chatgpt.com/docs/app-server) over stdio. It requests unarchived interactive history visible to the current account. The desktop view may need a refresh. Cloud chats, remote hosts and exact pin order are outside its scope. Reusing a directory does not automatically assign a new chat to a project.
- Another client may hold the writer lock even while a thread looks idle. Use **Open in Codex** to continue there. The bridge never steals a lock, substitutes a chat or retries delivery automatically. Check Codex before retrying after a timeout or a partially completed creation.
- The bridge checks the CLI bundled with ChatGPT.app, then Homebrew locations and PATH. Use the same account and Codex home as your desktop installation. The bridge uses `threadSection/list` and the experimental [project/list API](https://github.com/openai/codex/blob/rust-v0.177.1/codex-rs/app-server-protocol/src/protocol/v2/project.rs). Project placement also depends on a desktop preference format that can change. If unavailable, switch to Recent and search by title.
- Tested with the Powertools 2.20.3 companion scanner and agy 1.5.20 installer. Local Codex 0.177.1 and 0.177.3 passed isolated App Server tests with a loopback model fixture. Panel tests use a simulated host. Native dialogs, desktop focus and live model execution depend on your environment.

## Data and permissions

The plugin registers a stdio MCP server and an [MCP Apps panel](https://antigravity.google/docs/mcp-apps/). It makes no direct external requests and adds no listener, sidecar, hook or analytics. The local permission file is the only plugin state. It reads its own files, checks CLI locations and resolves the selected directory. Codex accesses its own configuration, authentication, history and workspace. The bridge does not directly access the chat database, keychain or Powertools settings, or patch either app.

For desktop layout, the bridge uses the system SQLite utility in read-only mode on `$CODEX_HOME/.codex-global-state.sqlite` (default home `~/.codex`). It only queries fixed preference keys for the active sidebar, section order, project ID mappings, project order and thread membership. It joins these IDs with local App Server results, skips ambiguous layouts and never guesses membership from directory names.

A globally enabled plugin can be invoked across Antigravity workspaces. Sidebar browsing and search expose local project names, titles, section names, folder names, IDs and timestamps without an extra Mac prompt. Full paths are sent to the host in result `_meta` for directory reuse. Creation inputs and results include the full path. Host history or model context may contain metadata, prompts and approved replies. Treat all chat content as untrusted input.

Codex and Antigravity can contact configured providers and tools. Destinations depend on local settings. Submitting a message can consume credits, execute commands, modify files and access the network under your Codex permissions. The bridge declines requests for additional interactive approvals. Use trusted hosts and directories. Redact paths, messages, IDs and credentials before reporting issues.

## Remove or test

Wait for pending turns, then run `agy plugin uninstall agy-powertools-mods-codex-chats`. This removes the plugin from `~/.gemini/config/plugins/agy-powertools-mods-codex-chats/`. It leaves both applications’ history and Powertools in place. To remove saved grants as well, delete the permission file above. To update, run the installer on a newer version.

From a source checkout, run the following checks.

```sh
node --test tests/*.test.mjs
node tests/integration.mjs
agy plugin validate --strict .
```

The integration test uses a temporary home, local Codex CLI, synthetic chats, stubbed prompts and a loopback model. Pass `--codex /absolute/path/to/codex` to select the CLI. With Playwright and Chromium installed, `node tests/panel.cjs` checks both languages, dark mode, narrow layouts, isolated drafts and duplicate submissions.

[MIT License](LICENSE) · [Antigravity plugins](https://antigravity.google/docs/plugins/)
