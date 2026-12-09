# Find a lost chat

**Level:** Beginner · **Time:** 5 minutes · **You need:** Axyome Lite installed ([Install](../install.md))

Last week Copilot gave you a good answer, and now you cannot remember in which project, or when. Axyome Lite lists
every chat of every project in one place.

## 1. Open the Chats tab

Click the **Axyome Lite** icon in the activity bar, the bar of icons at the far left of VS Code, then the dashboard's
**Chats** tab.

## 2. Narrow it down

The tab lists every chat of every project, newest first, grouped by day, even projects that are not open now. Pick
**Copilot** and a date range (**Last 7 days**), and type part of the title or the project name in the filter box.

![The Chats tab: every chat, newest first, grouped by day](../images/01-chats-view.png)

Prefer to browse by assistant and project? Show the **Chats** view from the **…** menu of the Axyome Lite sidebar.
Copilot chats started with no folder open are under **(no folder)** there.

## 3. Open it

Click the chat. It opens in the dashboard's Chats tab, formatted, with every message in order. Long chats load 50 turns
at a time. To search the text of a long chat, click **Open as preview** above it and press `Ctrl+F` (`Cmd+F` on macOS)
there. Prefer VS Code's Markdown preview? Set
`axyomeLite.openChatIn` to `preview`. To see the text itself, click **Open as Markdown source** above the chat.

![The chat opened in the Markdown preview](../images/04-copilot-chat-preview.png)

## 4. Keep what you need

Use **Copy** or **Export…** above the chat in the dashboard. Each code block also has its own **Copy** button.

## It is not in the list

- Click **Refresh** (↻) at the top of the dashboard.
- Click **?** (**Where are my chats?**) to see which folders were checked. A portable VS Code keeps its chats in its
  own folder: add it in the setting `axyomeLite.extraVsCodeUserDirs`.
- Axyome Lite lists chats by title and date; it does not search inside them. To search the text of every chat, use
  **Search all chats**, which opens Axyome XM.

Next: [Share a chat safely](share-a-chat-safely.md).

— Axyome.ai Team
