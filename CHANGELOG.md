# Changelog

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
