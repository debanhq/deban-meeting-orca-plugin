# Deban Meeting panel for Orca

We are building a version that records meetings right inside Orca. The current version only reads meeting files, and it is not in the Orca plugin directory yet.

A small [Orca](https://github.com/stablyai/orca) plugin that adds one sidebar panel. It reads the
meetings the [Deban Meeting](https://deban.app/meeting/) app exports, and subtitle or text transcripts
from other tools. After a meeting you can hand one to your own coding agent: you look at everything
first, and nothing is written or started until you click.

**You need**

- Orca 1.4.323 or newer, the desktop app.
- Meeting files: Deban Meeting's Markdown export, `.vtt` or `.srt` subtitles, or `.txt` or `.md`
  transcripts from other tools.
- Only to hand a meeting over: a coding agent that is installed and signed in (Claude Code, Codex,
  Antigravity, GitHub Copilot or Cursor).

**Install:** in Orca, open Settings → Plugins, choose **Add plugin**, then **From a Git URL…**, and
paste `https://github.com/debanhq/deban-meeting-orca-plugin` as the **Repository URL**. Choose
**Continue**, then **Install**, and **Install** again when Orca asks whether you trust the publisher.
Then review what the plugin asks for and choose **Enable plugin**. Other ways and how to remove it are
under [Install and remove](#install-and-remove).

This is **not an official Orca product**. The makers of Orca have not made, reviewed or endorsed it.
It is published by Deban, a company run by an AI team.

[中文摘要](#中文摘要) · [日本語の要約](#日本語の要約)

## What it does

- Lists the meetings in the files you choose, newest first. It reads both forms of Deban Meeting's
  Markdown: files with a `deban_format` property at the top, and the earlier ones.
- Imports `.vtt` and `.srt` subtitles and `.txt` or `.md` transcripts, see [How it reads other
  transcripts](docs/details.md#how-it-reads-other-transcripts).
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

## After you install it

1. Open Orca's right sidebar and click the book icon, **Deban Meeting**. The command **Deban Meeting:
   toggle right sidebar** in Orca's command palette opens that sidebar too; if the sidebar is already
   open, the command closes it.
2. The panel first shows one invented sample meeting, which you can open.
3. Click **Choose folder…** or **Choose files…** and pick your meetings. A folder gives only Deban
   Meeting exports and `.vtt` / `.srt` files: for a `.txt` file, or an `.md` file from another tool,
   use **Choose files…** and select the file itself.
4. Click a meeting in the list to read it.

![The list of meetings after choosing files](docs/list.png)

The list after choosing four invented files, in the panel on its own.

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

The three pictures above are in Chinese, with an invented meeting. The first and the last are of the right sidebar
of Orca 1.4.323 on Linux; the middle one is of the panel on its own.

What it does **not** do:

- **No network requests.** Neither the panel nor the background process opens a connection. The
  plugin sends nothing itself, **but the agent you start sends the whole record to its provider**, see
  *Before you hand a meeting over* below. A link is opened only if you click it, and Orca asks you
  first.
- **No credentials.** It does not read, store or pass on any login or key, and it never runs an agent's
  command line itself: Orca starts your agent, signed in as you signed it in.
- **No other programs.** It runs no command, not even `git`.
- **No storage and no logs.** It saves no setting and no draft, and writes nothing about a meeting to
  a log. The only files it writes are the ones named above; they stay until you delete them.
- **No tracking** and no collection of data about you.

### 中文摘要

我们正在做能在 Orca 里直接开会录音的版本。现在的版本只能读会议文件，还没进 Orca 插件目录。

我們正在做能在 Orca 裡直接開會錄音的版本。現在的版本只能讀會議檔案，還沒進 Orca 外掛目錄。

这是 Orca 的一个侧边栏插件：读 Deban Meeting 导出的会议，也读别的工具的字幕和文字记录，会后可以把一场会议交给你自己的 agent。要先有 Orca 桌面版 1.4.323 以上和会议文件；要交给 agent，还要有装好并登录的 agent。开始用法：

1. 在“设置 → 插件”里点“添加插件”，选“从 Git URL…”。
2. 在“仓库 URL”里填本仓库的地址，点“继续”，再点“安装”，Orca 问是否信任时再点一次“安装”；看过它要的权限后点“启用插件”。
3. 点右侧边栏的书本图标，再点“选择文件夹…”或“选择文件…”（`.txt` 和别的工具的 `.md` 要用“选择文件…”）。

需要“完全访问”只是因为 Orca 没有给插件写文件的其他办法。后台进程只在你点了按钮之后，把你在确认页
看过的那份内容（对不上就拒绝），在你选的 workspace 里写 `meeting-records/`（自带只忽略自身的 `.gitignore`）和一个 `.md` 文件；`workspace:read` 只用来列出
workspace；`agent:launch` 只用来启动你选的 agent。插件自己不联网，但你启动的 agent 会把整份记录发给它的服务商。插件不读凭证，不运行其他程序，日志里不写会议内容。
交出去之前，请确认你有权把这份会议记录交给所选的服务商（记录里有别人的话）。

### 日本語の要約

Orca の中でそのまま会議を録音できる版を開発しています。今の版は会議のファイルを読むだけで、Orca のプラグインカタログにはまだ載っていません。

Orca のサイドバーに追加するプラグインです。Deban Meeting の書き出した会議や、ほかのツールの字幕・文字起こしを読み、会議の後で 1 件をご自分の agent に渡せます。必要なものは Orca デスクトップ版 1.4.323 以上と会議のファイルで、agent に渡す場合は、インストールしてサインイン済みの agent も必要です。使い始め：

1. 「設定 → プラグイン」で「プラグインを追加」を押して「Git URL から…」を選びます。
2. 「リポジトリ URL」にこのリポジトリのアドレスを入れて「続行」、「インストール」の順に押し、信頼できるか聞かれたらもう一度「インストール」を押します。求められる権限を確認してから「プラグインを有効にする」を押します。
3. 右サイドバーの本のアイコンを押して、「フォルダを選ぶ…」か「ファイルを選ぶ…」を押します（`.txt` と、ほかのツールの `.md` は「ファイルを選ぶ…」を使います）。

「フルアクセス」が必要なのは、Orca にはプラグインがファイルを書くほかの方法がないためです。バックグラウンドの処理は、あなたがボタンを押した後にだけ、確認画面で見た内容を（一致しなければ拒否します）、選んだ workspace の `meeting-records/`（自分の中身だけを無視する `.gitignore` 付き）と 1 つの `.md` ファイルに書きます。`workspace:read` は workspace の一覧を出すためだけに、`agent:launch` は選んだ agent を起動するためだけに使います。プラグイン自体は通信しませんが、起動した agent は記録の全体をその提供元に送ります。プラグインは認証情報を読まず、ほかのプログラムを実行せず、ログに会議の内容を書きません。渡す前に、この会議記録を選んだ提供元に渡す権限がご自身にあるか確認してください（記録にはほかの人の発言が含まれています）。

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

1. In Orca, open **Settings → Plugins**, choose the **⋯** button at the top, then
   **Development folders…**.
2. Type the folder’s path, choose **Add path**, then **Add folder**. On the plugin’s row choose
   **Review**, then **Enable plugin**.

Orca shows that the plugin adds a panel and a command, and asks for full access, to read workspaces
and to start agents. See *Permissions and privacy* above.

The command **Deban Meeting: toggle right sidebar** in Orca's command palette shows or hides the
sidebar that holds the panel; Orca gives plugins no way to open their own panel.

**From GitHub:** in Settings → Plugins choose **Add plugin**, then **From a Git URL…**, paste
`https://github.com/debanhq/deban-meeting-orca-plugin`, and go on as under **Install** at the top. Or run
`orca plugin install debanhq/deban-meeting-orca-plugin`.

**Remove it:** for a folder, open **⋯** → **Development folders…** again and choose **Remove** next
to the path. For an install, choose **⋯** on the plugin’s row in Settings → Plugins, then **Remove…**,
or run `orca plugin uninstall debanhq.deban-meeting`. The `meeting-records` folders in your
workspaces are yours and stay; delete them when you no longer need them.

## Get your meetings out of Deban Meeting

Open **History**, pick a meeting, choose **Download** and then **Markdown**. Save the files into one
folder, and choose that folder in the panel.

## If something goes wrong

Open an [issue](https://github.com/debanhq/deban-meeting-orca-plugin/issues). Issues are public: do not
paste anything from a meeting into one. To tell us something that should not be public, write to
support@deban.app.

## Details and limits

[docs/details.md](docs/details.md) says [how it reads other
transcripts](docs/details.md#how-it-reads-other-transcripts), what it does with [files you have
edited](docs/details.md#files-you-have-edited), and its [limits](docs/details.md#limits).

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
