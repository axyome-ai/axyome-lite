# The first five minutes

Five short steps, from installing Axyome Lite to your first export and your dashboard. Not installed yet? See [Install](install.md).

The screenshots use invented demo chats.

## 1. Open the Chats view

Click the **Axyome Lite** icon in the activity bar, the bar of icons at the far left of VS Code. The sidebar shows the
dashboard, and under it the **Chats** section. Expand **Chats**: it lists every chat it found:

- first by assistant (Copilot, Claude Code, Codex), with the number of chats;
- then by project folder;
- then one line per chat, newest first, with the date of its last change and its title.

Copilot chats started with no folder open are grouped under **(no folder)**.

![The Chats view](images/01-chats-view.png)

The four buttons at the top of the view are **Refresh**, **My chats**, **Where are my chats?** and **Search all
chats**. Click **Refresh** after a new chat, to see it in the list.

## 2. See where your chats are kept

Click **?** (**Where are my chats?**). A page lists each folder Axyome Lite checked, with the number of chats and
their size on disk.

![Where are my chats?](images/02-where-are-my-chats.png)

If an assistant is missing, this page shows the folder that was checked. For a portable VS Code, add its user folder
in the setting `axyomeLite.extraVsCodeUserDirs`. For Codex in a custom location, set `axyomeLite.codexHome`.

## 3. Open a chat

Click any chat. It opens in the dashboard's **Chats** tab, beside the list of every chat: a short header (assistant,
project, start time, turns), then every message in order. Code blocks stay code blocks.

To open chats as read-only Markdown pages in VS Code's preview instead, set `axyomeLite.openChatIn` to `preview`, or
right-click a chat and choose **Open chat as Markdown source**.

![A Copilot chat opened in the Markdown preview](images/04-copilot-chat-preview.png)

## 4. Export or copy it

Right-click a chat:

- **Export chat to Markdown…** saves it as a `.md` file where you choose;
- **Copy chat as Markdown** puts it on the clipboard, ready to paste into an issue, a pull request or a note.

![Right-click a chat to open, export or copy it](images/07-export-menu.png)

Secrets in the chat (API keys, tokens, passwords) are replaced with `[REDACTED]` in exports, copies and previews.
See [Share a chat safely](tutorials/share-a-chat-safely.md).

## 5. Open your dashboard

The Axyome Lite item at the bottom right of VS Code shows today's prompts and tokens. Click it (or the Axyome Lite icon
in the activity bar) to open the dashboard on **Home**: today against yesterday, your Codex limit, your streak, and this
week against last week. The other tabs show when you code with AI, your tokens per assistant and per model, Copilot
credits, the files your AI edited, your projects and your limits, for today or the last 7, 30 or 90 days. See
[Your AI coding dashboard](tutorials/your-ai-coding-dashboard.md).

![The Home tab of the dashboard](images/09-dashboard-home.png)

## Next

- [Tutorials](tutorials/README.md): your AI coding dashboard, find a lost chat, share a chat safely, back up every
  chat, see your AI usage.
- [FAQ](faq.md): where the files are, privacy, limits.

— Axyome.ai Team
