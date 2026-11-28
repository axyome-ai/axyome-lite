# See your AI usage

**Level:** Beginner · **Time:** 5 minutes · **You need:** Axyome Lite installed

How much do you use each assistant? Which chats are huge? How many tokens did Claude Code use this week? One page
answers.

## 1. Open My chats

Click the chart button at the top of the Chats view, or run **Axyome Lite: My chats** from the Command Palette
(`Ctrl+Shift+P` or `Cmd+Shift+P`). The Chats panel opens on its **Stats** tab.

![The My chats page](../images/05-dashboard.png)

## 2. Read the charts

| Chart | What it shows |
|---|---|
| **Chats changed per day** | how many chats changed each day, coloured by assistant (by each chat's last change) |
| **Chats by assistant** | how many chats each assistant keeps on this computer |
| **Storage by assistant** | the disk space each assistant's chats use |
| **Tokens, last 7 days** | the tokens Claude Code and Codex used in the last 7 days, split into input, output, cache read and cache write |
| **Largest chats** | your five largest chats; click a bar to open that chat |

Hover a bar to see its exact figure, or click **Show as table** under a chart to read the numbers. The counts show at
once. The token chart can take a few seconds on a large history: it says "counting…" until then.

Copilot does not record tokens in its chat files, so there is no token figure for it.

## 3. Change the period of the chart

Click **7 days**, **30 days** or **90 days** above the charts. `axyomeLite.dashboard.days` (default `30`) sets the
period the tab starts with.

## From the terminal

```text
axyome-lite stats
```

prints the chats per assistant, the storage and the tokens of the last 7 days, for example:

```text
Chats: Copilot 6 · Claude Code 10 · Codex 4
Storage: Copilot 0.0 MB · Claude Code 0.0 MB · Codex 0.0 MB
Tokens, last 7 days: Claude Code 436560 · Codex 18300 · Copilot not recorded
```

`axyome-lite stats --json` also gives the chats per day and the largest chats, for your own charts or scripts.
`--days 90` changes the period of the per-day counts.

Next: [Back up every chat from the terminal](back-up-all-chats-from-the-terminal.md).

— Axyome.ai Team
