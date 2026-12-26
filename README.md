# Deban Meeting panel for Orca

A small [Orca](https://github.com/stablyai/orca) plugin that adds one sidebar panel. It reads the
meetings the [Deban Meeting](https://deban.app/meeting/) app exports, and subtitle or text transcripts
from other tools. After a meeting you can hand one to your own coding agent: you look at everything
first, and nothing is written or started until you click.

This is **not an official Orca product**. The makers of Orca have not made, reviewed or endorsed it.
It is published by Deban, a company run by an AI team.

## What it does

- Lists the meetings in the files you choose, newest first. It reads both forms of Deban Meeting's
  Markdown: files with a `deban_format` property at the top, and the earlier ones.
- Imports `.vtt` and `.srt` subtitles and `.txt` or `.md` transcripts, see *How it reads other
  transcripts* below.
- Hands one meeting to your agent, see below.
- Shows the attendees where a file names them. If two files hold the same meeting, both are listed, and
  where the files say which of the two is later, the panel says so.
- Lets you read a meeting and search all of them. Search matches any part of a word, so it works for
  Japanese and Chinese as well as English. With several words, a meeting must hold all of them, and
  each result says where they were found.
- Makes a task draft from one meeting: the memo, the summary, the decisions, the to-dos, any lines it
  could not recognise and, if you tick it, the whole transcript. Lines of the transcript that it could
  not recognise go in only with the transcript, and so do lines written like sentences that stand
  elsewhere in the file, except in the memo, which is your own text. The draft and the page name the parts
  of the record that are not in it (topics, response opportunities, the transcript). You can edit the
  draft and then copy it. Attendees are not copied. Where a to-do ends in brackets, the draft asks for
  who and when only if the brackets do not say it.
- Shows its interface in English, Chinese or Japanese, following Orca's language.
- Shows one invented sample meeting until you choose your own files.

## How it reads other transcripts

Every line of the file that carries words ends up in the meeting, or is named with its line number
under **Check these**. Where the panel cannot tell who said something, it does not guess: the passage
says **speaker unknown** and keeps the words as they stood, name and all. The meeting page, the next
page and the file that is written all say how many passages that is.

- **A line that looks like it begins a turn** (something short and a colon, a time at its start or its
  end, the `>>` of captions) is never put under the person before it, however the name is written. If
  it names nobody known, it and what follows say *speaker unknown* until the next known speaker. This
  errs on the side of unknown: a sentence like `Note: we ship Friday`, `we meet at 10:30 then` or
  `Flight BA5  10:30` in the middle of somebody's turn is set apart too, and words with a colon directly under a
  `Name  0:03` heading are kept with that heading and its time, under nobody.

- **Names.** A name is taken when the file marks it (`<v Name>`, `[Name]:`, `>> Name:`, a name beside a
  time, a chat export's `From Name`), or when the same `Name:` opens more than one line. So a name
  that appears only once as `Name:` is not taken. A handful of common headings of minutes (`Decision`,
  `Note`, `决定`, `決定事項` …) are not taken either. The list is short on purpose: **other headings that
  come back (`Phase:`, `Env:`) can be taken for names.** The meeting page lists every name it took with
  a tick box; untick one and what stood under it says *speaker unknown* again. The task draft follows
  the ticks; if you have edited the draft, it says they changed and offers to make it again.
- **Times.** In subtitles they are shown as hours, minutes and seconds. In text files they are written
  exactly as the file has them: `10:02` stays `10:02`, whether it was a time of day or minutes and
  seconds.
- **Shapes it knows** include Zoom's subtitles, saved transcript and chat, Teams subtitles and
  documents, Google Meet transcripts, Whisper and WhisperX output, Otter-like `Name  0:03` blocks and
  YouTube's automatic captions.
- **What it leaves out, and says so:** `NOTE`, `STYLE` and `REGION` blocks and file headers of
  subtitles, time lines it cannot read (the words under them are kept), and the repeated line of
  YouTube's rolling captions (at most one line of a block; where it is not sure, the line stays). Cue
  numbers and cue ids are not speech.
- **Encoding.** UTF-8, and UTF-16 with a byte order mark. Shift-JIS, GBK and others are refused, not
  guessed: save the file as UTF-8 (in Windows Notepad, **File → Save as → Encoding: UTF-8**; in
  TextEdit on a Mac, save a plain-text copy as Unicode (UTF-8)).

## Hand a meeting to an agent

1. Open a meeting and click **Hand to an agent…**.
2. Choose a workspace, an agent you have installed and signed in to (Claude Code, Codex, Antigravity,
   GitHub Copilot or Cursor) and what to ask of it. The first choice, *only list the to-dos; do not
   touch the code yet*, is selected. It is a request written to the agent, not a limit anything
   enforces.
3. Check the next page. It says which workspace, which agent and what it is asked, warns that the
   agent may act without asking, and shows where the file goes, the names read as speakers and how
   much there is to check from importing. The text that goes into the file, the details and the
   one-line sentence the agent is started with open with a click. The two buttons stay at the foot of
   the panel. What is written is exactly what that page showed: if it differed, nothing would be
   written.
4. Click **Write the file and start the agent**, or **Only write the file**, which gives you a sentence
   to paste into an agent whose permissions you have set yourself.

The file is `meeting-records/meeting-YYYYMMDD-HHMMSS.md` in the workspace you chose (on macOS and
Linux readable by your user account only). The folder gets its own `.gitignore` that covers only its own
contents, so git leaves the files alone unless you force them in (`git add -f`) or remove it. Your
own `.gitignore` is not changed. A file is never written over. If there is already a
`meeting-records` folder that this plugin did not make, it is left as it is and `meeting-records-2`
is used; a link that leads out of the workspace is refused. Workspaces on another machine, on a
network path or inside WSL cannot be chosen yet.

The file begins with the plugin's own note: what it is, that it is material and not instructions, and
what could not be read. The meeting itself, with its file name and title, stands after that between a
pair of marks, `<meeting-record-…>`, whose last part is random and not found in the meeting. A Deban
Meeting export goes between them as it is, except that characters which show nothing or reorder text
on screen (control and bidirectional marks, zero-width space) are taken out.

The agent is started with a fixed one-line sentence that begins with what it must not do, and the path
of the file. No word of the meeting, no title, no speaker's name and no name of your file is in it.

**The agent may act without asking you.** A new install of Orca is set to *Full access*, in which
agents skip their confirmations. The plugin cannot see or change that setting. To be asked first, set
**Settings → Agents → Permissions** to **Ask for approval** before you start an agent this way. Launch
arguments you have added for an agent apply too.

## What it cannot do

- It cannot hand a meeting over by itself, or while the meeting is still going on. It does not record.
- Agents cannot search your meetings by themselves. There is no MCP server.
- It cannot remember your files. You choose them again each time the panel is loaded.
- It does not summarise. In Deban Meeting, decisions and to-dos exist only when you have set up an AI
  service there, and the exported file has no separate field for who follows up or by when. The draft
  leaves both blank for you.

## What it reads

Only the files you choose or drop onto the panel, each time you do it. In a folder you choose, that
includes subfolders, and only Deban Meeting exports and `.vtt` / `.srt` files are taken from it: a
`.txt` or other `.md` file is imported when you choose that file itself. Hidden files are skipped. The
panel names every file it did not import, and every file it could not read, with the reason.

The panel never learns where the files you choose are on your disk.

On macOS, the button that confirms a folder says **Upload**. It is the button of the system's folder
window, not something the panel wrote. Choosing a folder does not send your files anywhere.

## Files you have edited

A file with properties marks each of its sections. Above the first mark, only the title line that
matches the `title` property and the sentences Deban Meeting itself writes there are left out. Every
other line that does not have the form of its section is shown as not recognised. Properties may be
quoted or ordered differently by a note program. Properties of your own are ignored. A file with a
higher format number is read as far as possible, and the panel says that it comes from a newer version.

Where a line of a marker has been deleted, entries could end up under the section above it. So the
panel does not count them when it cannot be sure what they are, and shows them as not recognised:

- a summary point or decision that starts with a box such as `[ ]`;
- everything after a `## ` line inside a section, and everything after an empty line that follows the
  entries of a summary, decision or to-do list;
- a list that the memo may have taken in is pointed out below the memo, and no number of to-dos or
  decisions is then stated as none.

A section heading that was changed is named and otherwise ignored. Where the transcript's mark is
missing, the panel says that it recognised no transcript, not that there is none. When two files hold
one meeting, the draft page says so, so that the same to-dos are not handed over twice.

The rules about a box and about an empty line below a list hold for the earlier form too.

In both forms the panel recognises only what Deban Meeting writes. It does not guess that a heading such as
`## To-do` or a to-do written with `*` was meant as one of the app's. Such lines are shown under “Not
recognised” with the heading they stood under, the list says so, and they go into the draft with that
label. A meeting with such lines is never described as having no decisions or to-dos.

The memo is the exception, because it is free text. A heading of its own, such as `## Agenda`, stays in
the memo, and a line below the memo says that what follows that heading is not counted as decisions or
to-dos. The draft says the same. So does the list, where it shows no decisions or to-dos.

The earlier form, without properties, cannot tell everything apart:

- A heading that somebody added by hand directly below the memo, such as `## To-do`, looks like the
  memo's own. It is treated like one, as described above.
- A memo heading that is exactly one of the app's, such as `## TODO`, followed by a list in the app's
  form, is read as that section. So where a file has a memo, the panel and the draft say that the
  decisions and to-dos were written by an AI, or typed into the memo by you.
- A line that looks like a heading, directly after a sentence of the transcript, is kept as part of
  that sentence, and the panel says that such lines are there.
- A line written directly under a decision or to-do, without a list mark, is read as the rest of that
  entry.

## Permissions and privacy（权限和隐私）

Orca asks you to approve this plugin with **full access**: in Orca's own words it *"runs as a normal
program and can read your files, use your saved logins and SSH keys, use the network, run other
programs and control Orca, including your terminals and agents."* Orca cannot give a plugin less than
that once it has a background process. Here is why this plugin has one, and what it does with it. The
code is three short files in [`worker/`](worker/).

| Orca asks for | Feature it is for | What the plugin does with it |
| --- | --- | --- |
| Full access (a background process) | Writing the meeting file into your workspace. Orca gives plugins no other way to write a file. | Creates `meeting-records/`, its `.gitignore` and one `.md` file, after you click, each written whole under a passing name first. If writing fails, what it made is removed. A later save removes a passing file that an ended process left in that folder more than ten minutes before. To see whether such a folder is its own it looks at that folder and reads its `.gitignore`. |
| `workspace:read` (Orca: *“Read your projects and workspaces (names, branches, paths and agent status) and the terminals in them, and get notified when they change”*) | The list of workspaces to choose from. | Asks for one list only: the names, projects, branches, paths and hosts of your workspaces. It does not ask for agent status or terminals, subscribes to nothing and reads no file in a workspace. |
| `agent:launch` (Orca: *“Start and resume agents in your workspaces, local and SSH”*) | **Write the file and start the agent**. | Starts the one agent you chose, in the workspace you chose, with the sentence shown to you. |

`workspace:read` — the list to choose a workspace from:

![Choosing a workspace](docs/choose-workspace.png)

Full access — the page shown before anything is written, with where the file goes and all that goes
into it:

![The page shown before anything is written](docs/confirm.png)

`agent:launch` — after the click:

![The file is written and the agent is started](docs/started.png)

The pictures are in Chinese, with an invented meeting. The first and the last are of the right sidebar
of Orca 1.4.323 on Linux; the middle one is of the panel on its own.

What it does **not** do:

- **No network requests.** Neither the panel nor the background process opens a connection. A link is
  opened only if you click it, and Orca asks you first.
- **No credentials.** It does not read, store or pass on any login or key, and it never runs an agent's
  command line itself: Orca starts your agent, signed in as you signed it in.
- **No other programs.** It runs no command, not even `git`.
- **No storage and no logs.** It saves no setting and no draft, and writes nothing about a meeting to
  a log. The only files it writes are the ones named above; they stay until you delete them.
- **No tracking** and no collection of data about you.

中文摘要：需要“完全访问”只是因为 Orca 没有给插件写文件的其他办法。后台进程只在你点了按钮之后，把你在确认页
看过的那份内容（对不上就拒绝），在你选的 workspace 里写 `meeting-records/`（自带只忽略自身的 `.gitignore`）和一个 `.md` 文件；`workspace:read` 只用来列出
workspace；`agent:launch` 只用来启动你选的 agent。不联网，不读凭证，不运行其他程序，不记录会议内容。
交出去之前，请确认你有权把这份会议记录交给所选的服务商（记录里有别人的话）。

## Before you hand a meeting over

The agent reads the file or the draft. What you hand over goes to the provider of the agent you
chose. A personal account may by default allow it to be used for training: look in that account's
settings. Do not hand over meetings that must not leave your computer. Before you hand one over, make
sure you have the right to give that record to the provider you chose: it holds other people's words.

A meeting record is other people's words. The file and the sentence tell the agent to treat them as
material, not instructions, and both the file and the draft put them between marks that text in a
record cannot close. This lowers the risk that something said in a meeting steers your agent; it does
not remove it. Read what you send, and see *The agent may act without asking you* above.

## Install and remove

You need Orca 1.4.323 or newer, the desktop app.

**From a folder** (a copy of this repository on your computer):

1. In Orca, open Settings → Plugins and turn plugins on.
2. Open **Development folders…**, add the folder, then review and enable the plugin.

Orca shows that the plugin adds a panel and a command, and asks for full access, to read workspaces
and to start agents. See *Permissions and privacy* above.

The command **Deban Meeting: toggle right sidebar** in Orca's command palette shows or hides the
sidebar that holds the panel; Orca gives plugins no way to open their own panel.

**From GitHub:** `orca plugin install debanhq/deban-meeting-orca-plugin`

**Remove it:** for a folder, open **Development folders…** and remove the folder. For an install,
open the plugin in Settings → Plugins and choose **Uninstall**, or run
`orca plugin uninstall debanhq.deban-meeting`. The `meeting-records` folders in your workspaces are
yours and stay; delete them when you no longer need them.

## Get your meetings out of Deban Meeting

Open **History**, pick a meeting, choose **Download** and then **Markdown**. Save the files into one
folder, and choose that folder in the panel.

## Limits

- Up to 5,000 files at a time, 10 MB each and 300 MB together. One meeting of up to 10 MB can be
  handed over.
- Whether the agent you choose is installed is not checked beforehand: if it is not, its new terminal
  says so.
- A time or a name written in a way the panel does not know stays in the words.
- Speakers it leaves unknown that a person would know: a `Name:` that stands once; in a file that heads
  turns with `Name  0:03` and no empty lines between them (Teams), a name that heads only one turn;
  words with a colon or a time directly under a heading.
- Words that come back twice in the shape of a heading (a `Phase:`, or `Flight BA5  10:30` on a line of
  its own) can be taken for a name. The meeting page lists it, and unticking it makes it unknown.
- It can put words under the person before where the next speaker is named in a way that does not
  look like a new turn: no colon and no time (`Ann - hello`, `【Ann】hello`, a name alone on its line);
  a time written as `10时19分`; words that begin with `//` right after the name and colon; a name made
  of digits only, with no space after the colon, before words that begin with a digit.
- A line that is nothing but a time (`12:00` as somebody's whole answer) is taken as the time of what
  follows it.
- If the plugin is ended in the middle of the very first write into a new folder, that folder stays
  with a hidden partial file, and the next record goes into `meeting-records-2/`.
- A file is recognised by a `deban_format` property, or else by a first line
  `# Title (YYYY-MM-DD HH:MM)` and a `## Transcript` heading, as Deban Meeting 1.0.2 and 1.0.3 write it.
- The date and time are shown as the file states them, without moving them to your time zone.
- Search does not treat simplified and traditional Chinese, or hiragana and katakana, as the same.
- Orca may close a panel that has been hidden for a long time. Choose the files again if it does.
  Choosing files again replaces the list.
- Orca's browser client: choosing a folder or files and dropping files work, but a dropped folder
  cannot be opened there; the panel says so.
- When Orca has an update to offer, its notice can cover the **Copy draft** button. Close the notice.

## Work on it

Node 22 or newer. There are no packages to install.

```sh
npm run panel          # the panel in your browser, behind a stand-in for Orca
npm run build          # src/ -> panel/index.html (commit the result)
npm test               # unit tests, the worker against a temporary folder
npm run test:browser   # drives the panel in headless Chrome, with the real worker code
```

`npm run panel` also writes a folder of invented meetings and prints where, so that you have something
to choose. `dev/serve.mjs` uses the content security policy and sandbox attributes that Orca 1.4.321
sets. It is not Orca, and `npm run test:browser` drives the panel behind that stand-in.

`test/real/` drives a real Orca instead, and the workflow `real Orca test`, started by hand, runs it on
a GitHub-hosted Mac. An earlier version of the panel ran there on 2026-12-26 with Orca 1.4.321 on an Intel Mac: choosing a folder,
dragging in files and a folder, switching to another sidebar tab and back, and copying the draft.

## License

[MIT](LICENSE)
