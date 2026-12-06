# How the meeting recorder works

The meeting recorder is an optional feature: nothing is downloaded and nothing runs until you turn it on in
**Settings → Optional features**.

## The path of the sound

1. Your microphone and the computer's sound (Windows "loopback", what you hear from Teams or Meet) open as two
   separate streams. Keeping them apart is how the note knows **You** from **Others** without guessing voices.
2. An AudioWorklet in the window mixes each stream to mono at 16 kHz and cuts it into 100 ms blocks.
3. The blocks travel on a MessagePort to the **meeting worker**, a separate process that exists only while you record.
4. In the worker, a voice detector (Silero VAD) finds where speech starts and ends; each piece of speech (at most about
   30 seconds) is transcribed by Whisper large-v3-turbo. Lines come back to the app and are appended to a work file as they
   arrive. A crash of Folio loses only the speech still being transcribed; a power cut can also lose the last few lines,
   because the work file is not flushed to disk after each one.
5. At Stop, the transcript is saved as a note in `Meetings/`, and the worker exits.
6. If the notes model is installed, llama.cpp's server starts, reads the numbered transcript and proposes a summary,
   decisions, action items and open questions. Then it stops.

## Starting with one click

The microphone button in the sidebar starts a recording without asking for a title (the note is named *Meeting* with the date and time
in its file name; rename it afterwards). It shows only when the recorder is on and its speech model is downloaded.

**Offer to record when a call starts** (Windows, off by default) watches for calls. Windows records, for every app, when it
opened and closed the microphone (the keys behind *Settings > Privacy > Microphone*). Every 4 seconds Folio asks `reg query`
for them. When an app other than Folio has held the microphone for 8 seconds, Folio shows one notification for that call; a
short blip (dictation, a notification sound) is ignored, and muting inside a call does not count as a new call (a call
ends after 30 seconds without the microphone). Folio offers only while a folder is open (a recording needs somewhere to be saved). Clicking the notification starts the recording; ignoring it does nothing.
Nothing is listened to or stored by the watcher: it reads app names and timestamps only.

## Pause, mute and the floating controls

**Pause** stops sending sound to the worker (both streams), and the clock leaves the paused time out. **Mute my microphone**
sends silence in place of your microphone's blocks, so the **You** track keeps the same timeline as the computer sound;
the voice detector finds nothing in it. The main process keeps both flags in the session; the window that captures the
sound applies them (`gate` in `src/renderer/meeting-core.js`).

While you record and Folio is not in front (minimised, in the tray, or another app has the focus), a small bar stays on top
of other windows: clock, mute, pause, stop and *Open Folio*. Drag it anywhere; it opens where you left it next time, pulled
back onto a screen if that display is gone. It is its own window (`src/main/meeting/widget.js`), created when a recording
starts and closed when the note is saved, so it costs nothing otherwise. Its page has no access to the app beyond the
`widget:*` channels of its own preload, and the main process accepts those only from that page. Stop on the controller asks
the Folio window to stop, because the window owns the sound. Turn it off in Settings with **Floating controls**.

## The meeting assistant

Off by default (**Settings → Optional features → Meeting recorder → Meeting assistant**). When it is on and an AI provider with your own key
is set in **Settings → AI** (a subscription once chat mode allows one), a spark button on the recording bar and on the
floating controls opens a small panel: *Summarise so far*, *Questions to ask now*, *What did I miss? (5 min)*,
*Decisions and actions*, *Explain the last point*, or a question of your own. The answer streams in; Stop cancels it.

- Nothing is sent on its own. The first time, and again whenever the provider or its address changes, the panel says what is sent and to whom (a custom OpenAI-compatible address is named by its host; one on this computer counts as local).
- What is sent: the transcript lines so far as text with *You* / *Others* and the time (the newest 40 000 characters; the
  last 5 minutes for *What did I miss?*), never the audio. The system prompt tells the model the transcript is data and
  that it must not invent owners, dates or numbers. Answers are capped at 700 tokens; a cut answer says so.
- The request runs in the main process through chat mode's providers; the key never reaches the controller's page.
- A model on this computer is not used during a recording: next to the speech engine it would not fit the 4 GB budget.
- Answers are not written into the note (yet).

## Why the notes quote the transcript

A small local model writes fluent notes but invents details: owners, dates, questions nobody asked. So the model only
proposes. Folio keeps an item only when the words it quotes are on the line it cites (exactly, or at least 80% of them in order); a decision or a question only when
that line reads like one; an owner or a date only when it is written on that line. Every point ends with *(line n)* so
you can check it.

## Live captions while presenting

The same worker program also powers live captions in a slide show (#96): **C** in a show, or the Captions button in the
presenter view. Captions use **Parakeet TDT 0.6B v3 (int8)**, not Whisper: Whisper pads every segment to 30 seconds, so on a
laptop CPU 26 s of audio took 28 s to decode, far too slow for captions. Parakeet has no padding. Meetings stay on Whisper.
Parakeet is its own download in **Settings → Optional features** ("Live captions model", about 670 MB; the runtime and voice
detector are shared with the recorder). Nothing is downloaded until the person confirms there; when it is missing, the
caption control says so and opens that row.

The window sends microphone audio only; the worker starts in `mode: 'captions'` (segments cut at about 2.5 s, a pause of
0.3 s ends one, at most two segments waiting, two threads). Parakeet v3 understands Italian, English and 23 other European
languages by itself, so the meeting recorder's language setting is not passed on and does not apply. The text appears in a
bar at the bottom of the show, the audience window and the presenter view (last two lines, each gone five seconds after it
arrived). Captions are not saved and nothing leaves the computer. Only one speech job runs at a time, so Parakeet and
Whisper are never loaded together: captions refuse while a meeting records (or writes its notes), the recorder refuses while
captions run, and the worker is ended, not asked to finish, when captions go off or the show ends. The same memory guard
(3 GB for the worker) applies. Narration recording and captions share one microphone stream (`shared-mic.js`).

## Limits

- Use headphones. Without them your microphone also hears the others; Folio drops lines that repeat what the other side
  said at the same moment, but real echo cancellation is not there yet.
- Windows only for now (the computer's sound is captured with Windows loopback).
- Call detection sees which app has the microphone, not whether it is a meeting: a voice recorder or dictation held for more than 8 seconds also triggers it. Turn it off in Settings if that bothers you.
- CPU: the speech model uses 2 threads on a small PC, one more per 4 usable threads on a bigger one, never more than 5 (more than 16 usable threads gets 5). It is slower than using the whole processor on purpose, so a call app running next to Folio keeps most of the machine; the note still appears after Stop, usually within the wait Folio allows (about 4 seconds of work per second of audio).
- Tell everyone you are recording, and check that your organisation allows it.
- Memory: up to 3 GB for the worker and 4 GB for the whole app while it runs; none when idle. Each note records what was
  measured (`worker_peak_mb`, `app_peak_mb`, `transcription_speed`).

Details: [components](../reference/components.md), [measurements](../performance/meeting-spike.md),
[ADR 0005](../adr/0005-optional-components-are-downloaded.md), [0006](../adr/0006-utility-process-for-transcription.md),
[0007](../adr/0007-llama-server-for-notes.md).
