# See your AI usage

**Level:** Beginner · **Time:** 5 minutes · **You need:** Axyome Lite installed

How many prompts did you send this week? Which model used the most tokens? How many Copilot credits did a project
take? How much of your Codex limit is left? The dashboard answers, from the chat files already on your computer. For
a first tour, see [Your AI coding dashboard](your-ai-coding-dashboard.md).

## 1. Open the dashboard

Click the Axyome Lite item in the status bar, click the chart button at the top of the Chats view, or run
**Axyome Lite: Open dashboard** from the Command Palette (`Ctrl+Shift+P` or `Cmd+Shift+P`). Then open the **AI** tab.

![The AI tab](../images/05-dashboard.png)

The first time, Axyome Lite reads every chat once and shows "Reading N of M chats" while it works; the figures fill in
as it goes. It then keeps a small summary of each chat file (counts, and the paths of the files your assistants
edited; never chat text), so the next opens are quick. **Rebuild** deletes that summary and reads every chat again.

## 2. Pick a period, the assistants and a project

At the top right, choose **Today**, **Last 7 days**, **Last 30 days**, **Last 90 days** or **All time**; **All
assistants** or one of them; **All projects** or one of them. `axyomeLite.dashboard.days` (default `30`) sets the
period the dashboard opens on.

## 3. Read the figures

| Where | What it shows |
|---|---|
| **AI › Overview** | prompts, requests, tool calls, active days, tokens and Copilot credits, each compared with the previous period of the same length; input, output, cache read and cache write for each assistant |
| **Activity** | prompts per day coloured by assistant, with a line for tool calls; prompts by weekday and hour; your year of active days |
| **AI › Models** | requests, tokens, cache hit rate and Copilot credits per model |
| **AI › Tools** | the tools each assistant called most, and how often they failed where the assistant records it |
| **AI › Top chats** | the chats that used the most tokens (or credits, when only Copilot is selected); click one to open it |
| **AI › Files** | the files your assistants edited most; click a file of your open folder to open it |
| **Projects** | chats, prompts, tokens and credits per project, with its prompts per day; click a row to see that project's chats |
| **Limits** | Copilot credits this month; how much of each Codex limit window was used at your last Codex turn, and when it resets; how many Claude Code chats reach the age at which Claude Code deletes them (30 days unless you changed `cleanupPeriodDays`), with a button to export them to Markdown first |

At the bottom of **AI › Overview**: your chats per assistant, the disk space each assistant uses, and your largest
chats. These three count every chat on your computer, whatever the period.

Hover a bar to see its exact figure, or click **Show as table** under a chart to read the numbers.

Good to know:

- **Copilot credits** come from the chats where Copilot recorded them; older Copilot chats did not. The AI tab says how
  many chats had them, and the credits tile gives GitHub's price per credit.
- **Copilot** records tokens without a cache split, so they show as input and output only.
- **Codex** does not record whether a tool call failed, so its failure rate shows as "not recorded".
- **Codex limits** are a snapshot from your last Codex turn, not a live reading.

## From the terminal

```text
axyome-lite usage --days 30
```

prints the same figures as the dashboard, for example:

```text
Last 30 days · Copilot, Claude Code, Codex
Prompts 10 · Requests 14 · Tool calls 2 · Active days 1 · Tokens 6.9 K

Tokens by assistant (input / output / cache read / cache write):
  Copilot      0 / 0 / 0 / 0  total 0
  Claude Code  470 / 4.2 K / 2.0 K / 10  total 6.7 K
  Codex        130 / 50 / 20 / 0  total 200

Models:
  Claude Code  claude-test                        6 requests     6.7 K tokens  cache hit 81 %
  Codex        codex-test                         2 requests       200 tokens  cache hit 13 %
```

Use `--today`, `--days 7`, `--days 90` or `--all` for another period, `--assistant codex` for one assistant, and
`--json` for your own charts or scripts, `--heatmap` to add prompts by weekday and hour. The terminal command keeps no
summary: it reads every chat each time. `axyome-lite report --days 30 -o ai.md` saves the same tables as a Markdown
file.

`axyome-lite stats` prints your chats per assistant, the storage, the chats changed per day and your largest chats.

Next: [Back up every chat from the terminal](back-up-all-chats-from-the-terminal.md).

— Axyome.ai Team
