# How the panel reads files, and its limits

Part of the [README](../README.md) of the Deban Meeting panel for Orca.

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
