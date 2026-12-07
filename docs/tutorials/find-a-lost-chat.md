# Find a lost chat

**Level:** Beginner · **Time:** 5 minutes · **You need:** Axyome Lite installed ([Install](../install.md))

Last week Copilot gave you a good answer, and now you cannot remember in which project, or when. Axyome Lite lists
every chat of every project in one place.

## 1. Open the Chats view

Click the **Axyome Lite** icon in the activity bar, the bar of icons at the far left of VS Code, and expand **Chats**
under the dashboard.

## 2. Go to the assistant and the project

Expand **Copilot**, then the project folder you were working in. Chats are sorted newest first, and each line starts
with the date of its last change.

![Chats grouped by assistant and project, newest first](../images/01-chats-view.png)

Not sure which project? Every project of that assistant is listed, even the ones that are not open now. Copilot
chats started with no folder open are under **(no folder)**.

Tip: the dashboard's **Chats** tab (or the button at the top of the Chats view, **Open the Chats tab**) shows every chat
in one list.
Type part of the title or the project name in its filter box, and pick the assistant and a date range.

## 3. Open it

Click the chat. It opens in the dashboard's Chats tab, formatted, with every message in order. Long chats load 50 turns
at a time. To search the text of a long chat, click **Open as preview** above it and press `Ctrl+F` (`Cmd+F` on macOS)
there. Prefer VS Code's Markdown preview? Set
`axyomeLite.openChatIn` to `preview`. To see the text itself, right-click the chat and choose **Open chat as Markdown
source**.

![The chat opened in the Markdown preview](../images/04-copilot-chat-preview.png)

## 4. Keep what you need

Use **Copy** or **Export…** above the chat in the dashboard, or right-click the chat in the Chats view and choose **Copy
chat as Markdown** or **Export chat to Markdown…**. Each code block in the dashboard also has its own **Copy** button.

## It is not in the list

- Click **Refresh** at the top of the Chats view.
- Click **?** (**Where are my chats?**) to see which folders were checked. A portable VS Code keeps its chats in its
  own folder: add it in the setting `axyomeLite.extraVsCodeUserDirs`.
- Axyome Lite lists chats by title and date; it does not search inside them. To search the text of every chat, use
  **Search all chats**, which opens Axyome XM.

Next: [Share a chat safely](share-a-chat-safely.md).

— Axyome.ai Team
