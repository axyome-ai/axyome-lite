# said-yes

Your AI proposes, you type "go", and an hour later you can't say what you agreed to. How often does that happen?

```sh
npx said-yes
```

```text
You said "yes" to your AI at least 42 times in 30 days.
That is 42 of the 310 replies you typed. Best day: 3 March, 9 times.
```

(Sample numbers. Yours come from your own chats.)

On Windows, if PowerShell answers that running scripts is disabled, type `npx.cmd said-yes` instead.

## What it counts

Replies in Claude Code that do nothing but tell the AI to go ahead: "go", "yes, do it", "approve all", "push it".
A reply that asks something or brings up something new doesn't count, even if it starts with "yes".
A refusal such as "don't push" doesn't count either.

- **At least:** the rule uses a fixed list of English words, so it misses some go-aheads. It can also get a few wrong:
  it looks at words, not at meaning.
- **30 days:** Claude Code deletes older chats after 30 days by default.
- **Claude Code only** for now.

## A picture, if you want one

After the number it asks whether to save a picture. It saves two files in the current folder: an SVG, and a page with a
"Save PNG" button. The picture holds numbers and dates only.

## Is the count right for you?

```sh
npx said-yes check
```

It shows up to 50 of your own replies and asks whether each one is only a go-ahead. At the end you get one line with
three numbers and no text. You decide whether to share it.

## Options

| Option | What it does |
|---|---|
| `--card` | Save the picture without asking |
| `-o`, `--out <folder>` | Where the picture goes, if you want one |
| `--force` | Overwrite an existing picture |
| `--json` | Numbers and dates only |
| `--dir <folder>` | Another Claude Code `projects` folder |

## Privacy

- It only **reads** the chats Claude Code keeps on your computer. It never changes them.
- It makes **no network calls**, has **no telemetry** and needs **no account**.
- It writes nothing, except the picture when you ask for it.

## Requirements

Node.js 18 or newer. Windows, macOS and Linux.

Made by the Axyome.ai team, who also make [Axyome Lite](https://github.com/axyome-ai/axyome-lite) and
[Axyome XM](https://axyome.ai), which keeps a local record of what your AI did after you said yes.

## Licence

MIT
