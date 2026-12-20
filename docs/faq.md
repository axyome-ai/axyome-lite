# FAQ

## Where does each assistant keep its chats?

| Assistant | Windows | macOS | Linux |
|---|---|---|---|
| **GitHub Copilot** (VS Code) | `%APPDATA%\Code\User\workspaceStorage\<id>\chatSessions` | `~/Library/Application Support/Code/User/workspaceStorage/<id>/chatSessions` | `~/.config/Code/User/workspaceStorage/<id>/chatSessions` |
| Copilot chats with no folder open | `…\Code\User\globalStorage\emptyWindowChatSessions` | same, under `Code/User/globalStorage` | same, under `Code/User/globalStorage` |
| Copilot chats run by VS Code's agent host | `%USERPROFILE%\.copilot\session-state\<id>\events.jsonl` (or `$COPILOT_HOME`) | `~/.copilot/session-state/<id>/events.jsonl` | `~/.copilot/session-state/<id>/events.jsonl` |
| **Claude Code** | `%USERPROFILE%\.claude\projects\<project>\<session>.jsonl` | `~/.claude/projects/<project>/<session>.jsonl` | `~/.claude/projects/<project>/<session>.jsonl` |
| **Codex** | `%USERPROFILE%\.codex\sessions\YYYY\MM\DD\rollout-*.jsonl` (or `$CODEX_HOME`) | `~/.codex/sessions/…` | `~/.codex/sessions/…` |

VS Code Insiders uses `Code - Insiders` instead of `Code`. Run **Where are my chats?** to see the folders on your
own computer.

## Does Axyome Lite send anything anywhere?

No. It makes no network calls, has no telemetry and needs no account. It only reads the chat files above and never
changes or deletes them. It writes the exports, pictures and reports you choose and, in the extension's own storage,
a usage cache: counts, and the paths of the files your assistants edited (for **AI › Files**), never chat text. Turn
the cache off with `axyomeLite.usage.cache`.

## What does the status bar item do?

It shows today's prompts and tokens across Copilot, Claude Code and Codex; hover it for each assistant, click it to
open the dashboard. It reads the chat files on your computer every 5 minutes (every 15 with the cache off) and when
you come back to the window. Set `axyomeLite.statusBar` to `codex` to show your Codex limit instead, or to `off` to
remove it.

## What is in the share card and the report?

The **Share my month** card holds counts only: your prompts, active days, streak and tokens per assistant, with
Copilot credits. It never holds a file path, a chat title, a project, a model or a name. Before it is saved, Axyome Lite
checks the picture for your user name, your projects, your chat titles and your models, and refuses to save it if one
appears.

**Export report** writes the period's tables to a Markdown file: summary, tokens per assistant and per model,
Copilot credits, tools and Codex limits. It holds no chat text, no chat title and no file path. The models table names
your models; project names are added only if you tick **Include project names**.

Both are made on your computer and saved only where you choose. Nothing is uploaded.

## Where do the Copilot figures come from?

From Copilot's own chat files. Recent Copilot chats record the tokens, the model and the credits of each request;
older ones did not, and the AI tab says how many chats in the period had credits. Copilot records no cache split,
so its tokens show as input and output only. Claude Code and Codex figures are the ones they report in their own
files.

## What does `[REDACTED]` replace?

In chat titles, previews, exports and copies, Axyome Lite replaces:

- the keys and tokens of AWS, GitHub, GitLab, OpenAI, Anthropic, Google, Stripe, Slack, npm, Hugging Face and SendGrid;
- private keys, JSON web tokens, and bearer and basic authorization values;
- IDs in the UUID format;
- the value after `password`, `passwd`, `secret`, `token`, `api_key`, `apikey` or `authToken` followed by `=` or `:`;
- a password inside a URL, or after an option such as `--password`.

It matches patterns, so it cannot know every kind of secret. Read an export before you share it. To keep the original
text, turn off `axyomeLite.export.redactSecrets` (or use `--no-redact` on the command line). Titles
that `#liteChats` gives to Copilot are always cleaned.

## A chat says it is too large to open

Copilot chats larger than 64 MB are listed but not opened. [Axyome XM](https://marketplace.visualstudio.com/items?itemName=axyome-ai.axyome-ai-xm)
opens chats of any size.

## Does it read Cursor's chats?

Not the chat panel built into Cursor, which keeps its chats in a different format. In Cursor, Windsurf or VSCodium,
Axyome Lite finds your Claude Code and Codex chats, and the Copilot chats of VS Code on the same computer.

## A new chat does not appear

Click **Refresh** (↻) at the top of the dashboard.

## How do I see my AI usage in Claude Code's status line?

Install `axyome-statusline` (`npm install -g axyome-statusline`) and add it to `~/.claude/settings.json`; the steps
are in the [README](../README.md#claude-code-status-line). The line shows today's prompts and tokens across Copilot,
Claude Code and Codex, the context the session uses and your Codex limit. It shows when you run `claude` in a
terminal; the Claude Code chat panel in VS Code does not show status lines.

## Can I ask Copilot about my usage?

Yes, in Copilot's agent mode (VS Code 1.95 or later). Ask "How many tokens did I use today?" or add `#liteUsage` to
your question; `#liteCredits` answers about Copilot credits this month, and `#liteChats` finds a chat by its title or
project. These tools only read: they give Copilot counts, or the titles and projects of the matching chats, never
chat text.

## My Claude Code subagent runs are not listed

Claude Code subagent transcripts are not listed separately. Their tokens are counted in the token total.

## Can I search inside my chats?

Axyome Lite lists, opens and exports chats; it does not search their text. **Search all chats** opens
[Axyome XM](https://marketplace.visualstudio.com/items?itemName=axyome-ai.axyome-ai-xm) when it is installed, or its
Marketplace page when it is not.

## What is the difference with Axyome XM?

Axyome Lite shows your AI usage from your chat files and finds, opens and exports chats, and it is open source (MIT).
[Axyome XM](https://marketplace.visualstudio.com/items?itemName=axyome-ai.axyome-ai-xm) remembers your whole coding
history: it searches every chat, replays any coding day, shows your AI usage per model and per hour, and gives Copilot
and Claude Code a memory of what you actually did.

## Where do I report a problem?

Open an issue on [GitHub](https://github.com/axyome-ai/axyome-lite/issues). Never paste chat text that contains
secrets.

— Axyome.ai Team
