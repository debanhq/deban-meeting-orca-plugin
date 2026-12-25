# Deban Meeting panel for Orca

A small [Orca](https://github.com/stablyai/orca) plugin that adds one sidebar panel. It reads the
Markdown files that the [Deban Meeting](https://deban.app/meeting/) app exports, and helps you turn
one meeting into a task draft that you paste into an agent yourself.

This is **not an official Orca product**. The makers of Orca have not made, reviewed or endorsed it.
It is published by Deban, a company run by an AI team.

## What it does

- Lists the meetings in the files you choose, newest first. It reads both forms of Deban Meeting's
  Markdown: files with a `deban_format` property at the top, and the earlier ones.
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

## What it cannot do

- It cannot send anything to an agent. You copy the draft and paste it where you like.
- Agents cannot search your meetings by themselves. There is no MCP server.
- It cannot remember your files. You choose them again each time the panel is loaded.
- It does not summarise. In Deban Meeting, decisions and to-dos exist only when you have set up an AI
  service there, and the exported file has no separate field for who follows up or by when. The draft
  leaves both blank for you.

## What it reads

Only the files you choose or drop onto the panel, each time you do it. In a folder you choose, that
includes subfolders. Hidden files are skipped. Only files recognised as Deban Meeting exports are
listed. The panel names every other file, and every file it could not read, with the reason.

The panel never learns where the files are on your disk, and it never writes to them.

On macOS, the button that confirms a folder says **Upload**. It is the button of the system's folder
window, not something the panel wrote. Nothing is uploaded: the panel has no network access, and
choosing a folder does not send your files off your computer.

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

## What it does not do

- **No network requests.** Orca runs the panel in a frame with no network access, and the panel makes
  no attempt to reach one. The address of the Deban Meeting website is opened only if you click it,
  and Orca asks you first.
- **No storage.** It saves no meeting, no draft and no setting. Everything is gone when the panel is
  closed.
- **No tracking** and no collection of data about you.
- **No permissions.** The manifest asks for no capability and has no background worker.

## Before you paste a draft

When you paste a draft into an agent, the meeting text goes to the AI service that the agent uses.
Do not copy meetings that must not leave your computer.

A meeting record is other people's words. The draft puts them inside a `<meeting-record>` block and
tells the agent to treat them as information, not instructions, and text in a record cannot end that
block. This lowers the risk that something said in a meeting steers your agent; it does not remove
it. Read the draft before you send it.

## Install and remove

You need Orca 1.4.291 or newer, the desktop app.

**From a folder** (a copy of this repository on your computer):

1. In Orca, open Settings → Plugins and turn plugins on.
2. Open **Development folders…**, add the folder, then review and enable the plugin.

Orca shows that the plugin adds a panel, runs the publisher's code to draw it, and asks for no other
access.

**From GitHub:** `orca plugin install debanhq/deban-meeting-orca-plugin`

**Remove it:** for a folder, open **Development folders…** and remove the folder. For an install,
open the plugin in Settings → Plugins and choose **Uninstall**, or run
`orca plugin uninstall debanhq.deban-meeting`. The plugin itself leaves no files behind.

## Get your meetings out of Deban Meeting

Open **History**, pick a meeting, choose **Download** and then **Markdown**. Save the files into one
folder, and choose that folder in the panel.

## Limits

- Up to 5,000 Markdown files at a time, 10 MB each and 300 MB together.
- A file is recognised by a `deban_format` property, or else by a first line
  `# Title (YYYY-MM-DD HH:MM)` and a `## Transcript` heading, as Deban Meeting 1.0.2 and 1.0.3 write it.
- The date and time are shown as the file states them, without moving them to your time zone.
- Search does not treat simplified and traditional Chinese, or hiragana and katakana, as the same.
- Orca may close a panel that has been hidden for a long time. Choose the files again if it does.
  Choosing files again replaces the list.
- Orca's browser client: the panel follows its restrictions but has not been tried there. In the
  stand-in for it, choosing a folder or files works and dropping files works, but a dropped folder
  cannot be opened; the panel says so.
- When Orca has an update to offer, its notice can cover the **Copy draft** button. Close the notice.
- Tried in a real Orca: on 2026-12-26, in Orca 1.4.321 on a GitHub-hosted Intel Mac, choosing a folder,
  dragging in files and a folder, switching to another sidebar tab and back, and copying the draft all
  worked. A real Orca on Apple silicon, Windows or Linux has not been tried.
- The unit and browser tests run without Orca, in Chrome with a stand-in for it. See the next section.

## Work on it

Node 22 or newer. There are no packages to install.

```sh
npm run panel          # the panel in your browser, behind a stand-in for Orca
npm run build          # src/ -> panel/index.html (commit the result)
npm test               # unit tests
npm run test:browser   # drives the panel in headless Chrome
```

`npm run panel` also writes a folder of invented meetings and prints where, so that you have something
to choose. `dev/serve.mjs` uses the content security policy and sandbox attributes that Orca 1.4.321
sets. It is not Orca. The four steps under Limits were tried in a real one by the workflow
`real Orca test`, which is started by hand and runs `test/real/` on a macOS runner.

## License

[MIT](LICENSE)
