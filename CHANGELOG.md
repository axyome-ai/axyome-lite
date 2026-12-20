# Changelog

## 0.5.7

**More kinds of secrets are hidden.** Previews, exports and copies now also hide private keys, bearer and basic authorization values, Stripe, Google, npm, GitLab, Hugging Face and SendGrid keys, temporary AWS keys, a password inside a URL or after an option such as `--password`, and quoted values whose name says they are a secret, such as `"clientSecret": "..."`. A key stuck to another word is found too.

**Chat titles as well.** A title often repeats your first prompt. Secrets in titles are now hidden in the Chats tab, in exported file names, in `axyome-lite list`, `stats` and `usage`, and in what `#liteChats` gives to Copilot. `axyome-lite list --no-redact` prints the titles as they are. The setting `axyomeLite.export.redactSecrets` covers titles in VS Code too, except for `#liteChats`, where they are always hidden.

Your chat files are never changed.

## 0.5.6

**Copilot chats from VS Code's agent host.** When VS Code runs Copilot through its agent host, it keeps each chat in `~/.copilot/session-state` instead of its usual folder. Axyome Lite now finds those chats too: they appear in the Chats tab, open, export and search like any other chat, and their prompts, tokens per model and AI credits (as recorded by Copilot) count on the dashboard, in the status bar and in `#liteUsage` and `#liteCredits`. The Where tab shows the folder. Chats that another Copilot app wrote in that folder are not read; the Where tab says how many.

## 0.5.5

**Copilot chats read more strictly.** When a line of a Copilot chat file points at a place that is not part of the chat, Axyome Lite now skips that line and reads the rest of the chat as before. Nothing else changed.

## 0.5.4

**Ask Copilot.** In Copilot's agent mode (VS Code 1.95 or later), Copilot can now ask Axyome Lite for your figures: tokens used today (`#liteUsage`), AI credits used this month (`#liteCredits`), and which chat was about a topic (`#liteChats`, by chat title and project, with a link that opens the chat in Axyome Lite). The three tools only read, and they give Copilot counts, titles and project names, never chat text. See **Ask Copilot** and **Privacy** in the README.

**Copilot chats read correctly.** When VS Code rewrote part of a Copilot answer while it was being written, Axyome Lite could show the replaced parts as well, so some chats showed repeated thinking or tool calls. Copilot chats are now read the way VS Code itself rebuilds them.

## 0.5.3

**The Codex limit in colour.** With `axyomeLite.statusBar` set to `codex`, the status bar item turns yellow at 70 % of a Codex limit and red at 90 %, so you see a limit coming before you hit it. Change the two levels with `axyomeLite.codexLimitWarning` and `axyomeLite.codexLimitError` (1 to 100). The default `today` item does not change colour.

## 0.5.2

**Name.** The extension is now listed as "Claude Code History & Codex Usage — Axyome Lite". It still reads Copilot, Claude Code and Codex. Nothing else changed.

## 0.5.1

**Name.** "Chat History" is back in the name the extension is listed under: "Claude Code Usage · Copilot Usage · Codex Usage & Chat History — Axyome Lite". Nothing else changed.

## 0.5.0

**Your AI coding day in Claude Code's status line.** The new command `axyome-lite statusline`, and the small package `axyome-statusline` that does only that, print one line for the bottom of every Claude Code session: today's prompts and tokens across Copilot, Claude Code and Codex, the context this session uses, and the live Codex limit, for example `💬 42 · 1.2 M tok today · ctx 34% · Codex 37% (5-hour)`. It reads only the chats changed today, keeps a small cache of their counts in your system's cache folder, and never changes your Claude Code settings: `--print-settings` prints the lines to add. How: [Claude Code status line](https://github.com/axyome-ai/axyome-lite#claude-code-status-line).

**Name.** The extension is now listed as "Claude Code Usage · Copilot Usage · Codex Usage — Axyome Lite".

## 0.4.6

**A 2-minute demo.** The README links to a short video of Axyome Lite in VS Code, recorded with demo data: [Watch the 2-minute demo](https://www.youtube.com/watch?v=b8NZevLmKl4). Nothing else changed.

## 0.4.5

**The sidebar, like Axyome XM.** The top of the Axyome Lite sidebar now reads "Axyome Lite v0.4.5: Dashboard", and the sidebar holds the dashboard only: the separate **Chats** section is gone. A chat button at the top of the dashboard opens its **Chats** tab from any other tab. The dashboard's own header no longer repeats the name; the version also stays at its bottom.

**One way to open a chat.** A chat always opens in the dashboard's **Chats** tab, where **Open as preview** and **Open as Markdown source** sit above it. The setting `axyomeLite.openChatIn` is removed; a value you set is ignored.

## 0.4.4

**One list of chats.** The **Chats** view under the dashboard repeated the dashboard's **Chats** tab, so it is now hidden by default. The tab lists every chat, filters by title, project, assistant and date, and opens each chat with **Export…**, **Copy** and **Open as Markdown source** above it. **Show my chats** opens that tab. To browse by assistant and project, show the **Chats** view again from the **…** menu of the Axyome Lite sidebar. If you already show it, it stays.

## 0.4.3

**The version in the header.** The dashboard's header now reads "Axyome Lite 0.4.3", so you can see at once which version you have. In a narrow sidebar the version stays at the bottom of the dashboard.

## 0.4.2

**Live figures.** The status bar and the dashboard now count the chats and turns you write while VS Code is open. Before, they kept the figures of the moment VS Code started until you clicked Refresh, so the status bar could show 0 prompts all day. Each reading now looks for new chats first, in the background.

**Version and links.** The bottom of the dashboard shows its version, with links to what's new, the GitHub repository and the form to report a problem.

**A narrow sidebar fits.** In a narrow sidebar, the "When you prompt" heatmap turns on its side so all 24 hours fit, and the calendar shows the last 26 weeks, with **Show the whole year**.

**The first reading.** While Axyome Lite reads your chats for the first time, Home shows "Counting…" instead of partial zeros, and **Share** and **Export report** wait until it ends.

**Welcome.** The first time the dashboard opens, a card says how many chats Axyome Lite found for each assistant, with three places to start.

**Copy image.** The share card can be copied to the clipboard as a picture, as well as saved.

**Axyome XM.** The Files, Limits and AI tabs each have one line on what Axyome XM adds there, and the Where tab compares the two. Axyome Lite no longer shows a notification about Axyome XM after your first export.

## 0.4.1

**Its own sidebar.** Axyome Lite now has an icon in the activity bar, the bar of icons at the far left of VS Code. A click opens the dashboard there, docked beside your files instead of in an editor tab, with the Chats view under it. The status bar item, **Open dashboard** and a click on a chat open the same sidebar. In a narrow sidebar the header, the tabs and the figures wrap to fit; for more room, drag the dashboard to the bottom panel or the secondary side bar. A sidebar has no find box: to search the text of a chat, click **Open as preview** above it and press `Ctrl+F` there.

**Progress bars.** Every long step now shows how far it has got:

- The dashboard's first reading of your chats shows a bar: "Reading 312 of 1,231 chats", how many came from the cache, and the time left. This also works when the status bar started that reading first; before, the dashboard showed only "Loading…" until the end.
- The status bar item shows the count while a long first reading runs.
- The chat list shows a bar while it reads the titles, and opening a chat of 25 MB or more shows one too.
- Listing your chats shows VS Code's progress line on the view, and a bar in the dashboard when it takes more than half a second.
- Exporting 5 chats or more, and **My AI Coding Year**, show a notification with the count and a **Cancel** button.
- `axyome-lite usage`, `report` and `card` draw a progress line on the terminal's error output, which they then clear. Your figures on standard output stay clean, so piping them is unchanged; with the error output redirected, no line is drawn.

## 0.4.0

**A dashboard.** The Chats panel is now **Axyome Lite**, a dashboard with a header (period, assistant and project, refresh), one status line, and seven tabs:

- **Home**: today's prompts, tokens, Copilot credits and Codex limit; your streak of days with at least one prompt and the last 14 days; this week against last week; a warning before Claude Code deletes old chats.
- **Chats**: the chat list and the reader, as before.
- **Activity**: prompts per day, a weekday × hour heatmap of when you prompt, and this year's calendar of active days.
- **AI**: Overview (your figures against the previous period and tokens per assistant; then your chats per assistant, their disk space and your largest chats, counted over every chat whatever the period), Models, Tools, Top chats, and **Files**: the files your assistants edited most, with the number of edits and chats. A file inside the open folder opens with a click.
- **Projects**: prompts, tokens and credits per project, with the last 30 days; a click shows that project's chats.
- **Limits**: Copilot credits per day this month, your Codex limit windows, and Claude Code's chat retention.
- **Where**: where each assistant keeps its chats on this computer.

For today, the last 7, 30 or 90 days or all time, and for one or all three assistants, the dashboard counts prompts, requests, tool calls, active days, tokens (input, output, cache read, cache write, cache hit rate) and Copilot credits, from the chats where Copilot recorded them. Every chart can be shown as a table. A page left on the old Stats tab opens on AI.

**Status bar.** An item shows today's prompts and tokens (`💬 42 · 1.2 M tok`), or your Codex limit with `axyomeLite.statusBar` set to `codex`. Its tooltip gives the figures per assistant; a click opens the dashboard. `off` removes it, and then nothing is read in the background. Axyome Lite now starts with VS Code for this item.

**Share and export.** **Share my month** (or day, week, quarter) makes a picture of the period with counts only: prompts, active days, streak, tokens per assistant and credits. It never holds a file path, chat title, project, user name or model name; you save it as PNG or SVG where you choose, and nothing is uploaded. **Export report** saves the period's tables as Markdown, with project names only when you tick the box.

**Usage cache.** The first open reads every chat once, showing its progress; Axyome Lite then keeps a summary of counts per chat file in its own storage, so later opens are quick. The summary holds counts and the paths of the files your assistants edited, never chat text or file content. **Rebuild** reads everything again; `axyomeLite.usage.cache` turns the cache off. The reading runs in a background thread, and large Copilot chats are read one request at a time.

**Command line.** `axyome-lite usage` prints the same figures (`--today`, `--days 7|30|90`, `--all`, `--assistant`, `--json`, and `--heatmap` for the weekday × hour grid). `axyome-lite report` writes the period's tables as Markdown (`--projects`, `-o file.md`). `axyome-lite card` writes the share picture as SVG with a page that saves a PNG. `axyome-lite stats` also prints the chats per day and your largest chats.

**Settings.** New: `axyomeLite.statusBar` (`today`, `codex` or `off`). `axyomeLite.dashboard.days` also accepts `0` (today) and `-1` (all time).

**Name.** The extension is now listed as "Axyome Lite — Claude Code Usage, Copilot Usage & Codex Usage Dashboard + Chat History".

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
