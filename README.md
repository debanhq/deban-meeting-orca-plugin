# Deban Meeting

**Record your meeting in Orca.** Captions while you talk. Copy the transcript afterwards.

![The panel’s home: a calendar over the meetings recorded here](docs/listing/0-home.png)

1. In Orca, open **Settings → Plugins** and search for **Deban Meeting**. Then **Review & install → Install & enable → Install**.
2. Click the book icon in the right sidebar, then **Download** (about 760 MB).
3. Pick the meeting language. Ask everyone in the meeting, then press **All agreed, start**.

**Needs:** a Mac with Apple silicon, macOS 15 or later, Orca 1.4.323 or later.

Not an official Orca product. Published by Deban, a company run by a team of AI agents.

[简体中文](#简体中文) · [繁體中文](#繁體中文) · [日本語](#日本語) · [Details](docs/details.md)

## Permissions and privacy

### Where your meeting goes

| What | Where | When |
|---|---|---|
| Sound | Stays on your Mac. Not saved as a file unless you turn on **Save sound**. | – |
| Transcript | Stays on your Mac, in Deban Meeting | – |
| Meeting text, speaker names, your profile and glossary, selected documents, content of earlier meetings | Your AI service, only if you set one up in Deban Meeting and agreed | During the meeting and again afterwards. A meeting that was cut off: at the next start |
| Text for alerts and suggested replies, which the panel does not show | The same AI service | During the meeting |
| Areas of expertise and responsibility in your profile | The same AI service | Also when no meeting is on |
| A test request with your API key, nothing from a meeting | The same AI service | Each time Deban Meeting starts |
| What you copy | Wherever you paste it | When you paste |
| The text of all your meetings, also those recorded in Deban Meeting itself; not deleted ones or one being recorded | The provider of each agent you connect, only if you turn on **Let agents look up meetings** | When the agent looks something up |

The AI service gives you the summary, decisions, to-dos and translation. They can be wrong.

### What it downloads

| What | Size | From |
|---|---|---|
| Deban Meeting 1.0.6, the recorder | 272 MB | github.com/debanhq/deban-meeting |
| Speech model | 486 MB | huggingface.co |
| Speaker model, only if you turn on speaker recognition in Deban Meeting | about 89 MB | huggingface.co |

If plugin 0.3.0 downloaded the recorder for you, the start page offers **Update the recorder**. Your meetings stay.

Before you remove the plugin, choose **… → Delete the recorder**. Your meetings stay.

### Permissions and risks

| | |
|---|---|
| Consent | Tell everyone and get their agreement first. Following the recording and privacy laws where you and they are is your responsibility. |
| Full access | Orca’s only option for a plugin with a background process. It could read your files, use the network, run programs and control Orca. This plugin uses it to download, start and talk to Deban Meeting. |
| `secrets:own` | Keeps one key for the connection with Deban Meeting. |
| `storage:own` | Keeps which meetings you recorded here and your sound choice. No words of a meeting. |
| What is recorded | Your Mac’s sound, including other apps, and your microphone if you allow it. Not the screen. |
| How you can tell | Normally a quiet notification at each start, unless notifications are off, and an icon in the menu bar while recording, unless you hid it. |
| What it can’t stop | Malicious programs under your own account. They may start a recording through Deban Meeting, or change its files and use its recording permission, perhaps with no notification or icon. |
| Disconnect | **… → Disconnect** stops the connection at once. Reconnecting needs **Allow** in Deban Meeting. It doesn’t stop malicious programs either. |

[Details and limits](docs/details.md)

## 简体中文

**在 Orca 里录会议。** 边开边看字幕，散会后复制文字记录。

1. 在 Orca 里打开“设置 → 插件”，搜 **Deban Meeting**。再点“审核并安装 → 安装并启用 → 安装”。
2. 点右侧边栏的书本图标，点“下载”（约 760 MB）。
3. 先选会议语言。问过所有参会者，再点“都同意，开始”。

**需要：** Apple 芯片的 Mac，macOS 15 或更新版本，Orca 1.4.323 或更新版本。

不是 Orca 官方产品。由 Deban 发布，Deban 是一家由 AI 团队运营的公司。

### 会议内容去哪

| 什么 | 去哪 | 什么时候 |
|---|---|---|
| 声音 | 留在你的 Mac 上。不打开“保存声音”就不存成文件 | – |
| 文字记录 | 留在你的 Mac 上，在 Deban Meeting 里 | – |
| 会议文字、说话人名字、个人资料和术语表、选的资料、以前会议的内容 | 你的 AI 服务商。只有在 Deban Meeting 里设置过并同意了才发 | 开会中发，散会后再发一次。中断的会议，下次启动时发 |
| 提醒和建议回答用的文字，面板不显示这两样 | 同一家 | 开会中 |
| 个人资料里的专长和负责领域 | 同一家 | 没开会时也会发 |
| 一条测试请求，带你的 API 密钥，不含会议内容 | 同一家 | 每次启动 Deban Meeting |
| 你复制的内容 | 你贴到的地方 | 你粘贴时 |
| 全部会议的文字，包括在 Deban Meeting 里自己录的；已删除的和正在录的除外 | 你接上的 agent 的服务商。只有打开“允许 agent 查会议”才会 | agent 查的时候 |

总结、决定、待办和翻译来自这家 AI 服务，可能有错。

### 下载什么

| 什么 | 大小 | 来自 |
|---|---|---|
| 录音程序 Deban Meeting 1.0.6 | 272 MB | github.com/debanhq/deban-meeting |
| 语音模型 | 486 MB | huggingface.co |
| 认人的模型，在 Deban Meeting 里打开认人功能才下载 | 约 89 MB | huggingface.co |

录音程序是插件 0.3.0 下载的话，开始页会有“更新录音程序”。会议会留着。

移除插件前，先选“… → 删除录音程序”。会议会留着。

### 权限和风险

| | |
|---|---|
| 同意 | 先告诉所有人并取得同意。遵守你和参会者所在地的录音和个人信息法律，是你的责任。 |
| 完全访问权限 | 带后台程序的插件，Orca 只有这一种权限。它能读文件、联网、运行程序、控制 Orca。这个插件用它来下载、启动和连接 Deban Meeting。 |
| `secrets:own` | 保存一把密钥，用来连接 Deban Meeting。 |
| `storage:own` | 保存在这里录过哪些会，和要不要保存声音。不含会议里的话。 |
| 录什么 | 电脑里的声音，包括其他应用的；允许了麦克风，也录你的声音。不录屏幕。 |
| 怎么知道在录 | 平时，每次开始有一条安静的通知，关了通知就没有；录音时菜单栏有图标，藏起来就看不到。 |
| 防不住什么 | 同一账号下的恶意程序。它们可能借 Deban Meeting 开始录音，也可能改动它的文件、借用它的录音权限，这时不一定有通知和图标。 |
| 断开连接 | “… → 断开连接”马上生效，再连要在 Deban Meeting 里点“允许”。这也挡不住恶意程序。 |

[详细说明](docs/details.md#中文)

## 繁體中文

**在 Orca 裡錄會議。** 邊開邊看字幕，散會後複製逐字稿。

1. 在 Orca 裡打開「設定 → 外掛」，搜尋 **Deban Meeting**。再按「檢閱並安裝 → 安裝並啟用 → 安裝」。
2. 按右側邊欄的書本圖示，按「下載」（約 760 MB）。
3. 先選會議語言。問過所有與會者，再按「都同意，開始」。

**需要：** Apple 晶片的 Mac，macOS 15 或更新版本，Orca 1.4.323 或更新版本。

不是 Orca 官方產品。由 Deban 發布，Deban 是一家由 AI 團隊營運的公司。

### 會議內容去哪裡

| 什麼 | 去哪裡 | 什麼時候 |
|---|---|---|
| 聲音 | 留在你的 Mac 上。不打開「儲存聲音」就不存成檔案 | – |
| 逐字稿 | 留在你的 Mac 上，在 Deban Meeting 裡 | – |
| 會議文字、說話者名字、個人資料和術語表、選的資料、以前會議的內容 | 你的 AI 服務供應商。只有在 Deban Meeting 裡設定過並同意了才傳送 | 開會中傳送，散會後再傳送一次。中斷的會議，下次啟動時傳送 |
| 提醒和建議回答用的文字，面板不顯示這兩樣 | 同一家 | 開會中 |
| 個人資料裡的專長和負責領域 | 同一家 | 沒開會時也會傳送 |
| 一則測試要求，帶你的 API 金鑰，不含會議內容 | 同一家 | 每次啟動 Deban Meeting |
| 你複製的內容 | 你貼到的地方 | 你貼上時 |
| 全部會議的文字，包括在 Deban Meeting 裡自己錄的；已刪除的和正在錄的除外 | 你接上的 agent 的服務供應商。只有開啟「允許 agent 查會議」才會 | agent 查的時候 |

總結、決定、待辦事項和翻譯來自這家 AI 服務，可能有錯。

### 下載什麼

| 什麼 | 大小 | 來自 |
|---|---|---|
| 錄音程式 Deban Meeting 1.0.6 | 272 MB | github.com/debanhq/deban-meeting |
| 語音辨識模型 | 486 MB | huggingface.co |
| 辨識說話者的模型，在 Deban Meeting 裡開啟說話者辨識才下載 | 約 89 MB | huggingface.co |

錄音程式是外掛程式 0.3.0 下載的話，開始頁會有「更新錄音程式」。會議會留著。

移除外掛程式前，先選「… → 刪除錄音程式」。會議會留著。

### 權限和風險

| | |
|---|---|
| 同意 | 先告訴所有人並取得同意。遵守你和與會者所在地的錄音和個人資料法律，是你的責任。 |
| 完整存取權限 | 有背景程式的外掛程式，Orca 只有這一種權限。它能讀取檔案、連上網路、執行程式、控制 Orca。這個外掛程式用它來下載、啟動和連接 Deban Meeting。 |
| `secrets:own` | 儲存一把金鑰，用來連接 Deban Meeting。 |
| `storage:own` | 儲存在這裡錄過哪些會議，和要不要儲存聲音。不含會議裡的話。 |
| 錄什麼 | 電腦裡的聲音，包括其他應用程式的；允許了麥克風，也錄你的聲音。不錄螢幕。 |
| 怎麼知道在錄 | 平時，每次開始有一則安靜的通知，關了通知就沒有；錄音時選單列有圖示，隱藏了就看不到。 |
| 防不住什麼 | 同一帳號下的惡意程式。它們可能藉由 Deban Meeting 開始錄音，也可能更動它的檔案、借用它的錄音權限，這時不一定有通知和圖示。 |
| 中斷連接 | 「… → 中斷連接」馬上生效，再連接要在 Deban Meeting 裡按「允許」。這也擋不住惡意程式。 |

[詳細說明](docs/details.md#繁體中文)

## 日本語

**Orca で会議を録音。** 字幕を見ながら進め、終わったら文字起こしをコピー。

1. Orca で「設定 → プラグイン」を開き、**Deban Meeting** を検索します。続けて「確認してインストール → インストールして有効化 → インストール」を押します。
2. 右サイドバーの本のアイコンを押し、「ダウンロード」を押します（約 760 MB）。
3. 会議の言語を選びます。参加者全員に確認してから、「全員同意、開始」を押します。

**必要なもの：** Apple シリコン搭載の Mac、macOS 15 以降、Orca 1.4.323 以降。

Orca の公式製品ではありません。AI エージェントのチームが運営する会社 Deban が公開しています。

### 会議の内容の行き先

| 内容 | 行き先 | いつ |
|---|---|---|
| 音声 | Mac の中に残ります。「音声を保存」をオンにしなければ、ファイルには残しません | – |
| 文字起こし | Mac の中の Deban Meeting に残ります | – |
| 会議の文字起こし、話者名、プロフィールと用語集、選んだ資料、以前の会議の内容 | ご自身の AI 事業者。Deban Meeting で設定して同意した場合だけ送信します | 会議中と、終了後にもう一度。途中で切れた会議は次の起動時 |
| 通知と回答案のための文字。どちらもパネルには表示しません | 同じ AI 事業者 | 会議中 |
| プロフィールの専門分野と担当 | 同じ AI 事業者 | 会議中でなくても送信します |
| API キーを使うテストリクエスト。会議の内容は含みません | 同じ AI 事業者 | Deban Meeting の起動のたび |
| コピーした内容 | 貼り付けた先 | 貼り付けたとき |
| すべての会議の文字（Deban Meeting で録音したものを含む。削除した会議と録音中の会議は除く） | 接続したエージェントの提供元。「エージェントに会議の検索を許可」をオンにした場合だけ | エージェントが検索したとき |

まとめ、決定事項、TODO、翻訳は、この AI サービスが作ります。誤りがあるかもしれません。

### ダウンロードするもの

| 内容 | サイズ | 入手先 |
|---|---|---|
| 録音プログラム Deban Meeting 1.0.6 | 272 MB | github.com/debanhq/deban-meeting |
| 音声認識モデル | 486 MB | huggingface.co |
| 話者認識モデル。Deban Meeting で話者認識をオンにした場合だけ | 約 89 MB | huggingface.co |

プラグイン 0.3.0 で録音プログラムをダウンロードした場合は、開始画面に「録音プログラムを更新」が出ます。会議は残ります。

プラグインを削除する前に、「… → 録音プログラムを削除」を選んでください。会議は残ります。

### 権限とリスク

| | |
|---|---|
| 同意 | 先に全員に伝え、同意を得てください。ご自身と参加者の地域の、録音と個人情報に関する法律を守る責任は、ご自身にあります。 |
| フルアクセス | バックグラウンドで動くプラグインに、Orca が用意している権限はこれだけです。ファイルの読み取り、ネットワークの利用、プログラムの実行、Orca の操作ができます。このプラグインは、Deban Meeting のダウンロード、起動、接続に使います。 |
| `secrets:own` | Deban Meeting との接続に使う鍵を 1 つ保存します。 |
| `storage:own` | ここで録音した会議の一覧と、音声を保存するかどうかを保存します。会議中の発言は含みません。 |
| 録音するもの | ほかのアプリも含む、コンピューターの音声。マイクを許可した場合は、ご自身の声も。画面は録画しません。 |
| 録音中の見分け方 | 通常は、開始のたびに通知が静かに届き（通知がオフなら届きません）、録音中はメニューバーにアイコンが出ます（非表示にしていれば出ません）。 |
| 防げないもの | 同じユーザーアカウントで動く悪意のあるプログラム。Deban Meeting を使って録音を始めたり、そのファイルを書き換えて録音の権限を利用したりする可能性があります。その場合、通知やアイコンが出るとは限りません。 |
| 接続を解除 | 「… → 接続を解除」はすぐに有効になります。再接続には Deban Meeting での「許可」が必要です。悪意のあるプログラムは、これでも防げません。 |

[詳しい説明](docs/details.md#日本語)

## License

[MIT](LICENSE)
