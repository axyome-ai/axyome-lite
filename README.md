<div align="center">
  <h1>Axyome Lite</h1>
  <p><strong>Your AI coding dashboard for Copilot, Claude Code and Codex: usage, credits, limits and every chat. Local only: no account, no network.</strong></p>
  <p>
    <a href="https://marketplace.visualstudio.com/items?itemName=axyome-ai.axyome-lite"><img src="https://img.shields.io/badge/Install-VS%20Code%20Marketplace-007ACC?style=for-the-badge" alt="Install from the VS Code Marketplace" height="36" /></a>
    <a href="https://open-vsx.org/extension/axyome-ai/axyome-lite"><img src="https://img.shields.io/badge/Install-Open%20VSX-A60EE5?style=for-the-badge" alt="Install from Open VSX (Cursor, Windsurf, VSCodium)" height="36" /></a>
    <a href="https://www.npmjs.com/package/axyome-lite"><img src="https://img.shields.io/badge/Install-npm-CB3837?style=for-the-badge" alt="Install the command line from npm" height="36" /></a>
  </p>
  <p>Free and open source · MIT licence · nothing sent anywhere</p>
</div>

![The Home tab of the dashboard: prompts, tokens and Copilot credits today, the Codex limit, a 9-day streak and this week against last week](docs/images/09-dashboard-home.png)

▶ [Watch the 2-minute demo](https://www.youtube.com/watch?v=b8NZevLmKl4) (recorded in VS Code with demo data).

## Get started

| | |
|---|---|
| [Install](docs/install.md) | VS Code, Cursor, Windsurf, VSCodium, or the command line |
| [First five minutes](docs/onboarding.md) | open the dashboard, find your chats, open one, export it |
| [Tutorials](docs/tutorials/README.md) | your AI coding dashboard, find a lost chat, share a chat safely, back up every chat, see your AI usage |
| [FAQ](docs/faq.md) | where the files are, privacy, limits |

---

## Your AI coding dashboard

Click the Axyome Lite icon in the activity bar (the bar of icons at the far left of VS Code), click the Axyome Lite item
in the status bar, or run **Axyome Lite: Open dashboard**. The dashboard opens in its own sidebar; for more room, drag
it to the bottom panel or the secondary side bar. One page, seven tabs, for today or the last 7, 30 or 90 days or all
time, for one assistant or all three, for one project or all:

| Tab | What you see |
|---|---|
| **Home** | prompts and tokens today against yesterday, Copilot credits today, your Codex limit, your streak, this week against last week |
| **Chats** | every chat beside a reader, filtered by title or project, assistant and date |
| **Activity** | prompts per day per assistant, when you prompt (weekday by hour), and your year of active days |
| **AI** | prompts, requests, tool calls and tokens per assistant and per model, with the cache split where the assistant records it; Copilot credits; the tools each assistant called; the chats that used the most; the files your AI edited most |
| **Projects** | each project's chats, prompts, tokens and Copilot credits, with its prompts per day over the last 30 days; a click shows its chats |
| **Limits** | Copilot credits this month; how much of your Codex limit windows was used at the last Codex turn, and when they reset; which Claude Code chats are due to be deleted, with a one-click export first |
| **Where** | the folders where each assistant keeps its chats on this computer |

Every chart can be shown as a table.

**Activity: when you code with AI**

![The Activity tab: prompts per day per assistant, a weekday-by-hour heatmap and the year's active days](docs/images/10-dashboard-activity.png)

**AI: tokens per assistant and per model, Copilot credits**

![The AI tab: prompts, requests, tool calls, active days, tokens and Copilot credits for the period, tokens per assistant with the cache split](docs/images/05-dashboard.png)

**Today in the status bar**

![The status bar item and its tooltip: today's prompts and tokens per assistant, Copilot credits and the Codex limit](docs/images/11-status-bar.png)

The status bar shows today's prompts and tokens; hover for each assistant. Set `axyomeLite.statusBar` to `codex` to show
your Codex limit there instead, or to `off`. With `codex`, the item turns yellow at 70 % of a limit and red at 90 %; change
the two levels with `axyomeLite.codexLimitWarning` and `axyomeLite.codexLimitError`.

**Share your month, with counts only**

![The share card: My AI coding month, with prompts, active days, streak and tokens per assistant](docs/images/12-share-card.png)

**Share my month** makes a picture of the period: prompts, active days, streak and tokens per assistant. It never shows
a file path, a chat title, a project, a model or a name. Save it as a PNG or an SVG, or copy three lines of text.
**Export report** saves the period's tables as a Markdown file, with no chat text and no file path; project names only
if you tick **Include project names**.

## Where is my Copilot chat history?

Your AI assistants already keep every chat on your computer. They are just hard to find:

| Assistant | Windows | macOS | Linux |
|---|---|---|---|
| **GitHub Copilot** (VS Code) | `%APPDATA%\Code\User\workspaceStorage\<id>\chatSessions` | `~/Library/Application Support/Code/User/workspaceStorage/<id>/chatSessions` | `~/.config/Code/User/workspaceStorage/<id>/chatSessions` |
| Copilot chats with no folder open | `…\Code\User\globalStorage\emptyWindowChatSessions` | same, under `Code/User/globalStorage` | same, under `Code/User/globalStorage` |
| Copilot chats run by VS Code's agent host | `%USERPROFILE%\.copilot\session-state\<id>\events.jsonl` (or `$COPILOT_HOME`) | `~/.copilot/session-state/<id>/events.jsonl` | `~/.copilot/session-state/<id>/events.jsonl` |
| **Claude Code** | `%USERPROFILE%\.claude\projects\<project>\<session>.jsonl` | `~/.claude/projects/<project>/<session>.jsonl` | `~/.claude/projects/<project>/<session>.jsonl` |
| **Codex** | `%USERPROFILE%\.codex\sessions\YYYY\MM\DD\rollout-*.jsonl` (or `$CODEX_HOME`) | `~/.codex/sessions/…` | `~/.codex/sessions/…` |

Axyome Lite finds them for you, on Windows, macOS and Linux.

## Find, read and export every chat

- **Browse.** The dashboard's **Chats** tab lists every chat, newest first, grouped by day. Filter by title, project, assistant and date. The chat button at the top of the dashboard opens the tab from anywhere.
- **Read.** The **Chats** tab lists every chat beside a reader. Each message shows formatted: lists, tables, quotes and code blocks with a Copy button. Images in chats are never loaded.
- **Open as Markdown.** Any conversation also opens as a read-only Markdown page, in VS Code's preview or as source.
- **Export.** Save a conversation as a `.md` file, or copy it as Markdown. Secrets (API keys, tokens, JWTs, IDs, `password=` values) are replaced with `[REDACTED]` by default.

Exports are complete: long replies are never cut.

![The Chats tab of the dashboard: every chat, newest first, grouped by day, with a filter box, the assistants and a date range](docs/images/01-chats-view.png)

**Open any chat as Markdown**

![A Claude Code chat opened as Markdown, source and preview side by side](docs/images/03-claude-chat-markdown.png)

**Export it with secrets replaced**

![An exported chat: the API key and the password in the chat are replaced with REDACTED](docs/images/08-export-redacted.png)

## Command line

The same features, in a terminal:

```text
npx axyome-lite where                       where each assistant keeps its chats
npx axyome-lite list --assistant claude     your Claude Code sessions, newest first
npx axyome-lite export claude:<id> -o chat.md
npx axyome-lite usage --days 7              prompts, tokens per model, Copilot credits, Codex limits
npx axyome-lite usage --days 30 --heatmap   the same, with prompts by weekday and hour
npx axyome-lite report --days 30 -o ai.md   the period's tables as Markdown
npx axyome-lite card --days 30              a picture of the period, counts only
npx axyome-lite stats                       chats per day, largest chats, storage
npx axyome-lite wrapped                     your AI coding year as a picture
```

`npx axyome-lite --help` lists every option.

The npm packages `axyome-lite` and `axyome-statusline` are published from this GitHub repository with provenance: npm
shows the source and the build that made each version.

## Claude Code status line

Your AI coding day at the bottom of every Claude Code terminal session:

```text
💬 42 · 1.2 M tok today · ctx 34% · Codex 37% (5-hour)
```

![The status line in a terminal: today's prompts and tokens, the context the session uses and the Codex limit](docs/images/13-status-line.png)

Today's prompts and tokens across Copilot, Claude Code and Codex, the context this session uses, and the Codex limit
window closest to its limit when one is live. Each update prints the line at once from a small cache; a **~** at the
end means the figures are more than 30 seconds old and today's chats are being read again in the background.

Install the small `axyome-statusline` command and add it to `~/.claude/settings.json`:

```sh
npm install -g axyome-statusline
```

```json
{
  "statusLine": {
    "type": "command",
    "command": "axyome-statusline"
  }
}
```

The line shows when you run `claude` in a terminal, including VS Code's integrated terminal; the Claude Code chat
panel in VS Code does not show status lines. On Windows, if `axyome-statusline` is not found or feels slow, call
Node with the script's full path instead (see the package's README).

`axyome-lite statusline` prints the same line. It reads only the chats changed today, shows counts only, and never
changes your settings file. More: [axyome-statusline](axyome-statusline/README.md).

## Your AI coding year

**Axyome Lite: My AI Coding Year** (or `npx axyome-lite wrapped`) makes one picture of your year: your chats per
assistant, the days you chatted, your longest streak, your busiest month and day, and the tokens Claude Code and Codex
reported. It shows counts only, never a path, a chat title, a project or a name, and it is made on your computer.
Save it as a PNG or an SVG. How: [Make your AI coding year card](docs/tutorials/ai-coding-wrapped.md).

## Ask Copilot

In Copilot's agent mode (VS Code 1.95 or later), Copilot can ask Axyome Lite for your figures. Try:

- "How many tokens did I use today?" (or add `#liteUsage` to your question)
- "How many AI credits have I used this month?" (`#liteCredits`)
- "Which chat was about the login bug?" (`#liteChats`): it looks at chat titles and projects, and gives a link that opens each chat in Axyome Lite.

The three tools only read. They give Copilot counts, or the titles and projects of the matching chats, never chat text.

## Want more? Axyome XM

Axyome Lite shows your usage and finds and exports chats. **[Axyome XM](https://marketplace.visualstudio.com/items?itemName=axyome-ai.axyome-ai-xm)** remembers your whole coding history: it records your Copilot, Claude Code and Codex sessions, searches every chat, replays any coding day, shows your AI usage per model and per hour, and gives Copilot and Claude Code a memory of what you actually did. When Axyome XM is installed, **Search all chats** in Axyome Lite opens it.

## Privacy

- Axyome Lite only **reads** the chat files listed above. It never changes or deletes them.
- For a Copilot chat run by VS Code's agent host, it also reads the `workspace.yaml` beside the chat, for the project folder and the app that wrote the chat. Chats that another Copilot app wrote in that folder are not read.
- It makes **no network calls**, has **no telemetry** and needs **no account**.
- When Copilot calls one of Lite's tools, Lite gives it the counts, or the titles and projects of the matching chats, and Copilot sends them to its model like any tool result. Lite itself still makes no network call.
- It keeps no database and no log. The files it writes are the exports, pictures and reports you choose and, in the extension's own storage, one usage cache: counts per hour, model and tool for each chat file, and the paths of the files your assistants edited (for **AI › Files**), never chat text. Turn it off with `axyomeLite.usage.cache`; **Rebuild** on the dashboard deletes it and reads every chat again. VS Code also remembers whether the one-time welcome card was already shown.
- The status bar item reads the chat files on your computer every 5 minutes (every 15 with the cache off). Set `axyomeLite.statusBar` to `off` to stop it.
- The Claude Code status line (`axyome-statusline` or `axyome-lite statusline`) reads only the chats changed today, in a short background process, and keeps one cache file with their counts, never chat text, and a lock file while it reads, in your system's cache folder (`%LOCALAPPDATA%\axyome-lite`, `~/Library/Caches/axyome-lite` or `~/.cache/axyome-lite`).

## Settings

| Setting | Default | What it does |
|---|---|---|
| `axyomeLite.statusBar` | `today` | What the status bar item shows: `today` (prompts and tokens), `codex` (your Codex limit), or `off` |
| `axyomeLite.codexLimitWarning` | `70` | With `codex`: the percentage of a Codex limit at which the item turns to the warning colour |
| `axyomeLite.codexLimitError` | `90` | With `codex`: the percentage at which it turns to the error colour |
| `axyomeLite.dashboard.days` | `30` | Period the dashboard opens on: `0` today, `7`, `30` or `90` days, `-1` all time |
| `axyomeLite.usage.cache` | `true` | Keep the usage cache (counts and edited-file paths, no chat text) so the dashboard opens without reading every chat again |
| `axyomeLite.export.redactSecrets` | `true` | Replace secrets with `[REDACTED]` in previews, exports and copies |
| `axyomeLite.export.footer` | `true` | Add one line, "Exported with Axyome Lite", at the end of an export |
| `axyomeLite.extraVsCodeUserDirs` | `[]` | More VS Code user folders to search (portable installs) |
| `axyomeLite.codexHome` | `""` | Codex home folder; empty means `$CODEX_HOME`, else `~/.codex` |

## Limits

- Copilot chats above 64 MB are listed but not opened, and the dashboard does not count them (it says how many). Axyome XM opens chats of any size.
- Copilot credits appear only for chats where Copilot recorded them; older Copilot chats did not. For Copilot chats run by VS Code's agent host, the credits are the cost Copilot records for each request. Codex does not record whether a tool call failed.
- **AI › Files** counts the file edits each assistant recorded in its chats (Claude Code's edit tools, Codex patches, Copilot's edits). A file changed by a terminal command is not counted.
- Cursor's own chat panel keeps its chats in a different format and is not read.
- Claude Code subagent transcripts are not listed separately.

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/axyome-ai/axyome-lite/issues).

— Axyome.ai Team
