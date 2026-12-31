# Changelog

## 0.4.1

- **The plugin now downloads Deban Meeting 1.0.7.** If the plugin downloaded an older one for you, the start
  page offers to update it; your meetings and settings stay. With 1.0.7, naming a speaker stays in that meeting,
  and the app’s window no longer changes language during a meeting.
- **A correction about letting agents look up meetings:** the 0.4.0 notes said the switch and the commands
  would be in the panel with Deban Meeting 1.0.7. They are not: both are in Deban Meeting’s settings. Mac only.
- **A meeting deleted in Deban Meeting leaves the calendar,** with the copy the plugin downloaded. It stays
  listed with a desktop app you installed yourself, and if that copy had not listed it before it was deleted.

## 0.4.0

- **A calendar on the home page:** the meetings you recorded from the panel by day, with a dot under each day
  that has one, a week at a time or the whole month. It shows the newest 100. To show their names, the panel
  may start the Deban Meeting it downloaded; nothing is recorded.
- **Let agents look up meetings,** off until you turn it on. Under **…** in the panel, its page opens Deban
  Meeting, where the switch and the commands are in Settings. (Corrected in 0.4.1.)
- **Updating and deleting the recorder** work while an agent has the program for looking up meetings open.
- Where the recorder can’t be updated because you opened it yourself, the panel now says to quit it first.

## 0.3.2

- The description in Orca’s plugin list is now also in Chinese and Japanese. Nothing else changed.

## 0.3.1

- **Pick the meeting language** on the start page: Japanese, Chinese or English. This needs Deban Meeting
  1.0.6 or later; with an earlier desktop app, change it in that app. It can’t be changed during a meeting yet.
- **The plugin now downloads Deban Meeting 1.0.6.** If 0.3.0 downloaded 1.0.5 for you, the start page offers
  to update it. The old one stays until the new one has been checked; your meetings and settings stay. A
  desktop app you installed yourself is not replaced.

## 0.3.0

**Record a meeting from Orca.** The panel records your meeting with Deban Meeting on your Mac and shows
live captions. Afterwards you can read and copy the transcript and, if you have set up an AI service in
Deban Meeting, a summary, decisions and to-dos. It needs an Apple silicon Mac with macOS 15 or later, and
Deban Meeting 1.0.5 or later. Speech becomes text on your Mac. With an AI service set up and agreed to in
Deban Meeting, that app sends meeting text to it, during and after the meeting.

- **Everyone agrees, then you start:** asked for every meeting. Pause, resume and end are on the same page,
  and the panel says when your microphone or the computer's sound is not coming in.
- **Saving the sound is your choice.** A switch on the start page, off on a new installation, also keeps a
  sound file of the meeting, and a button afterwards shows it in Finder. With the switch off, only the text
  is kept.
- **Pauses are marked**, with their times, in the captions and in what you copy.
- **One click copies everything,** or only the to-dos you select, with the words behind them.
- **Earlier meetings** recorded from the panel can be opened and read again. Removing the plugin does not
  delete them.
- **English, Japanese, Simplified and Traditional Chinese**, following Orca's language.

**Removed:** opening meeting files, and handing a meeting to an agent.

**Permissions.** The plugin no longer asks to read or change your workspaces or to start agents. It still
asks for full access, to download Deban Meeting and its speech model and to start it for recording.
