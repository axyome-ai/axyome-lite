# Make your AI coding year card

**Level:** Beginner · **Time:** 5 minutes · **You need:** Axyome Lite installed, or Node.js 18 or later for the
command line

How many chats did you have with Copilot, Claude Code and Codex this year? On how many days? What was your longest
streak? Axyome Lite makes one picture of your year that you can keep or share.

## 1. In VS Code

Run **Axyome Lite: My AI Coding Year** from the Command Palette (`Ctrl+Shift+P` or `Cmd+Shift+P`), or click
**My AI coding year** at the bottom of the dashboard's Home tab.

The card opens in a tab. Under it:

| Button | What it does |
|---|---|
| **Save PNG** | saves the card as a picture, where you choose |
| **Save SVG** | saves the same card as an SVG file |
| **Copy summary text** | copies three short lines with the same figures, for a post |

## 2. From a terminal

```text
npx axyome-lite wrapped
```

This writes two files in the current folder: `axyome-wrapped-<year>.svg` and `axyome-wrapped-<year>.html`. Open the
HTML file in your browser and click **Save PNG** to get the picture.

| Option | What it does |
|---|---|
| `--year 2025` | the card of another year |
| `-o <folder>` | write the two files in that folder |
| `--json` | print the figures instead of writing files |
| `--force` | replace the two files if they already exist |

## 3. What the card shows

- your chats per assistant: Copilot, Claude Code and Codex;
- the days you chatted, and your longest run of days in a row;
- your busiest month and your busiest day of the week;
- the tokens Claude Code and Codex reported in their own files this year. The card counts no Copilot tokens: older
  Copilot chats did not record them. The dashboard's AI tab shows the Copilot tokens and credits that were recorded.

A chat counts on the day it was last changed.

## 4. What the card never shows

No file path, no chat title, no project or folder name, no user name and no model name. Only counts. The card is made
on your computer, and nothing is sent anywhere: you decide whether to share the picture.

## 5. Why the Claude Code figure can look small

Claude Code deletes chats older than 30 days by default (its `cleanupPeriodDays` setting), so its older chats are no
longer on your computer to count. Axyome Lite tells you when this is likely. To keep Claude Code chats longer, raise
`cleanupPeriodDays` in `~/.claude/settings.json`.

— Axyome.ai Team
