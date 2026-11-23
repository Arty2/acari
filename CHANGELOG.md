# Changelog

What Acari (/tick until 0.4.0) gained, newest first, in a few words each. One section per minor
version, headed by the last version it shipped as: a patch rewrites its minor's
heading to the new number and adds its lines there, never a section of its own.
Features only — not fixes, not why, not how; that is the README's. Three lines
to a release, six at the very most. Plain text and `code` spans only.

## 0.7.4 — 2026-11-23

- Remote control across networks, through a relay once set up; a remote pad is a timer of its own until a kiosk answers.
- A Share window: size, parts shown, theme and the link in one, with Open, Apply and Share.
- The tab's title shows the time, `Paused` or overtime, and whether it is the timer or a remote.
- With a second screen, `kiosk` fills it with the timer and opens a remote pad on this one.

## 0.6.0 — 2026-11-21

- Remote pad: tap `Connected` to list each kiosk and remote by address, and those just gone; tap one to flash its screen.
- The kiosk is locked while a remote is connected; `Esc` or a tap 5 times in a row unlocks it.

## 0.5.0 — 2026-11-21

- A session in the queue can have its own warnings: in the queue window, or written `Talk>45!5,1`.
- How late or early the queue runs, `+3 min late`, in the top line and on the remote pad.
- A Display window (`D`): the size of the time, and which parts around it show.
- `overlay=1` for a live stream: no background, over the video.

## 0.4.5 — 2026-11-21

- Renamed Acari, the successor to /tick. Installs as an app, and opens offline once visited.
- Several remotes and several kiosks on one timer; extra kiosks are read only, and one takes over if the first is lost.
- QR codes and menu icons drawn by the app itself, offline; PeerJS ships with it. Share opens the share window.
- Link settings follow `#`, so they are never sent to the server. Queues are written `Talk>25|Wrap>[14:30]`.
- Remote pad: a framed preview of the kiosk in its theme, beside the buttons on wide screens; Timer, Theme and Queue.
- A target time is the current session's length, `14:30`, in the queue window. Messages stay until hidden.

## 0.3.6 — 2026-11-14

- Live at acari.vercel.app, where a link with settings opens the timer as set.
- The first warning comes 5 minutes before the end of sessions longer than 10 minutes.
- A larger counter that fits any screen, with the version number above it.
- A remote that turns the timer into a kiosk: messages, Black, Prev and Next, codes typed by hand.
- The remote keeps time if the kiosk drops, and a lost kiosk can be replaced.
- Queues written with `|`, and `@14:30` to count down to a time of day.

## 0.2.0 — 2026-11-14

- A named session queue that loads and starts the next slot when time runs out.
- Countdown to a wall-clock time, and a clock mode that keeps the timer running behind it.
- A remote control pad for another tab or device, with operator messages.
- Two warning thresholds, five editable presets, kiosk mode and share links.
- Works offline from a single file, in dark and light.

## 0.1.0 — 2023-03-24

- A shortcut-first countdown timer for streams and webinars, in one HTML file.
