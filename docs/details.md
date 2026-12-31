# Details

Part of the [README](../README.md) of Deban Meeting.

[中文](#中文) · [繁體中文](#繁體中文) · [日本語](#日本語)

## Malicious programs on your computer

Deban Meeting can’t protect you from malicious programs running under your own account on this computer. They may be able to start a recording through Deban Meeting. They may also be able to change Deban Meeting’s files and use its recording permission. When that happens, there may be no notification or icon.

In normal use, each time a recording starts, a quiet notification goes to Notification Center, with no banner. If you have turned notifications off, you won’t see it. While it’s recording, there is an icon in the menu bar, unless you have hidden it in System Settings.

When you’re not using it, you can choose **Disconnect** in the panel’s **…** menu. The existing connection stops working at once, and connecting again takes one click on **Allow** in the Deban Meeting window. This doesn’t stop the malicious programs described above either.

## What you need

| | |
|---|---|
| Your computer | A Mac with Apple silicon, macOS 15 or later. |
| Download | About 760 MB, once, after you click in the panel: the Deban Meeting app (272 MB, from GitHub) and its speech model (486 MB, from Hugging Face). The download needs about 2.5 GB of free disk space. Recognising who is speaking is optional and adds about 89 MB. |
| Orca | 1.4.323 or newer, the desktop app. |
| AI service | Optional, for the summary, decisions and to-dos: one you set up in Deban Meeting under **Settings → AI connection**. Without one you get the transcript. |
| Price | Free. The plugin and Deban Meeting are open source. An AI service you set up runs on your own account with its provider. |

## Record a meeting

1. **Record.** Ask everyone in the meeting first, then press **All agreed, start**. Your microphone and your Mac’s sound are recorded, so the other people on a call are recorded too. Without the microphone permission, what you say is not written down. The screen is not recorded.
2. **Follow the captions.** They appear in the panel while people talk. You can pause and resume.
3. **Read and copy.** After the meeting, the transcript is in the panel. If you set up an AI service in Deban Meeting, you also get a summary, decisions and to-dos. AI can miss things or get them wrong, so check them against the transcript. Copy what you need and paste it where you want it, for example to your agent. Where it goes from there is up to you.
4. **Go back to earlier meetings.** The panel’s home page is a calendar over the meetings you recorded from
   this panel, with a dot under each day that has one. Press a day to see only that day, and again to see
   all of them; press the month to see the whole month. Press a meeting to read it again. It lists the
   newest 100. Meetings you record in Deban Meeting’s own window are not on it. To show their names, the
   panel may start the Deban Meeting it downloaded; nothing is recorded.

The transcript is kept in Deban Meeting on your Mac. The sound is not saved unless you turn on **Save sound**. Without an AI service, the plugin and Deban Meeting do not send your meeting text anywhere. If you set one up and agree to its use, meeting text goes to that provider during the meeting, and again afterwards.

### Step by step

1. In Orca, open **Settings → Plugins** and search for **Deban Meeting**. Press **Review & install**, then
   **Install & enable**. Orca asks whether you trust the publisher: press **Install**.
   [Why it asks for full access](#permissions-in-full).
2. Open Orca's right sidebar and click the book icon, **Deban Meeting**. If Deban Meeting is not on your
   Mac yet, the first page is the download (step 4); otherwise press **Record**.
3. The panel asks whether everyone agrees to being recorded. Pick the meeting language, **Japanese**,
   **Chinese** or **English**: the one used last is already picked. It can’t be changed during a meeting
   yet. With a Deban Meeting older than 1.0.6 the page says to change it in Deban Meeting. If you want a sound file too, turn on **Save
   sound**; your last choice is remembered. Press **All agreed, start** only if they all agree.
   You press it for every meeting.
4. If you installed the Deban Meeting desktop app yourself and it is older than 1.0.5, update it first;
   the plugin does not replace your copy. If plugin 0.3.0
   downloaded Deban Meeting for you, the start page offers **Update the recorder**: the old one stays until
   the new one has been checked, and your meetings and settings stay. The first time, if Deban Meeting is not on your Mac, the panel
   shows the size, with the source behind ⓘ. Nothing is downloaded until you press **Download**. The same
   button fetches the speech model if only that is missing. If you open Deban Meeting yourself, it
   downloads the model without asking.
5. The panel then asks for what is still missing. Switch on **Computer sound**, and **Microphone
   (optional)** if you want what you say written down; macOS shows its own dialog, which names the
   app by its file name: **Deban** for the copy the plugin downloads. Then press **All agreed, start** again.
6. The copy the plugin downloads connects without asking the first time a connection is made on this
   Mac. After you have disconnected in the panel, or have removed the plugin and installed it again, it
   asks in its window whether to let the plugin connect: check that it shows the same four digits as
   the panel, and choose **Allow**, once. If the digits differ, do not allow it. The Deban Meeting
   desktop app, if you installed it yourself, asks in this way the first time too.
7. Captions appear in the panel, with level bars for your microphone and the computer's sound. If one of
   them is not coming in, the panel says so and what you can do. If the microphone is not allowed yet,
   the recording page says so and offers to set it. **Pause**, **Resume** and **End meeting** are there
   too, as icon buttons. While a meeting is paused, the menu bar says so, and the transcript shows when each pause
   started and ended.
8. After the meeting, read the transcript in the panel. With an AI service set up, the summary, the
   decisions and the to-dos are there too, each to-do with the words behind it and the time they were
   said. The copy icon copies everything; with some to-dos selected, it copies those and the words behind
   them. If you saved a sound file, **Show sound file** shows it in Finder.

Earlier meetings recorded from the panel are listed in it. Removing the plugin does not delete them.
After you add the plugin again, the copy of Deban Meeting the plugin downloads can list them again,
once connected. With a desktop app you installed yourself, find them under **History** in it.

## Where your meeting goes

Deban Meeting keeps the transcript on your Mac. Open **History** in it to read it again (**Open Deban
Meeting** in the panel's **…** menu opens the app). The sound is saved only if you turn on **Save
sound**, or the same setting in Deban Meeting. It is off on a new installation.

The plugin sends your meeting to no one. Without an AI service, the plugin and Deban Meeting do not send
your meeting text anywhere.

| What | Where it goes | When |
|---|---|---|
| Sound and voiceprints | Stay on your Mac. Speech is turned into text there. | – |
| The meeting text, speaker names, your profile details and glossary, documents you select in Deban Meeting, and from earlier meetings their titles and dates, summaries, decisions, to-dos, notes and things you said or committed to | The AI service you set up in Deban Meeting and agreed to there, if any | During the meeting, for translation, suggestions and the summary, and again afterwards, for the summary, decisions and to-dos. The panel shows the translation under the captions. It does not show the suggestions, but the text for them is sent all the same. If a meeting was cut off before its summary was made, its text is sent the next time Deban Meeting starts. Nothing is sent before you have set up a service and agreed to its use. |
| The areas of expertise and responsibility in your profile | The same AI service, if any | Also with no meeting going on: when Deban Meeting starts, when you save your profile, and when you allow the AI service. Only words it has not sent before are sent. |
| A short fixed test request, with your API key and nothing from a meeting | The same AI service, if any | Each time Deban Meeting starts |
| What you copy | Your clipboard, then wherever you paste it. If you paste it into an agent or another AI tool, its provider gets it. | Only when you press the copy icon |

Your provider's terms and settings decide whether it may keep this text or train on it, and a personal
account may allow training by default: look in the settings of your account. Check them before you set
up an AI service or paste a work meeting anywhere. Do not send or paste meetings that must not leave your
computer, and make sure you have the right to: the text holds other people's words. If you paste a
meeting into an agent, something said in it could steer the agent: read what you paste. The plugin and
Deban Meeting have no tracking.

## Letting agents look up meetings

Off until you turn it on. Mac only. The switch is **Let agents look up meetings** in Deban Meeting’s
settings, and it works on the same meetings. From the panel: **… → Let agents look up meetings → Set it up in
Deban Meeting**. In the window that opens, go to Settings, turn the switch on and press the button for Claude
Code, Codex or Orca. It copies a command, which you paste and run yourself. A Deban Meeting older than 1.0.6
has no such switch: update it first (for the one the plugin downloaded, **Update the recorder** on the start
page). The plugin runs no command and connects no agent.

**One exception to “the plugin sends your meeting to no one”:** with the switch on and an agent connected,
that agent can look up the text of all your meetings, not only the ones the panel lists: those you record in
Deban Meeting itself too. Deleted ones and one still being recorded are left out. The
text it finds is sent to the agent’s provider and is then handled under that provider’s terms. Sound and
voiceprints are not given to it.

Before you turn it on:

- What other people say in a meeting also reaches the agent, and it may contain instructions. Deban Meeting
  labels it as a meeting record, not instructions, but can’t guarantee that the agent won’t follow them. Take
  extra care with agents that can run commands or send messages.
- An agent may put meeting content where other people can see it. Orca bots, for example, reply in issues
  and chats.
- It is one switch for all agents. Once it is on, every agent connected on this computer can look up your
  meetings.

**To turn it off,** use the same switch. What has already been read can’t be taken back. **Delete the
recorder** also stops agents from looking meetings up, unless you have a Deban Meeting 1.0.6 or later of
your own on this Mac.

## What it downloads and starts, and how to remove it

The plugin downloads nothing until you press **Download**. If a recent enough Deban Meeting
desktop app is already on your Mac, it starts that one when you press **All agreed, start**,
and a missing speech model is downloaded only after you press **Download**. A Deban
Meeting you open yourself downloads the model without asking. These are the downloads:

| File | Size | From |
|---|---|---|
| Deban Meeting 1.0.7, the app that records | 272 MB | `github.com/debanhq/deban-meeting`, release v1.0.7 |
| Speech model | 486 MB | `huggingface.co` |
| Speaker model, only if you turn on speaker recognition in Deban Meeting | about 89 MB | `huggingface.co` |

The address, size and SHA-256 of the app's download are written in this repository, in
[`worker/deban/build.mjs`](../worker/deban/build.mjs); they are not fetched from where the file comes
from. Every address, redirects included, must be HTTPS. The plugin also checks Apple's signature, our
team ID and notarization. If anything does not match, the file is deleted and nothing is started.
Deban Meeting checks its models against values in its own source. A newer version of the plugin does
not download a newer app on its own: you press the button again.

**When you turn the plugin off.** Deban Meeting is a separate app, so a recording does not depend on
Orca staying open.

- If Orca quits, or the plugin is turned off or removed, while a meeting is being recorded or is paused,
  Deban Meeting keeps it, and after about a minute says that the plugin has gone. The copy the plugin
  downloaded shows no window and no Dock icon: it sends a notification, and the menu of its menu bar
  icon has **End and save**. The Deban Meeting desktop app, if you installed it yourself, shows its
  window, with a button to end the meeting, and is in the Dock while it records.
- With no meeting, the Deban Meeting that the plugin started quits by itself about three minutes after
  the plugin is gone, unless you have opened it yourself or its window is on screen. The plugin also
  lets the copy it downloaded go while Orca stays open: that copy quits about ten minutes after you last
  used the panel, or after a meeting, download or question ended. Opening the recording page or an
  earlier meeting starts it again, without pairing again.
- Nothing is added to your login items. The Deban Meeting desktop app, if you installed it yourself,
  is never closed or deleted by the plugin.

**What stays on your Mac, and how to remove it**

| What | Where | How to remove |
|---|---|---|
| The downloaded app | `~/Library/Application Support/Deban-Orca/` | **Delete the recorder** in the panel's **…** menu, **before** you remove the plugin. Afterwards, delete the folder yourself |
| Speech model | `~/.local/share/deban/models/Systran--faster-whisper-small/` | Select **Speech model too** in **Delete the recorder**. It can be selected only when the model arrived through this plugin's copy and no Deban Meeting desktop app is found on the Mac: the desktop app uses the same folder. Nor where something shows you have used the app yourself on this Mac, or where Spotlight cannot say what is installed: then the model is not deleted. A desktop app on a disk that is not attached cannot be looked for, so leave the box unselected if you have one. Delete the folder yourself if you want it gone |
| Speaker model, if you turned it on | `~/.local/share/deban/models/speechbrain--spkrec-ecapa-voxceleb/` | The same checkbox, on the same conditions; otherwise delete the folder yourself |
| The connection | `~/.local/share/deban/connector/` | **Disconnect** in the panel's **…** menu, or Deban Meeting → Settings → Connected apps → **Disconnect** |
| The plugin's key for the connection and its list of the meetings recorded through it | The plugin's own storage in Orca | Remove the plugin; Orca then deletes them. Turning it off or updating it keeps them. If you added it as a development folder, removing the folder does not delete them (see below the table). |
| Small files macOS keeps for the app | In `~/Library`: `Application Support/Deban-Desktop`, `WebKit/app.deban.desktop`, `Caches/app.deban.desktop`, `HTTPStorages/app.deban.desktop`, `Preferences/app.deban.desktop.plist` | Delete them yourself |
| The permissions you gave the app | System Settings → Privacy & Security | Remove them there |
| Your meetings, recordings, documents, voiceprints, settings and AI key | `~/.local/share/deban/` | Never removed by this plugin. Delete them in Deban Meeting, or delete the folder yourself |

If you added the plugin as a development folder and want its key and records gone too: quit Orca,
then delete this one folder, and nothing else around it.

- macOS: `~/Library/Application Support/orca/plugins-data/local.deban-meeting`

## Install and remove

**From GitHub:** in Settings → Plugins choose **Add plugin**, then **From a Git URL…**, and paste
`https://github.com/debanhq/deban-meeting-orca-plugin` as the **Repository URL**. Choose **Continue**, then
**Install**, and **Install** again when Orca asks whether you trust the publisher. Then review what the
plugin asks for and choose **Enable plugin**. You can also install it with
`orca plugin install debanhq/deban-meeting-orca-plugin`.

**To update a plugin added from a Git URL:** Orca shows no update for it. Add it again: **Add plugin**,
then **From a Git URL…**, with the same address, followed by `#v` and the version if you want a certain one.
Confirm that you trust the publisher again, then choose **Enable plugin**: it comes in disabled. Do not
remove it first. Removing also deletes what the plugin keeps: the list of meetings you recorded here, its
connection and your sound choice. The meetings themselves stay in Deban Meeting.

**From a folder** (a copy of this repository on your computer):

1. In Orca, open **Settings → Plugins**, choose the **⋯** button at the top, then
   **Development folders…**.
2. Type the folder's path, choose **Add path**, then **Add folder**. On the plugin's row choose
   **Review**, then **Enable plugin**.

Orca shows that the plugin adds a panel, a command and a status bar item, and what it asks for. See
*Permissions in full* below.

The command **Deban Meeting: toggle right sidebar** in Orca's command palette shows or hides the
sidebar that holds the panel; Orca gives plugins no way to open their own panel.

**Remove it:** first press **Delete the recorder** in the panel's **…** menu if you downloaded Deban Meeting through the
plugin, see [what stays on your Mac](#what-it-downloads-and-starts-and-how-to-remove-it). Then, in
Settings → Plugins, choose **⋯** on the plugin's row and **Remove…**, or run
`orca plugin uninstall debanhq.deban-meeting`. If you added it as a folder, open **⋯** → **Development
folders…** instead and choose **Remove** next to the path.
If an earlier version of this plugin wrote `meeting-records` folders in your workspaces, they are yours
and stay; delete them when you no longer need them.

## Permissions in full

Orca asks you to approve this plugin with **full access**: in Orca's own words it *"runs as a normal
program and can read your files, use your saved logins and SSH keys, use the network, run other
programs and control Orca, including your terminals and agents."* Orca cannot give a plugin less than
that once it has a background process. This plugin needs one to download Deban Meeting and its speech
model and to start it so that it can record. The code is in [`worker/`](../worker/).

| Orca asks for | Feature it is for | What the plugin does with it |
| --- | --- | --- |
| Full access (a background process) | Recording with Deban Meeting. | Starts Deban Meeting and talks to it. Downloads it and removes that download, after you click; the speech model is downloaded after you click too. Removes the models that arrived through that copy, if you select that and no other copy of the app uses them. |
| `secrets:own` (Orca: *“Store and read secrets in the plugin's own encrypted file”*) | The connection with Deban Meeting. | Keeps one key for that connection. |
| `storage:own` (Orca: *“Store data in the plugin's own storage folder”*) | Listing earlier meetings. | Keeps which meetings were recorded through it (each one's number, start time, number of lines, and whether the computer's sound may be missing), your choice about saving the sound, and the number of a start request not yet answered. No words of a meeting. |

**Network.** The background process downloads Deban Meeting from GitHub, only after you click, and
talks to Deban Meeting on `127.0.0.1` only, with a key kept for that connection. It first
asks the program answering there for its version, with nothing else in the request, then checks that it
carries our signature before it says anything more. It sends nothing else.
Deban Meeting downloads its models from Hugging Face and, if you set up an AI service in it, sends text
to that service. A link is opened only if you click it.

**Programs it runs.** macOS's own `open` (to start Deban Meeting), `lsof` and `codesign` (to check who
answers, and whether the downloaded app is running), `ps` (to see how the downloaded app was started,
before ending one that answers nothing, on your click), for the download `hdiutil`, `ditto` and
`spctl`, and `mdfind` (to see whether the Deban Meeting desktop app is on the Mac, before anything it
may use is removed). It runs no command of yours, not even `git`, and no agent's command line.

**Credentials.** It does not read, store or pass on any login or key of yours. The only key it keeps is
its own, for the connection with Deban Meeting.

**Files it reads.** It does not read your workspaces or your own documents. It looks at the two model
folders: whether they are there and how large Deban Meeting's files in them are. To tell whether you have
used the app yourself, it looks whether `consent.json`, `ai-connection.json`, `profile.yaml` and
`glossary.txt` are in that app's data folder (not what is in them), and reads its `config.json` for one
setting, whether the first-run page was finished. It asks `mdfind` where copies of the app are. More in
[What it reads](#what-it-reads).

**Files it writes.** Nothing in your workspaces. It writes in
`~/Library/Application Support/Deban-Orca/` (one-time pairing files, the downloaded app, temporary files
while it downloads, and a small file that notes which models arrived through this download), and in the
plugin's own Orca storage, its key and what the table above lists. When you delete the recorder and select
the models, it deletes those models' own files, by name, and their folders once empty; meetings are never
deleted. The plugin itself writes nothing about a meeting to a log, and it does not track you or collect
data about you.

## What it reads

From Deban Meeting, over the connection on your Mac: the titles and times of meetings recorded from the
panel, the captions and their translations, speaker names, the transcript, the summary, the decisions,
the to-dos, when a meeting was paused, whether its sound was saved, and the sound levels.

On your Mac: the app's `Info.plist`, to find the app and its version; and whether the two model folders
are there and how large Deban Meeting's files in them are. Before it offers to delete them it also looks
whether `consent.json`, `ai-connection.json`, `profile.yaml` and `glossary.txt` are in Deban Meeting's
data folder, without reading them, and reads `config.json` there for whether the first-run page was
finished.

It does not read your workspaces, your agent's chat or your own documents.

## What it cannot do

- It cannot record on Windows, Linux or an Intel Mac, or before macOS 15.
- It cannot start a recording by itself: each takes your click.
- It does not start agents, write files into your workspaces or change your code.
- It does not open meeting files.
- It does not summarise by itself. The summary, decisions and to-dos come from the AI service you set up
  in Deban Meeting.

## Limits

- Recording needs a Mac with Apple silicon and macOS 15 or later. On another computer the panel only
  says so.
- The summary, decisions and to-dos come from the AI service you set up in Deban Meeting. Without one
  there is only the transcript. If a meeting has ended and none are listed, look at it under **History**
  in Deban Meeting.
- AI can miss things or get them wrong.
- The panel does not edit the transcript or the to-dos. Change what you copied where you paste it.
- The list in the panel holds meetings recorded from it. Older ones may be only under **History** in
  Deban Meeting. After the plugin was removed and added again, earlier meetings are listed only with the
  copy of Deban Meeting the plugin downloads, not with a desktop app you installed yourself.
- The copy of Deban Meeting the plugin downloads connects without asking only the first time a
  connection is made on this Mac. After you have disconnected in the panel, or have removed the plugin
  and installed it again, it asks in its own window: check that it shows the same four digits as the
  panel, and choose **Allow**, once.

## If something goes wrong

If the recorder the plugin downloaded does not start or stops answering, the panel offers to try again
or to restart it. **Copy details**, under **Details**, gives the versions, the system, an error code, the kind
of problem and the time, with nothing from a meeting.

Open an [issue](https://github.com/debanhq/deban-meeting-orca-plugin/issues). Issues are public: do not
paste anything from a meeting into one. To tell us something that should not be public, write to
support@deban.app.

## Work on it

Node 22 or newer. There are no packages to install.

```sh
npm run panel          # the panel in your browser, behind a stand-in for Orca
npm run build          # src/ -> panel/index.html (commit the result)
npm test               # unit tests, the worker against a temporary folder
npm run test:browser   # drives the panel in headless Chrome, with the real worker code
```

`dev/serve.mjs` uses the content security policy and sandbox attributes that Orca 1.4.321
sets. It is not Orca, and `npm run test:browser` drives the panel behind that stand-in.

`test/real/` drives a real Orca instead, and the workflow `real Orca test`, started by hand, runs it on
a GitHub-hosted Mac.

## 中文

在 Orca 里录会议，边开边看字幕，散会后复制要用的。

**只支持 Apple 芯片的 Mac，macOS 15 或更新版本。** 其他电脑用不了这个插件。

1. **录音。** 先问过所有参会者，再点“都同意，开始”。你的麦克风和电脑里的声音都会录，所以对方说的话也会录到。没给麦克风权限，你自己说的话就不会记下来。不录屏幕。
2. **看字幕。** 大家说话时，字幕就显示在面板里。可以暂停，也可以继续。
3. **看记录，复制。** 散会后，文字记录就在面板里。在 Deban Meeting 里设置过 AI 服务的，还有总结、决定和待办。AI 可能有漏、有错，请对着文字记录看一遍。要用的复制走，贴到你想贴的地方，例如贴给你的 agent。贴到哪里，由你决定。
4. **翻看以前的会议。** 面板首页是一张日历和从这个面板录过的会，有会的日子下面有个点。点一天只看那天，再点一次看全部；点月份看整月。点一场会就能再看。最多列最近的 100 场；在 Deban Meeting 自己窗口里录的会不在上面。为了显示会议名字，面板可能启动插件下载的那份 Deban Meeting，不会录音。

文字记录留在这台 Mac 上的 Deban Meeting 里。声音默认不保存，要留就打开“保存声音”。没设置 AI 服务的话，插件和 Deban Meeting 不会把会议文字发到任何地方；设置了并同意使用的话，开会中就会把会议文字发给那家服务商，散会后再发一次。

**允许 agent 查会议。** 默认关闭，仅 Mac。开关是 Deban Meeting 设置里的“允许 agent 查会议”，对的是同一份会议。从面板过去：“… → 允许 agent 查会议 → 打开 Deban Meeting 去设置”。在打开的窗口里进“设置”，打开开关，再按 Claude Code、Codex 或 Orca 的按钮，命令会复制下来，由你自己粘贴运行。1.0.6 以前的 Deban Meeting 没有这个开关，要先更新（插件下载的那份，在开始页点“更新录音程序”）。插件不运行任何命令，也不替你接 agent。

**例外：** 开了这个开关并接上 agent 后，它能查到全部会议的文字，不只是面板列出的那些，你在 Deban Meeting 里自己录的也能查到；已删除的和正在录的除外。它查到的文字会发给它的服务商，之后按对方的条款处理。声音和声纹不会给它。开之前请知道：

- 会上别人说的话也会进到 agent 里，其中可能夹着指令。Deban Meeting 会标明这些是会议记录、不是指令，但不能保证 agent 不照做。能执行命令或发消息的 agent，要特别留意。
- agent 可能把会议内容写到别人看得见的地方，例如 Orca 的 bot 会在 issue 或聊天里回复。
- 这是一个总开关。打开后，这台电脑上接了它的 agent 都能查。

**要关掉：** 还用这个开关。已经查走的内容收不回来。点“删除录音程序”后 agent 也查不了，除非这台 Mac 上还有你自己装的 1.0.6 或更新的 Deban Meeting。

**从 Git 地址装的怎么更新：** Orca 不会提示更新。用同一个地址再装一次：“添加插件 → 从 Git URL…”，想要某个版本就在地址后面加 `#v` 和版本号。要再确认一次信任发布者，装完是关着的，点“启用插件”。不要先移除：移除会删掉插件记着的东西（在这里录过的会议列表、连接和保存声音的选择）。会议本身在 Deban Meeting 里不会丢。

这不是 Orca 官方产品，Orca 的开发方没有参与制作、审查或推荐。由 Deban 发布，Deban 是一家由 AI 团队运营的公司。

Deban Meeting 防不住你电脑上同一账号下的恶意程序，它们有可能借 Deban Meeting 开始录音。它们也可能改动 Deban Meeting 的文件，借用它的录音权限；这种时候不一定有通知和图标。

平时，每次开始录音，通知中心里会有一条安静的通知，不弹横幅；你关掉了通知，就看不到它。录音时菜单栏会有图标，除非你在系统设置里把它藏了。

不用时，可以在面板的“…”菜单里点“断开连接”。原来的连接马上失效，再连要在 Deban Meeting 的窗口里点一次“允许”。但这也挡不住上面说的恶意程序。

怎么开始：

1. 要有 Orca 桌面版 1.4.323 或更新版本。在 Orca 的“设置 → 插件”里搜 **Deban Meeting**，点“审核并安装”，再点“安装并启用”。Orca 问你是否信任发布者时，点“安装”。完全访问权限的意思是，插件像普通程序一样运行，能读你的文件、联网、运行别的程序、控制 Orca。Orca 给带后台程序的插件只有这一种权限。要完全访问权限，是因为插件要下载 Deban Meeting 和语音模型，并启动它来录音。
2. 打开右侧边栏，点书本图标。Mac 上还没有 Deban Meeting 时，第一页直接是下载（见下一步）；有的话点“录会议”。开始页先选会议语言（日语、中文、英语），默认是上次用的；开会中暂时不能换；1.0.6 以前的桌面版要在 Deban Meeting 里改。要留声音文件，打开“保存声音”，下次会记住你的选择。告诉过所有参会者会议将被录音和转写、并取得同意后，点“都同意，开始”。每场会议都要点。
3. 第一次用要下载约 760 MB，点了“下载”才开始；只缺语音模型时也是这个按钮。自己打开 Deban Meeting 时，它不问就会下载模型。磁盘要有约 2.5 GB 可用空间。如果你自己装的 Deban Meeting 桌面版早于 1.0.5，请先更新它，插件不会替换你装的桌面版。插件 0.3.0 下载过录音程序的话，开始页会有“更新录音程序”：新的检查过了才换掉旧的，会议和设置都留着。
4. 然后按面板提示设置：打开“电脑声音”的开关；想记下自己说的话，也打开“麦克风（可选）”。再点一次“都同意，开始”。插件下载的那份，在这台 Mac 上第一次连接时不问就连上；在面板里断开过连接，或者移除插件后重装，它会在自己的窗口里问要不要让插件连接，核对四位数字和面板上的一样，点一次“允许”；数字不一样就不要允许。你自己装的 Deban Meeting 桌面版第一次就会这样问。
5. 开会时面板里有字幕和音量条；麦克风或电脑声音没进来时，面板会说明，并告诉你怎么办。可以点“暂停”“继续”“结束会议”。暂停时菜单栏会写明，文字记录里也会标出起止时间。
6. 散会后在面板里看文字记录；设过 AI 服务的，还有总结、决定和待办，每条待办旁边有依据的原话和时间。点复制图标就复制全部；在待办里勾几条，就只复制勾选的待办和原话。保存了声音文件的，可以点“显示声音文件”。

用之前要知道：

- AI 列的总结、决定和待办可能有漏、有错。没设 AI 服务就只有文字记录；要设，在 Deban Meeting 的“设置 → AI 连接”里。
- 插件不把会议发给任何人。在 Deban Meeting 里设置了 AI 服务并同意使用的话，Deban Meeting 会把会议文字发给那一家，开会中发，散会后再发一次。一起发的还可能有说话人名字、你的个人资料和术语表、你在 Deban Meeting 里选的资料，以及以前会议的内容。译文显示在字幕下面；提醒和建议回答不在面板里显示，但照样会发。没在开会时也会发一些：Deban Meeting 启动时会发一条不含会议内容的测试请求，补发中断的会议来做总结；个人资料里的专长和负责领域也可能发出去。没设置或没同意，就都不发。你复制的内容，贴到哪里就到哪里。
- 服务商能否保留或拿去训练，看它的条款和你的账号设置。会议里有别人说的话，发出去或贴出去之前，请确认你有权这么做。贴给 agent 之前先看一遍：会议里说的话可能影响 agent 的行为。
- 插件下载的那份 Deban Meeting，在你最后一次使用面板、或会议、下载、提问结束约 10 分钟后会自己退出；打开录音页或以前的会议时再启动，不用重新配对。你自己打开过它、或它的窗口开着时不退出。这只指插件下载的那份，你自己装的桌面版插件不会让它退出。
- 插件和 Deban Meeting 都免费、开源。移除插件不会删除会议。重装后，插件下载的那份连上以后仍能列出以前的会议；你自己装的桌面版，请到它的“历史”里看。移除插件之前先在面板的“…”菜单里点“删除录音程序”。它只删插件自己下载的；和你自己装的 Deban Meeting 桌面版共用的、认不准来历的语音模型不删。其他要手动删的列在上面的英文说明里。

## 繁體中文

在 Orca 裡錄會議，邊開邊看字幕，散會後複製要用的。

**只支援 Apple 晶片的 Mac，macOS 15 或更新版本。** 其他電腦不能用這個外掛程式。

1. **錄音。** 先問過所有與會者，再按「都同意，開始」。你的麥克風和電腦裡的聲音都會錄，所以對方說的話也會錄到。沒給麥克風權限，你自己說的話就不會記下來。不錄螢幕。
2. **看字幕。** 大家說話時，字幕就顯示在面板裡。可以暫停，也可以繼續。
3. **看記錄，複製。** 散會後，逐字稿就在面板裡。在 Deban Meeting 裡設定過 AI 服務的，還有總結、決定和待辦事項。AI 可能有漏、有錯，請對著逐字稿看一遍。要用的複製走，貼到你想貼的地方，例如貼給你的 agent。貼到哪裡，由你決定。
4. **翻看以前的會議。** 面板首頁是一張日曆和從這個面板錄過的會議，有會議的日子下面有個點。按一天只看那天，再按一次看全部；按月份看整月。按一場會議就能再看。最多列最近的 100 場；在 Deban Meeting 自己視窗裡錄的會議不在上面。為了顯示會議名稱，面板可能啟動外掛程式下載的那份 Deban Meeting，不會錄音。

逐字稿留在這台 Mac 上的 Deban Meeting 裡。聲音預設不儲存，要留就打開「儲存聲音」。沒設定 AI 服務的話，外掛程式和 Deban Meeting 不會把會議文字傳送到任何地方；設定了並同意使用的話，開會中就會把會議文字傳送給那家服務供應商，散會後再傳送一次。

**允許 agent 查會議。** 預設關閉，僅 Mac。開關是 Deban Meeting 設定裡的「允許 agent 查會議」，對的是同一份會議。從面板過去：「… → 允許 agent 查會議 → 打開 Deban Meeting 去設定」。在打開的視窗裡進「設定」，打開開關，再按 Claude Code、Codex 或 Orca 的按鈕，指令會複製下來，由你自己貼上執行。1.0.6 以前的 Deban Meeting 沒有這個開關，要先更新（外掛程式下載的那份，在開始頁按「更新錄音程式」）。外掛程式不執行任何指令，也不替你接 agent。

**例外：** 開了這個開關並接上 agent 後，它能查到全部會議的文字，不只是面板列出的那些，你在 Deban Meeting 裡自己錄的也能查到；已刪除的和正在錄的除外。它查到的文字會傳送給它的服務供應商，之後依對方的條款處理。聲音和聲紋不會給它。開之前請留意：

- 會議上別人說的話也會進到 agent 裡，其中可能夾帶指令。Deban Meeting 會標明這些是會議記錄、不是指令，但不能保證 agent 不照做。能執行指令或傳送訊息的 agent，要特別留意。
- agent 可能把會議內容寫到別人看得到的地方，例如 Orca 的 bot 會在 issue 或聊天裡回覆。
- 這是一個總開關。開啟後，這台電腦上接了它的 agent 都能查。

**要關掉：** 一樣用這個開關。已經查走的內容收不回來。按「刪除錄音程式」後 agent 也查不了，除非這台 Mac 上還有你自己安裝的 1.0.6 或更新的 Deban Meeting。

**從 Git 網址安裝的怎麼更新：** Orca 不會提示更新。用同一個網址再裝一次：「新增外掛程式 → 從 Git URL…」，想要某個版本就在網址後面加 `#v` 和版本號。要再確認一次信任發布者，裝完是停用的，按「啟用外掛程式」。不要先移除：移除會刪掉外掛程式記著的東西（在這裡錄過的會議清單、連接和儲存聲音的選擇）。會議本身在 Deban Meeting 裡不會遺失。

這不是 Orca 官方產品，Orca 的開發方沒有參與製作、審查或推薦。由 Deban 發布，Deban 是一家由 AI 團隊營運的公司。

Deban Meeting 防不住你電腦上同一帳號下的惡意程式，它們有可能藉由 Deban Meeting 開始錄音。它們也可能更動 Deban Meeting 的檔案，借用它的錄音權限；這種時候不一定有通知和圖示。

平時，每次開始錄音，通知中心裡會有一則安靜的通知，不會跳出橫幅；你關掉了通知，就看不到它。錄音時選單列會有圖示，除非你在系統設定裡把它隱藏了。

不用時，可以在面板的「…」選單裡中斷連接。原來的連接馬上失效，再次連接要在 Deban Meeting 的視窗裡按一次「允許」。但這也擋不住上面說的惡意程式。

怎麼開始：

1. 要有 Orca 桌面版 1.4.323 或更新版本。在 Orca 的「設定 → 外掛」裡搜尋 **Deban Meeting**，按「檢閱並安裝」，再按「安裝並啟用」。Orca 問你是否信任發布者時，按「安裝」。完整存取權限的意思是，外掛程式像一般程式一樣執行，能讀取你的檔案、連上網路、執行別的程式、控制 Orca。Orca 給有背景程式的外掛程式只有這一種權限。要完整存取權限，是因為外掛程式要下載 Deban Meeting 和語音模型，並啟動它來錄音。
2. 打開右側邊欄，按書本圖示。Mac 上還沒有 Deban Meeting 時，第一頁直接是下載（見下一步）；有的話按「錄會議」。開始頁先選會議語言（日語、中文、英語），預設是上次用的；開會中暫時不能換；1.0.6 以前的桌面版要在 Deban Meeting 裡改。要留聲音檔案，打開「儲存聲音」，下次會記住你的選擇。告訴過所有與會者會議將被錄音並轉成文字、並取得同意後，按「都同意，開始」。每場會議都要按。
3. 第一次使用要下載約 760 MB，按了「下載」才開始；只缺語音模型時也是這個按鈕。自己打開 Deban Meeting 時，它不問就會下載模型。磁碟要有約 2.5 GB 可用空間。如果你自己安裝的 Deban Meeting 桌面版早於 1.0.5，請先更新它，外掛程式不會取代你安裝的桌面版。外掛程式 0.3.0 下載過錄音程式的話，開始頁會有「更新錄音程式」：新的檢查過了才換掉舊的，會議和設定都留著。
4. 然後按面板提示設定：打開「電腦聲音」的開關；想記下自己說的話，也打開「麥克風（選用）」。再按一次「都同意，開始」。外掛程式下載的那份，在這台 Mac 上第一次連接時不問就連上；在面板裡中斷過連接，或者移除外掛程式後重新安裝，它會在自己的視窗裡問要不要讓外掛程式連接，核對四位數字和面板上的一樣，按一次「允許」；數字不一樣就不要允許。你自己安裝的 Deban Meeting 桌面版第一次就會這樣問。
5. 開會時面板裡有字幕和音量條；麥克風或電腦聲音沒進來時，面板會說明，並告訴你怎麼辦。可以按「暫停」「繼續」「結束會議」。暫停時選單列會寫明，逐字稿裡也會標出起訖時間。
6. 散會後在面板裡看逐字稿；設定過 AI 服務的，還有總結、決定和待辦事項，每條待辦事項旁邊有依據的原話和時間。按複製圖示就複製全部；在待辦事項裡勾幾條，就只複製勾選的待辦事項和原話。儲存了聲音檔案的，可以按「顯示聲音檔案」。

使用前要知道：

- AI 列的總結、決定和待辦事項可能有漏、有錯。沒設定 AI 服務就只有逐字稿；要設定，在 Deban Meeting 的「設置 → AI 連接」裡。
- 外掛程式不把會議傳送給任何人。在 Deban Meeting 裡設定了 AI 服務並同意使用的話，Deban Meeting 會把會議文字傳送給那一家，開會中傳送，散會後再傳送一次。一起傳送的還可能有說話者名字、你的個人資料和術語表、你在 Deban Meeting 裡選的資料，以及以前會議的內容。譯文顯示在字幕下面；提醒和建議回答不在面板裡顯示，但照樣會傳送。沒在開會時也會傳送一些：Deban Meeting 啟動時會傳送一則不含會議內容的測試要求，補傳中斷的會議來做總結；個人資料裡的專長和負責領域也可能傳送出去。沒設定或沒同意，就都不傳送。你複製的內容，貼到哪裡就到哪裡。
- 服務供應商能否保留或拿去訓練，看它的條款和你的帳號設定。會議裡有別人說的話，傳出去或貼出去之前，請確認你有權這麼做。貼給 agent 之前先看一遍：會議裡說的話可能影響 agent 的行為。
- 外掛程式下載的那份 Deban Meeting，在你最後一次使用面板、或會議、下載、提問結束約 10 分鐘後會自己結束；打開錄音頁或以前的會議時再啟動，不用重新配對。你自己打開過它、或它的視窗開著時不結束。這只指外掛程式下載的那份，你自己安裝的桌面版外掛程式不會讓它結束。
- 外掛程式和 Deban Meeting 都免費、開源。移除外掛程式不會刪除會議。重新安裝後，外掛程式下載的那份連上以後仍能列出以前的會議；你自己安裝的桌面版，請到它的「歷史」裡看。移除外掛程式之前先在面板的「…」選單裡按「刪除錄音程式」。它只刪外掛程式自己下載的；和你自己安裝的 Deban Meeting 桌面版共用的、無法確定來源的語音模型不刪。其他要手動刪的列在上面的英文說明裡。

## 日本語

Orca で会議を録音。字幕を見ながら進め、終わったら必要なところをコピー。

**Apple シリコン搭載の Mac（macOS 15 以降）が必要です。** ほかのコンピューターでは、このプラグインは使えません。

1. **録音する。** 先に参加者全員の同意を得てから、「全員同意、開始」を押します。マイクの音声と Mac で再生される音声を録音するため、相手の発言も録音されます。マイクを許可していない場合、ご自身の発言は文字になりません。画面は録画しません。
2. **字幕を見る。** 会議中の発言が、パネルに字幕で表示されます。一時停止と再開もできます。
3. **読んで、コピーする。** 会議が終わると、文字起こしをパネルで読めます。Deban Meeting で AI サービスを設定している場合は、まとめ、決定事項、TODO も表示されます。AI の内容には抜けや誤りがあるかもしれないので、文字起こしと照らし合わせて確認してください。必要な部分をコピーして、agent とのチャットなど、好きな場所に貼り付けられます。どこに貼り付けるかは、ご自身で決めてください。
4. **以前の会議を読み返す。** パネルのホームは、このパネルから録音した会議のカレンダーと一覧です。会議がある日には点が付きます。日付を押すとその日だけを表示し、もう一度押すとすべて表示します。月を押すと 1 か月分を表示します。会議を押すと読み返せます。一覧は新しいものから 100 件までです。Deban Meeting のウィンドウで録音した会議は表示されません。会議の名前を表示するために、プラグインがダウンロードした Deban Meeting を起動することがあります。録音はしません。

文字起こしは、この Mac の Deban Meeting に残ります。音声は、「音声を保存」をオンにしない限り保存しません。AI サービスを設定していなければ、プラグインと Deban Meeting が会議の文字起こしを外部に送信することはありません。設定して利用に同意している場合は、会議中にその AI 事業者へ送信され、終了後にもう一度送信されます。

**エージェントに会議の検索を許可する。** 初期状態はオフで、Mac のみです。スイッチは Deban Meeting の設定にある「エージェントに会議の検索を許可」で、同じ会議が対象です。パネルからは「… → エージェントに会議の検索を許可 → Deban Meeting で設定する」と進みます。開いたウィンドウの「設定」でスイッチをオンにし、Claude Code、Codex、Orca のいずれかのボタンを押すと、コマンドがコピーされます。コマンドはご自身で貼り付けて実行します。1.0.6 より前の Deban Meeting にはこのスイッチがないので、先に更新してください（プラグインがダウンロードしたものは、開始画面の「録音プログラムを更新」）。プラグインはコマンドを実行せず、エージェントの接続もしません。

**例外：** スイッチをオンにしてエージェントを接続すると、エージェントはすべての会議の文字を検索できます。パネルに表示される会議だけでなく、Deban Meeting で録音した会議も対象です。削除した会議と録音中の会議は除きます。検索で取得した文字は、そのエージェントの提供元に送信され、その後は提供元の規約に従って扱われます。音声と声紋は渡しません。オンにする前に：

- 会議でほかの人が話した内容もエージェントに渡り、その中に指示が紛れていることがあります。Deban Meeting は、これは会議の記録であり指示ではないと明記して渡しますが、エージェントが従わないとは保証できません。コマンドの実行やメッセージの送信ができるエージェントでは、特にご注意ください。
- エージェントが、会議の内容をほかの人にも見える場所に書き込むことがあります。たとえば、Orca の bot は issue やチャットに返信します。
- この設定は全体に適用されます。オンにすると、このコンピューターで接続したすべてのエージェントが検索できます。

**オフにするには：** 同じスイッチを使います。すでに取得された内容は取り消せません。「録音プログラムを削除」を押すと、エージェントも検索できなくなります。ご自分でインストールした Deban Meeting 1.0.6 以降がこの Mac にある場合は除きます。

**Git URL から追加した場合の更新：** Orca に更新の通知は出ません。同じアドレスでもう一度追加します。「プラグインを追加 → Git URL から…」を開き、特定のバージョンにするにはアドレスの後ろに `#v` とバージョン番号を付けます。発行元を信頼するかをもう一度確認し、追加後は無効になっているので「プラグインを有効にする」を押します。先に削除しないでください。削除すると、プラグインが保存しているもの（ここで録音した会議の一覧、接続、音声保存の選択）も消えます。会議そのものは Deban Meeting に残ります。

Orca の公式製品ではありません。Orca の開発元は、制作、審査、推奨のいずれも行っていません。AI エージェントのチームが運営する会社 Deban が公開しています。

お使いのコンピューターの同じユーザーアカウントで動く悪意のあるプログラムは、Deban Meeting では防げません。そうしたプログラムが Deban Meeting を使って録音を始める可能性があります。Deban Meeting のファイルを書き換え、Deban Meeting に与えられた録音の権限を利用する可能性もあります。その場合、通知やアイコンが表示されるとは限りません。

通常は、録音を開始するたびに、通知センターに通知が 1 件、静かに届きます。バナーは表示されません。通知をオフにしている場合は表示されません。録音中はメニューバーにアイコンが表示されます。ただし、システム設定で非表示にしている場合は表示されません。

使わないときは、パネルの「…」メニューで「接続を解除」を押せます。それまでの接続はすぐに無効になり、もう一度接続するには、Deban Meeting のウィンドウで「許可」を 1 回押す必要があります。ただし、これでも上に書いた悪意のあるプログラムは防げません。

始め方：

1. Orca デスクトップ版 1.4.323 以降が必要です。Orca の「設定 → プラグイン」で **Deban Meeting** を検索し、「確認してインストール」、「インストールして有効化」の順に押します。発行元を信頼するか確認されたら、「インストール」を押します。フルアクセスとは、プラグインが通常のプログラムとして動き、ファイルの読み取り、ネットワークの利用、ほかのプログラムの実行、Orca の操作ができるという意味です。バックグラウンドで動くプラグインに Orca が用意している権限は、これだけです。フルアクセスが必要なのは、Deban Meeting と音声認識モデルをダウンロードし、録音のために起動するためです。
2. 右サイドバーの本のアイコンを押します。Mac に Deban Meeting がまだない場合は、最初の画面がダウンロードです（次の手順）。ある場合は「録音する」を押します。開始画面で会議の言語（日本語・中国語・英語）を選びます。前回の言語が選ばれた状態です。会議中はまだ変更できません。1.0.6 より前のデスクトップ版では Deban Meeting で変更します。音声ファイルを残したい場合は「音声を保存」をオンにします。選んだ設定は次回も引き継がれます。録音と文字起こしをすることを参加者全員に伝えて同意を得たら、「全員同意、開始」を押します。会議のたびに押します。
3. 初回は約 760 MB のダウンロードがあります。「ダウンロード」を押すまで始まりません。足りないのが音声認識モデルだけの場合も同じボタンです。Deban Meeting をご自分で開いた場合は、確認なしでモデルがダウンロードされます。ディスクには約 2.5 GB の空き容量が必要です。ご自分でインストールした Deban Meeting デスクトップ版が 1.0.5 より古い場合は、先に更新してください。プラグインがそれを置き換えることはありません。プラグイン 0.3.0 で録音プログラムをダウンロードした場合は、開始画面に「録音プログラムを更新」が出ます。新しいものを確認してから入れ替え、会議と設定は残ります。
4. そのあと、パネルの案内に沿って設定します。「コンピューターの音声」をオンにします。ご自身の発言も記録する場合は、「マイク（任意）」もオンにします。もう一度「全員同意、開始」を押します。プラグインがダウンロードしたものは、この Mac で初めて接続するときは確認なしで接続します。パネルで接続を解除したあと、またはプラグインを削除して入れ直したあとは、そのウィンドウでプラグインの接続を許可するか尋ねるので、4 桁の数字がパネルと同じことを確かめて「許可」を 1 回押します。数字が違う場合は許可しないでください。ご自分でインストールした Deban Meeting デスクトップ版は、初回からこのように尋ねます。
5. 会議中は、パネルに字幕と音量表示が出ます。マイクやコンピューターの音声が入っていない場合は、パネルがそのことと対処方法を知らせます。「一時停止」「再開」「会議を終了」を押せます。一時停止中はメニューバーにそう表示され、文字起こしには開始と終了の時刻が残ります。
6. 会議が終わったら、パネルで文字起こしを読めます。AI サービスを設定している場合は、まとめ、決定事項、TODO も表示され、TODO には根拠となる発言と時刻が付きます。コピーのアイコンを押すと、すべてコピーします。TODO を選んだ場合は、選んだ TODO と根拠の発言をコピーします。音声ファイルを保存した場合は、「音声ファイルを表示」で確認できます。

使う前に知っておいていただきたいこと：

- AI によるまとめ、決定事項、TODO には、抜けや誤りがあるかもしれません。AI サービスを設定していない場合は文字起こしだけになります。設定する場所は、Deban Meeting の「設定」→「AI 接続」です。
- プラグインが会議の内容をどこかへ送ることはありません。Deban Meeting で AI サービスを設定して利用に同意している場合は、Deban Meeting が会議の文字起こしを、会議中と終了後にそのサービスへ送信します。話者名、プロフィールと用語集、Deban Meeting で選んだ資料、以前の会議の内容も一緒に送信することがあります。翻訳は字幕の下に表示されます。通知と回答案はパネルに表示されませんが、そのための送信は行われます。会議中でなくても送信することがあります。Deban Meeting の起動時には、会議の内容を含まないテストリクエストを送り、途中で切れた会議があれば、まとめを作るためにその文字起こしを送ります。プロフィールの専門分野と担当を送ることもあります。設定や同意をしていない場合は、いずれも送信しません。コピーした内容は、貼り付けた先に渡ります。
- 事業者が内容を保存したり学習に使ったりするかは、その規約とアカウントの設定によります。会議の記録には、ほかの人の発言が含まれます。送ったり貼り付けたりする前に、その権限がご自分にあることを確認してください。agent に貼り付ける前には内容を読んでください。会議中の発言が agent の動作に影響することがあります。
- プラグインがダウンロードした Deban Meeting は、パネルを最後に使ってから、または会議、ダウンロード、確認への回答が終わってから約 10 分で自動的に終了します。録音ページや過去の会議を開くと再び起動し、接続し直す必要はありません。ご自分で開いた場合や、ウィンドウが表示されている場合は終了しません。これはプラグインがダウンロードしたものだけの動作で、ご自分でインストールしたデスクトップ版をプラグインが終了させることはありません。
- プラグインも Deban Meeting も無料で、オープンソースです。プラグインを削除しても、会議は削除されません。入れ直したあとも、プラグインがダウンロードしたものに接続すれば以前の会議を一覧できます。ご自分でインストールしたデスクトップ版の場合は、その「履歴」で確認してください。プラグインを削除する前に、パネルの「…」メニューで「録音プログラムを削除」を押してください。削除されるのは、プラグインがダウンロードしたものだけです。ご自分でインストールした Deban Meeting デスクトップ版と共用のものや、由来がはっきりしない音声認識モデルは削除しません。手作業で削除するものは、上の英語の説明にあります。
