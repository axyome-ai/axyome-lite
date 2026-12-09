# Your AI coding dashboard

**Level:** Beginner · **Time:** 5 minutes · **You need:** Axyome Lite installed and at least one Copilot, Claude Code
or Codex chat

How much did you use your AI assistants today? When do you code with them? Which files did they edit most? What do
you want to show your team? One dashboard answers, from the chat files already on your computer. Nothing is sent
anywhere.

The screenshots use invented demo data.

## 1. Look at the status bar

At the bottom right of VS Code, the Axyome Lite item shows today's prompts and tokens, for example `💬 7 · 145.0 K tok`.
Hover it to see each assistant: prompts, tokens, Copilot credits and your Codex limit.

![The status bar item and its tooltip](../images/11-status-bar.png)

It reads your chat files every 5 minutes (every 15 with `axyomeLite.usage.cache` off), and when you come back to the
VS Code window. In the settings, `axyomeLite.statusBar` chooses what it shows: `today`, `codex` (your Codex limit) or
`off`.

## 2. Open the dashboard

Click the Axyome Lite icon in the activity bar, click the status bar item, or run **Axyome Lite: Open dashboard** from
the Command Palette (`Ctrl+Shift+P` or `Cmd+Shift+P`). The dashboard opens on **Home**, in its own sidebar. For more
room, drag it to the bottom panel or the secondary side bar.

![The Home tab](../images/09-dashboard-home.png)

The first time, Axyome Lite reads every chat once; the figures fill in as it goes. The next opens are quick.

At the top right, choose the period (today, the last 7, 30 or 90 days, or all time), one assistant or all, and one
project or all. Every tab follows that choice.

## 3. Read Home

- **Today**: prompts and tokens against yesterday, Copilot credits, and your Codex limit.
- **Streak**: how many days in a row you used an AI assistant, and your longest streak.
- **This week vs last week**: prompts, tokens, Copilot credits and active days.

## 4. See when you code with AI

Open **Activity**: prompts per day per assistant, a grid of weekdays by hour, and your year of active days.

![The Activity tab](../images/10-dashboard-activity.png)

## 5. Find what your AI did

Open **AI**. Its five parts:

| Part | What it shows |
|---|---|
| **Overview** | prompts, requests, tool calls, active days, tokens and Copilot credits, each against the previous period; tokens per assistant |
| **Models** | requests, tokens, cache hit rate and Copilot credits per model |
| **Tools** | the tools each assistant called most |
| **Top chats** | the chats that used the most; click one to open it |
| **Files** | the files your assistants edited most, with the number of edits and chats; click a file of your open folder to open it |

Then **Projects** shows each project with its prompts per day, and **Limits** shows your Copilot credits this month,
your Codex limits and the Claude Code chats due to be deleted.

## 6. Share your month

On **Home**, click **Share my month** (the button follows the period: day, week, month, quarter, or "stats" for all time). A card appears with
your prompts, active days, streak and tokens per assistant.

![The share card](../images/12-share-card.png)

The card holds counts only: never a file path, a chat title, a project, a model or a name. Click **Save image…** to
save it as a PNG or an SVG, **Copy image** to paste the picture straight into a post, or **Copy text** for three lines
to paste in a post.

## 7. Export a report

Click **Export report** to save the period's tables as a Markdown file: a summary with your streak, tokens per assistant
and per model, Copilot credits, tools and Codex limits. It holds no chat text and no file path. Tick **Include project names** first if you want the
projects table.

## From the terminal

```text
npx axyome-lite usage --days 30 --heatmap   the figures, with prompts by weekday and hour
npx axyome-lite report --days 30 -o ai.md   the report
npx axyome-lite card --days 30              the card, as an SVG and a page to save a PNG
```

Next: [See your AI usage](see-your-ai-usage.md), for every figure in detail.

— Axyome.ai Team
