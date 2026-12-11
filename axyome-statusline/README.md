# axyome-statusline

A status line for Claude Code with your AI coding day in one line:

```text
💬 42 · 1.2 M tok today · ctx 34% · Codex 37% (5-hour)
```

- **💬 42 · 1.2 M tok today**: the prompts you wrote today and the tokens used today, across Copilot, Claude Code and
  Codex together.
- **ctx 34%**: how much of the context window this Claude Code session uses, as Claude Code reports it.
- **Codex 37% (5-hour)**: the Codex limit window closest to its limit, when one is live. Not shown otherwise.
- **~** at the end: the figures are more than 30 seconds old, and the chats changed today are being read again in
  the background. The next update shows the new figures. Before the first reading has ended, the line shows `–`
  instead of a count.

It is the status line of [Axyome Lite](https://github.com/axyome-ai/axyome-lite), built from the same source.

## Set it up

1. Install it:

   ```sh
   npm install -g axyome-statusline
   ```

2. Add this to `~/.claude/settings.json` (or print it with `axyome-statusline --print-settings`):

   ```json
   {
     "statusLine": {
       "type": "command",
       "command": "axyome-statusline"
     }
   }
   ```

Claude Code shows the line at the bottom of the session and updates it after each message. Your settings file is
never changed for you.

The line appears when you run `claude` in a terminal, including VS Code's integrated terminal. The Claude Code chat
panel in VS Code does not show status lines.

### On Windows

Claude Code runs the command through Git Bash. Two things can get in the way:

- npm's global folder (`%APPDATA%\npm`) is not always on your PATH, and then `axyome-statusline` is not found.
- npm's launcher for the command adds about a quarter of a second on each update.

Both go away if you call Node with the full path of the script. Print npm's global folder with `npm root -g`, then
use it with forward slashes, for example:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"C:/Users/<you>/AppData/Roaming/npm/node_modules/axyome-statusline/dist/cli.js\""
  }
}
```

## Options

| Option | What it does |
|---|---|
| `--print-settings` | Print the lines to add to `~/.claude/settings.json` |
| `--no-color` | No colours. Colours are shown only when the output is a terminal; `NO_COLOR` also turns them off |

## Privacy

- It only **reads** the chat files Copilot, Claude Code and Codex keep on your computer, and only those changed
  today. It never changes or deletes them. Each update prints the line from its cache at once; the reading itself
  runs in a short background process, at most one at a time.
- It makes **no network calls**, has **no telemetry** and needs **no account**.
- It shows counts only: never a path, a chat title, a project or the text of a prompt.
- It keeps one cache file with counts per chat file changed today (no chat text), and a lock file while a reading
  runs, in your system's cache folder:
  `%LOCALAPPDATA%\axyome-lite` on Windows, `~/Library/Caches/axyome-lite` on macOS, `~/.cache/axyome-lite` on
  Linux. Delete it at any time; the next update reads today's chats again.

## Requirements

Node.js 18 or newer. Windows, macOS and Linux.

## Licence

MIT
