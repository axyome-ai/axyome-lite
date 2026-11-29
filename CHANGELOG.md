# Changelog

## 0.2.1

The Chats panel list shows each Claude Code chat's project folder name (for example `my-app`), as the Chats view does, instead of the folder name Claude Code uses for its own storage. Filtering by project name now finds Claude Code chats too.

## 0.2.0

**Chats panel.** Click a chat in the Chats view, or run **Axyome Lite: Open the Chats panel**: every chat in one list, beside a reader. Filter the list by title or project, by assistant and by date; chats are grouped Today, Yesterday, Last 7 days, Last 30 days and Older. The reader shows each message formatted: headings, lists, task lists, tables, quotes, and code blocks with a **Copy** button. A link opens only after VS Code asks you, and images in a chat are never loaded. Long chats load 50 turns at a time, and `Ctrl+F` finds text in the open chat. Export, Copy, Open as Markdown source and Open as preview are buttons above the chat.

**Stats tab.** **My chats** is now a tab of the Chats panel, with charts: chats per day by assistant (7, 30 or 90 days), chats and storage by assistant, the tokens Claude Code and Codex used in the last 7 days, and your largest chats (click one to open it). Every chart can be shown as a table.

**Where tab.** The "Where are my chats?" report, formatted, in the same panel.

**Open in the preview.** Set `axyomeLite.openChatIn` to `preview` to open a clicked chat in VS Code's Markdown preview instead of the panel. Right-click a chat and choose **Open chat as Markdown source** to see the text.

`axyome-lite stats --json` also gives `perDayByAssistant`: the chats per day, split by assistant.

**My AI coding year.** One picture of your year with Copilot, Claude Code and Codex. Run **Axyome Lite: My AI Coding Year**, or `axyome-lite wrapped` in a terminal. The card shows your chats per assistant, active days, longest streak, busiest month and day, and the tokens Claude Code and Codex reported. It never shows a path, a chat title, a project or a name. Save it as a PNG or an SVG.

**Codex titles.** Codex chats now show their first prompt as the title in the Chats view and in `axyome-lite list`. Before, a Codex chat had no title there unless Codex had named it.

## 0.1.0

First release: find, open and export Copilot, Claude Code and Codex chats; the "My chats" page; the `axyome-lite` command line.
