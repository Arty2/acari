# Acari

**Acari** is a countdown timer that runs in a web browser. People use it to keep time at talks, live streams, meetings and shows. It came after an older timer called [/tick](https://heracl.es/tick). Acari needs nothing but a browser. It can be installed like an app. After it has been opened once, it works without an internet connection.

- Live version: [acari.vercel.app](https://acari.vercel.app)
- Source code: [github.com/Arty2/acari](https://github.com/Arty2/acari)
- The older timer, /tick: [heracl.es/tick](https://heracl.es/tick)

![Acari showing 09:53 left in a keynote, with a break and a Q&A session waiting next](./screenshots/ticker-screenshot_01.png)

---

## Starting

Open [acari.vercel.app](https://acari.vercel.app) in a browser. Nothing else is needed.

- To keep Acari on a device, choose **install** in the menu. See [Installing and working offline](#installing-and-working-offline).
- To host a copy, put the files of the `app` folder on any web server. There is nothing to build.

---

## Features

- It counts down from any length between 1 and 999 minutes.
- When the time runs out, the numbers turn red and count up. This is called **overtime**.
- It has a **queue**. A queue is a list of sessions. Each session has a name and a length. When one session ends, the next one starts by itself.
- It can count down to a time of day, such as 14:30.
- It has a **clock mode**. Clock mode shows the time of day while the timer keeps running.
- A phone or another computer can control it. This is called **remote control**. Several remotes can control one timer, and one timer can show on several screens.
- It changes colour at two warning points before the end.
- It can ring a bell. The program makes the sound itself. It does not play a recording.
- It has five **presets**. A preset is a saved length that loads with one click.
- It has a **kiosk mode**. Kiosk mode hides everything except the time.
- It can make a link that opens the same timer on another device.
- It can be installed, and it works offline.
- It has a dark theme and a light theme.
- The time can be made larger or smaller, and the parts around it hidden. See [Share](#share).
- It can be put over a live stream, with no background. See [Over a live stream](#over-a-live-stream).

![The same timer in the light theme](./screenshots/ticker-screenshot_02.png)

---

## Screen layout

```
┌─────────────────────────────────────────────────────┐
│  00:00 (since start)    v0.5.0     HH:MM:SS (clock) │
│                                                     │
│              STATUS                                 │
│              25:00                                  │
│              Session name                           │
│              NEXT                                   │
│              ▶ 10:00  Talk                          │
│                                                     │
│  [?]                                          [⋮]   │
└─────────────────────────────────────────────────────┘
```

- The top left shows how long the session has been running. It is hidden in clock mode.
- The top middle shows the version number. It is hidden in kiosk mode. When a new version has downloaded and is waiting, it shows both, for example `v0.4.1 > 0.4.2`. The version fades out when the timer starts, and comes back when it is reset.
- In its place, while the timer runs and there is a queue, is how late or early the queue is running, for example `+3 MIN LATE`. See [Running late or early](#running-late-or-early). It is hidden in kiosk mode, in clock mode and in an overlay.
- The top right shows the time of day.
- The **?** button (bottom left) opens the manual.
- The **⋮** button (bottom right) opens the menu.
- The browser tab's title shows the time left, then **Timer** or **Remote**, then **Acari**: for example `24:58 · Timer · Acari`. It shows **Paused** while the timer is not running, and a `+` in overtime, as in `+01:23 · Remote · Acari`. So a tab or a window in the taskbar can be found and read at a glance.

---

## Controls

### Mouse and touch

| Action | What it does |
|---|---|
| Click or tap | Starts the timer. Another click pauses it. Another click starts it again. |
| Click or tap in overtime | Loads the next session in the queue. If the queue is empty, it resets the timer. |
| Tap the list under the timer | Opens the queue. |
| Double-click or double-tap | Turns kiosk mode on or off. |
| Mouse wheel, while running | Adds or takes away 1 minute. |
| Swipe up, down, left or right, while running | Adds 10 minutes, takes away 5, adds 1, or takes away 1. |

### Keyboard

| Key | What it does |
|---|---|
| `Space` | Starts or pauses the timer. In overtime, it loads the next session, or starts again. |
| `Enter` | Starts again from the beginning. |
| `0`–`9`, then `Enter` | Sets the length in minutes. For example, `2`, `5`, `Enter` sets 25 minutes. |
| `Ctrl+Enter` | Loads the next session now. It waits until it is started. |
| `↑` `↓` `←` `→` | Adds 10 minutes, takes away 5, adds 1, or takes away 1. |
| `Ctrl+↑`, `Ctrl+↓` | Loads the previous or the next preset. |
| `N` | Opens the queue. |
| `W` | Opens the warnings. |
| `D` | Opens the share window. |
| `Delete` or `Backspace` | Changes the name of the session. `Enter` saves it. |
| `` ` `` | Rings the bell. |
| `Insert` | Turns the bell at the end on or off. |
| `Page Up` | Turns kiosk mode on or off. |
| `Page Down` | Changes between the dark and the light theme. |
| `End` | Resets the timer. |
| `Home` | Opens or closes the manual. |
| `Tab` | Opens the menu. |
| `Escape` | Closes the menu or a window. If none is open, it does the first of these that applies: it lifts **Black**; it hides a message from a remote pad; it stops a countdown to a time of day; it leaves clock mode; it leaves kiosk mode. |

The keys do nothing to the timer while text is being typed into a box.

### Menu

The menu has these buttons:

- **Presets**: five saved lengths. See [Presets](#presets).
- **reset** starts the session again.
- **timer** turns clock mode on. The button shows what is on the screen, so it then reads **clock**. A click on **clock** shows the timer again.
- **start** starts the timer, and then reads **pause**. In overtime, **pause** does not work, so the time past the end keeps counting.
- **queue** opens the queue window.
- **prev** loads the session before. **next** loads the session after. They do not work when there is no such session.
- **theme** changes between the dark and the light theme.
- **black** covers the screen in its background colour, as **Black** on a remote pad does. In the light theme it reads **white**. It is lit while the screen is covered. When the screen is covered from this menu, the menu button stays above the cover, so the cover can be taken off the same way.
- **sound** turns the bell at the end on or off.
- **install** adds Acari to the device as an app.
- **share** opens the share window: how this screen shows the timer, and a link that sets it up elsewhere. See [Share](#share).
- **remote** starts remote control. See [Remote control](#remote-control).
- **kiosk** turns kiosk mode on.

In clock mode, **reset** and **start** do not work.

---

## Queue

The queue is a list of sessions. They run one after another. To open the queue window, press `N`, choose **queue** in the menu, or click the list under the timer.

- The first row is the **current session**. This is the session on the screen. It has a name, a length, and its own warnings.
- Under it are the **next sessions**. Each one has a name, a length, and its own warnings. See [Warnings for one session](#warnings-for-one-session).
- A length is a number of minutes, such as `25`. It can also be a time of day, such as `14:30`. Then the session counts down to that time. See [Target time](#target-time).
- The last row is empty and dimmed. Typing into it adds a session, and a new empty row appears under it. A name with no length gets 10 minutes. An empty row is left out.
- **×** removes a session. Dragging a row moves it. On a touch screen, a row is dragged by its handle **⠿**. A swipe anywhere else scrolls the list.
- A length that cannot be read is outlined in red. The window stays open until it is fixed.
- **Apply** keeps the changes. **Cancel** keeps everything as it was.
- Changing only the name of the current session does not change the time. A new length starts the count again.

When a session ends, the next one loads and starts by itself, and a short sound plays. The queue and the session name are saved in the browser. They are still there the next time Acari opens.

### Writing a queue

A queue can also be written as text, for example in a link or in the queue box of a remote pad. Sessions are separated by `|` (a vertical bar). Each session is a name, then `>`, then a length:

| Written | Meaning |
|---|---|
| `Talk>25` | A session called Talk, 25 minutes long |
| `Talk>25:00` | The same. The length is written in minutes and seconds. |
| `Wrap>[14:30]` | A session called Wrap that counts down to 14:30. This is the next 14:30, which may be tomorrow. |
| `25` | A 25-minute session with no name |
| `[14:30]` | A countdown to 14:30 with no name |
| `Talk>45!5,1` | A 45-minute session called Talk that warns 5 minutes and 1 minute before the end. See [Warnings for one session](#warnings-for-one-session). |

For example: `Break>5:00|Q&A>15|Wrap>[23:30]`.

- In text, a time of day goes in brackets, because `5:00` means five minutes. In the queue window, the brackets are not needed.
- Names can contain commas, colons and `@`. A `|` in a name is written `\|`.
- A session's own warnings follow a `!`, written as in the queue window but without spaces: `!5,1`, `!5`, `!,0:30`. Warnings that cannot be read are left out, and the session is kept.
- Lengths are whole minutes. `7:40` counts as 8 minutes.

The list under the timer shows the sessions like this:

```
        NEXT
  BREAK  ▶  05:00
    Q&A  ▶  15:00
   WRAP  ▶| 30:00 [23:30]
```

The triangles stand in one column in the middle of the screen. The names end at the triangles, and the times start from them. Only the next three sessions are listed. `…` under them means that there are more. A session that counts down to a time of day shows a triangle with a bar, the time left, and the time in brackets.

### Running late or early

When the first session starts, Acari works out when the whole queue should end: the current session, then every session after it. From then on, the top line says how far the queue is from that plan:

| Shown | Meaning |
|---|---|
| `+3 MIN LATE` (orange) | The queue will end at least 3 minutes after the plan |
| `−1 MIN EARLY` (green) | The queue will end at least 1 minute before the plan |
| (nothing) | Less than a minute either way |

It counts whole minutes, rounded down: 3 minutes and 50 seconds late shows `+3 MIN LATE`. A queue is never kept to the second, so less than a minute is not shown.

- Pausing, overtime, added minutes, and a loaded session waiting to be started make the queue later. Moving on to the next session before the time is up makes it earlier.
- Changing the queue, or the length of the current session, changes the plan too. So adding a session does not make the queue late. **Prev** does not change it either.
- A session that counts down to a time of day ends at that time. Sessions after it are planned from it, so time lost before it is made up there.
- It is shown only when there is a queue, or there were sessions before this one. It is hidden in kiosk mode and in an overlay, so the audience does not see it. A remote pad shows it in its top bar.
- **reset** and `End` drop the plan, and the next start makes a new one. `Enter` starts again at once, with a new plan.

---

## Target time

The timer can count down to a time of day. To do this, open the queue window. Write the time as the length of the current session, for example `14:30`. The time uses the 24-hour clock. `14.30` also works.

If the time has already passed today, the timer counts down to that time tomorrow. Emptying the length box stops the countdown, and the session gets back the length it had. Writing a number of minutes sets that length instead.

---

## Presets

The menu has five presets. A click on a preset loads its length. Holding a preset down, or right-clicking it, opens a box to change its name and length. An empty preset shows **+**. At first, the presets are 5, 10 and 25 minutes.

Holding down **reset** for about one second removes everything that Acari has saved: the presets, the queue, the settings and the session name.

---

## Warnings

The timer changes colour at two points before the end:

- At the **first warning**, the numbers turn orange. This is 2 minutes before the end. For a session longer than 10 minutes, it is 5 minutes before the end.
- At the **second warning**, the numbers also flash. At first this is 1 minute before the end.

`W` changes these points. They are set in seconds. A point set to `0` is turned off. If the box for the first warning is empty, it goes back to 2 or 5 minutes.

### Warnings for one session

A session in the queue can have warnings of its own. They are typed into the **warn** box of its row in the queue window, and the current session has one too. They are written in minutes, like a length:

| Typed | Meaning |
|---|---|
| `5, 1` | The first warning 5 minutes before the end, the second 1 minute before |
| `5` | The first warning 5 minutes before the end. The second is as `W` sets it. |
| `, 0:30` | The second warning 30 seconds before the end. The first is as `W` sets it. |
| `3, 0` | The first warning 3 minutes before the end, and no second warning |
| (empty) | Both as `W` sets them |

A session's own warnings last while it is on the screen. The next session warns at its own points, or as `W` sets. Warnings that cannot be read are outlined in red, and the window stays open until they are fixed. The longest warning is 120 minutes.

---

## Remote control

With remote control, another device can start, pause and change the timer. The other device is called a **remote pad**. The screen that shows the timer is called the **kiosk**. The timer can also show on more than one screen.

1. Choose **remote** in the menu. A code of six letters and numbers appears, with a QR code. Acari draws the QR code itself, without the internet.
2. On the other device, scan the QR code. Without a camera, open Acari on that device, choose **remote**, then **Join**, type the code, and choose **Remote**.
3. The other device now shows a remote pad. The timer screen changes to kiosk mode. It stays in kiosk mode if the remote pad goes away.

While a remote pad is connected, the kiosk is **locked**: it takes no clicks, taps or keys, so a brush against the screen or a stray key cannot change the timer. Only the remote pads control it. The kiosk unlocks by itself 3 minutes after the last remote pad goes away. To unlock it sooner, press `Escape` 5 times in a row, or tap or click it 5 times in a row. After the second press, the kiosk shows how many more are needed. It locks again the next time a remote pad connects after none was left.

While remote control is on, the menu button reads **remote: waiting** until a remote pad connects. After that it reads **remote: connected**.

The remote window has these buttons:

- **Reset** ends remote control and drops the code.
- **Join** joins another timer, as its remote pad or as one more screen.
- **Open** opens a remote pad in a new tab.
- **Share** sends the link for a remote pad with the device's share window, or copies it where there is none.
- **✕** closes the window.

The code is in a box. Typing another code and pressing `Enter` makes this screen a kiosk for that other timer. Its address then ends with `#kiosk=` and the code.

### The remote pad

The top bar of the remote pad shows the connection, how late or early the queue is running (centred over the picture of the kiosk), the code of the timer, and a small QR code. On a phone, the top bar has no room for it, so it is in the picture's own top line, between the time since start and the clock, without the word: `+3 MIN` in orange, or `−1 MIN` in green. See [Running late or early](#running-late-or-early). Typing another code into the bar and pressing `Enter` switches the remote pad to that timer.

Under the top bar is a small picture of the kiosk, in a frame shaped like a screen (4:3). It shows the same things as the kiosk:

- the time since the session started, and the time of day
- **PAUSED** or **OVERTIME**
- any message
- the time left and the session name
- the queue

The picture uses the kiosk's theme. In clock mode, it shows the time of day. On a wide screen held sideways, such as a computer or a tablet, the picture is on the left and the buttons are on the right. On a phone held upright, the buttons are under the picture. The remote pad keeps its own screen from going dark.

The buttons:

- **Reset** (purple) starts the session again. It does not work before the timer has started.
- **Timer** turns the kiosk to clock mode. The button then reads **Clock**. A press on **Clock** shows the timer again.
- **Start** (green) starts the timer, and then reads **Pause** (orange). In overtime, **Pause** does not work, so the time past the end keeps counting.
- **−1m**, **+1m**, **−5m** and **+10m** take away or add time while the timer runs. Before the start, they change the length instead. While the timer is paused, they do not work.
- The queue box shows the queue as text. See [Writing a queue](#writing-a-queue). **Set** saves a change. An empty box clears the queue.
- **Queue** opens the queue window, with the current session. A countdown to a time of day can be set there.
- **Prev** goes back to the session before. The current session goes back to the front of the queue. **Next** loads the next session.
- **Theme** changes the kiosk between the dark and the light theme.
- **Black** covers the kiosk in its background colour. In the light theme, the button reads **White**. The timer keeps running under the cover. Changes from the remote pad do not show until the button is pressed again. The button is lit while the kiosk is covered, and the picture on the remote pad is dimmed. On the kiosk itself, once it is unlocked, `Escape`, a double-tap or a double-click also lifts the cover. Single taps and clicks do nothing.
- **Bell** rings the bell on the kiosk. Holding **Bell** for about one second rings a theater bell three times instead. A theater bell calls the audience back to their seats.

While **Timer** shows the clock, **Reset**, **Start** and the minute buttons do not work. Buttons that do not work are greyed out. On a phone, the buttons vibrate when pressed. On phones narrower than about 420 pixels, some buttons show words without icons, and the queue box has its own row.

### Messages

The remote pad has a message box. A message typed there appears on the kiosk in large letters, on an orange band above the time. The time gets smaller while the message shows, so that both can be read. A message can tell the speaker to finish soon, for example. Every remote pad shows the message too, in its picture of the kiosk.

The button next to the box changes:

- With nothing typed and no message on the kiosk, it does not work.
- With nothing typed while a message is on the kiosk, it reads **Hide**.
- With a new message typed, it reads **Send**, in orange.
- When the kiosk already shows what is in the box, it reads **Hide**. **Hide** takes the message down. The text stays in the box, so it can be sent again.

A message stays on the kiosk until it is hidden. It also goes away when remote control ends, or when `Escape` is pressed on the kiosk once it is unlocked.

### Several remote pads

Any number of remote pads can join the same code. All of them control the timer. The remote window on the kiosk counts them.

With more than one kiosk or more than one remote pad, a remote pad shows a count to the left of **Connected** in its top bar: an eye with the number of kiosks, and an open palm with the number of remote pads.

Tapping **Connected**, or the count, opens a list of every kiosk and remote pad. Each one shows:

- its network address, with its eye or palm, in green for the remote pad in hand. A tab in the same browser as the kiosk shows **Other tab** (or **This tab** for the remote pad in hand). Most browsers hide a device's local address from the others, so a device on the same network often shows **ADDRESS UNKNOWN**;
- under that, whether it is **LOCAL** (on the same network) or across the **INTERNET**, then the device and browser, such as **iPhone · Safari**;
- its role: **MAIN** for the kiosk that holds the timer, framed, and **READ ONLY** for the other kiosks, which only follow it. A green dot marks the remote pad in hand.

Tapping a device in the list flashes its screen orange a few times, to tell which screen is which.

A device that has disconnected stays in the list for 10 minutes, with a dashed frame, its address and the word **DISCONNECTED** in red, after those still connected. It cannot be flashed. The kiosk remembers the last 8 for the session only; nothing is saved.

The addresses are the ones the devices already see to talk to each other. They are shown only to the devices in the session.

### Several screens

A timer can show on more than one screen. To add a screen, press the small QR code at the top right of a remote pad. A window opens with a large QR code and a link. **Open** opens the link here. **Share** sends it to another device. Another way is to open Acari on the new screen, choose **remote**, then **Join**, type the code, and choose **Kiosk**.

The first kiosk has the timer. Every other screen is **read only**. It shows the first kiosk's time, queue, messages, theme and **Black**. It counts with its own clock between updates. It takes no clicks or keys, and its top line says **read only**. This works the same for another tab in the same browser and for another device. On a read-only screen, a double-click or a double-tap fills the screen. `Escape` stops following, and the page becomes an ordinary timer again.

### When the kiosk is lost

If the kiosk stops answering for a few seconds, the remote pad says **Disconnected**. The timer does not stop:

- If there is a read-only screen, it takes over after a few more seconds. It becomes the kiosk.
- If there is none, the small QR code on the remote pad gives a link for a new kiosk. The new kiosk takes over the same code.
- In the meantime, the remote pad keeps counting by itself. Its buttons work on its own copy of the timer. The frame around its picture is dashed while this is so.
- When a kiosk answers again, the remote pad sends it its timer. That timer replaces the kiosk's, because the remote pad kept going.
- There is one exception. If the remote pad itself was offline, it says **Offline**. When it is back, it takes the kiosk's timer instead.

### Before a kiosk answers

A remote pad that has not reached a kiosk yet, or has no code, is a timer of its own. It starts at 10 minutes, as a new kiosk does, and its frame is dashed. **Start**, the minute buttons, the queue box and **Queue**, **Next** and **Reset** all work on it.

When a kiosk answers, a remote pad that was used this way sends it its timer, as after a lost kiosk, but only to a kiosk that has no timer of its own: one opened with the remote pad's code (from **Add a kiosk**, or **Join** and **Kiosk**) that found no one there. A kiosk that was already there keeps its session and its queue, so a tap while the remote pad is still connecting cannot replace them. The remote pad then shows that kiosk's timer.

### What needs the internet

Tabs in the same browser connect at once, without the internet. Different devices need the internet to find each other. A free service called [PeerJS](https://peerjs.com) introduces them. After that, they talk to each other directly. Some networks do not allow that: mobile data, and many school, office, hotel and venue networks. Then the devices talk through a relay instead, if the site has one set up (see [Deployment](#deployment)). Without one, devices on such a network cannot connect.

A web page cannot find devices on the same network without an outside service. Browsers do not let pages search the local network. Two pages can only be introduced by a server that both of them can reach.

---

## Links that set up the timer

A link to Acari can carry settings after a `#`. The settings are used for that visit only. They do not replace the settings saved in the browser. Because they come after a `#`, the browser keeps them to itself. They are not sent to the server that the page comes from.

| Setting | Values | What it does |
|---|---|---|
| `mins` | `1`–`999` | The length in minutes. |
| `label` | text | The name of the session. |
| `next` | `Break>5\|QA>[14:30]` | The queue, written as in [Writing a queue](#writing-a-queue). |
| `theme` | `dark` or `light` | The theme. |
| `sound` | `0` or `1` | The bell at the end: off or on. |
| `size` | `50`–`200` | The size of the time, in percent. See [Share](#share). |
| `hide` | `top`, `status`, `name`, `queue` | Parts to hide, separated by commas. See [Share](#share). |
| `overlay` | `1` | A page with no background, for a live stream. See [Over a live stream](#over-a-live-stream). |
| `remote` | a six-letter code | Opens a remote pad for that code. The **remote** button makes these links. |
| `kiosk` | a six-letter code | Opens a screen for that code. It is read only if another kiosk has the timer. If none does, it takes the timer over. The small QR code on a remote pad makes these links. |

For example, this link opens a 25-minute keynote, with a break and questions after it:

```
https://acari.vercel.app/#mins=25&label=Keynote&next=Break>5|QA>10&theme=dark&sound=1
```

**Share** in the share window makes a link like this for the timer as it is now, with the display settings picked there. It opens the device's own share window, so the link can be sent with any app. In a browser with no share window, the link is copied instead. See [Share](#share).

---

## Share

`D`, or **share** in the menu, opens the share window. It sets how this screen shows the timer, and makes a link that sets up the same timer, shown the same way, on another screen. Each screen has its own settings, so a kiosk and a read-only screen can look different.

- **Size of the time** makes the time smaller or larger, from 50% to 200%. The time always stays inside the width of the screen, so a larger size helps most when the parts around it are hidden.
- **Show** has a box for each part around the time: the top line, the word above the time (PAUSED, OVERTIME and the hints), the session's name, and the queue. A part whose box is empty is hidden. With all four hidden, only the time is left.
- **Theme** is dark or light.
- **Link only**: **Over a live stream, without a background** puts `overlay=1` in the link. See [Over a live stream](#over-a-live-stream).

The changes show at once. The buttons, from left to right:

- **Cancel** puts everything back as it was, and closes the window.
- **Open** opens the link in a new tab.
- **Apply** keeps the settings on this screen, saved in the browser, and closes the window.
- **Share** sends the link with the device's share window, or copies it. See [Links that set up the timer](#links-that-set-up-the-timer).

**Open** and **Share** leave the window open, so the settings can still be applied or cancelled. `Enter` applies, except on a button, which it presses; `Escape` cancels.

In a link, `size=150` sets the size, and `hide=top,queue` hides parts. A link's settings are used for that visit only.

### Over a live stream

Streaming programs, such as OBS, can show a web page over the video. `overlay=1` in a link makes Acari fit for that:

- The page has no background, so the video shows around the time.
- The **?** and **⋮** buttons, the hints, the version number and how late or early the queue runs are hidden. The menu does not open by itself. `Tab` still opens it.
- The time has a soft shadow, and the dim greys are lighter, so they can be read over any picture.
- **Black** hides the time, as it cannot cover the video.

For example: `https://acari.vercel.app/#mins=25&overlay=1&hide=top,status`. The timer can then be controlled from a remote pad.

---

## Kiosk mode

Kiosk mode hides the buttons and the menu. Only the time and the top line stay on the screen. A double-click, a double-tap, `Page Up` or the **kiosk** button turns it on. The same things turn it off, and so does `Escape`.

On a computer, kiosk mode also fills the whole screen and keeps the screen from going dark. On an iPhone or iPad, the address bar of the browser stays, because Safari does not let web pages fill the screen.

### With a second screen

With a projector or a second monitor connected, in Chrome or Edge, the **kiosk** button does more:

1. The timer fills the **other** screen, the projector, in kiosk mode.
2. A remote pad opens in a window of its own on **this** screen, at its right edge, to run the timer from here.

The first time, the browser asks whether Acari may manage windows on all the displays. After that question, the click may be used up: then **kiosk** needs pressing once more. If the browser blocks the remote pad's window, **remote** in the menu still opens one. Double-click, double-tap and `Page Up` still use the screen the timer is on. Other browsers do not let a page choose a screen, so there **kiosk** fills the screen the timer is on, as without a second screen.

A computer that always shows the timer on a second screen, with no one to press anything, can start Chrome with it there: for example `chrome --kiosk --window-position=1920,0 "https://acari.vercel.app/#kiosk=CODE"`, where `1920,0` is where the second screen starts. `--kiosk` fills the screen with no window frame and no browser bars.

---

## Sound

The **sound** button (or `Insert`) turns the bell at the end on or off. When it is on, a bell rings once when the time runs out. The button shows a bell, in orange, while the sound is on. It shows a single slash while the sound is off.

`` ` `` rings the bell at any time. Holding down the **sound** button for about one second rings a theater bell three times, as holding **Bell** on a remote pad does. It does not change the setting.

---

## Colours

| Colour | Meaning |
|---|---|
| Grey | The timer has not started. |
| White | The timer is running. |
| Orange | The end is close. Near the very end, it flashes. |
| Dim orange, with PAUSED | The timer is paused. |
| Red | Overtime |
| Green | The timer was just reset. |
| Purple | The next session is loaded. |
| Blue | The timer counts down to a time of day. |
| Teal | Clock mode |

---

## Installing and working offline

The **install** button in the menu adds Acari to the device as an app. The app opens in its own window, without the address bar of the browser.

- In Chrome, Edge and other browsers with an install window, the button opens that window.
- In Safari and Firefox, the button says where to look instead: **Share → Add to Home Screen** on an iPhone or iPad, or the browser's own menu.

Installed or not, Acari keeps a copy of itself in the browser the first time it opens. After that, it opens with no internet connection.

When a new version comes out, the browser downloads it in the background. An open page also looks for a new version every 30 minutes. The new version does not interrupt anything. The page changes to it, by reloading itself, only when nothing is under way:

- the timer is not running or paused, and does not count down to a time of day
- clock mode, kiosk mode and **Black** are off
- no window, menu or manual is open
- there is no remote session: no remote pad connected, no code waiting for one, and no read-only screen following another
- on a remote pad, the pad is not connected to a timer

Until then, the page keeps working with the version it started with, and the top middle of the screen shows both numbers, for example `v0.4.1 > 0.4.2`. The reload keeps the length on the screen, the session name, the queue, the theme and the sound.

---

## External services: what leaves this computer

The timer uses no outside services. Nothing is sent anywhere until remote control connects two devices. The timer, the queue, the presets and the settings are kept only in this browser. The settings in a link come after a `#`, so the server that sends the page never sees them. Acari draws the QR codes itself.

Choosing **remote**, or opening a remote pad or a kiosk link, uses these outside services, and no others:

| Service | Run by | What it does | What it receives | Without it |
|---|---|---|---|---|
| `0.peerjs.com` | [PeerJS](https://peerjs.com), its free public server | Introduces the devices to each other | An ID made from the code | Only tabs in the same browser can connect |
| `stun.l.google.com`, `stun1.l.google.com` | Google, public STUN servers | Help the devices find a direct route through routers | The devices' network addresses | Devices on different networks may not connect |
| `global.relay.metered.ca`, `stun.relay.metered.ca` | [Metered](https://www.metered.ca), its Open Relay, when the site has one set up | Carries the session between two devices that cannot reach each other directly | The devices' network addresses, and the session's messages, encrypted: Metered cannot read them | Devices on mobile data or strict networks cannot connect |
| `turn.cloudflare.com`, `stun.cloudflare.com` | [Cloudflare](https://www.cloudflare.com), its TURN relay, instead of Metered's, if the site is set to use it | The same | The same | The same |

After the introduction, the devices talk to each other directly, or through the relay when they cannot. The kiosk tells the remote pads which devices are connected, with their addresses (see [Several remote pads](#several-remote-pads)); this stays between the devices. This uses a browser feature called WebRTC. The timer passes through none of these services, except the relay, and that only encrypted. Tabs in the same browser use none of them.

The relay needs login details. The page asks this site for them (`/api/turn`) when remote control starts, and again every 12 hours. The site gets them from the relay's provider, with a key that stays on the server: from Metered at the site's own address there (such as `acari.metered.live`), or from Cloudflare (`rtc.live.cloudflare.com`).

The PeerJS program (version 1.5.4, [MIT licence](./app/vendor/peerjs.LICENSE)) is part of Acari, in `app/vendor`. It is not fetched from another site.

The live version is hosted by [Vercel](https://vercel.com). Vercel sends the app's files when the page is opened.

---

## Limitations

- **iPhone and iPad**: kiosk mode cannot fill the whole screen.
- **Remote control between devices**: it needs the internet, and peerjs.com must be reachable. On mobile data and strict networks it also needs the relay to be set up.
- **Opening the files directly**: Acari must come from a web server, or be installed. A browser will not run it from a folder on the disk, because it is made of several files.

---

## Development

Acari is the `app` folder: a page, a style sheet, and a few JavaScript modules. It has no build step and uses no other packages. The tests need [Node.js](https://nodejs.org) and pnpm:

```
pnpm install
pnpm test          # checks the rules, then runs the browser tests
pnpm run serve     # serves the app at http://localhost:4173
```

| Version change | When |
|---|---|
| Patch (`0.4.0` → `0.4.1`) | A fix |
| Minor (`0.4.0` → `0.5.0`) | A new feature |
| The first number | Changes only when the project is decided to be finished |

The version number is written in `<meta name="version">` in `app/index.html`. The manual shows it, and [CHANGELOG.md](./CHANGELOG.md) starts with it. `app/sw.js` repeats it to name its saved copy. The rule checks make sure that the two agree. [AGENTS.md](./AGENTS.md) explains how to work on the project.

| File | What it is |
|---|---|
| `app/index.html` | The page: every screen and window, and the manual |
| `app/tick.css` | How it looks |
| `app/js/main.js` | Starts the page as a timer or as a remote pad |
| `app/js/timer.js` | The timer: the count, the screen, the menu and its windows, and the keys and gestures |
| `app/js/state.js` | What the timer holds, and the settings from the link and the browser that set it up |
| `app/js/sound.js` | The bells, made by the program |
| `app/js/remote.js` | The kiosk's side of remote control |
| `app/js/pad.js` | The remote pad |
| `app/js/queuewin.js` | The queue window, shared by the timer and the remote pad |
| `app/js/transport.js` | How kiosks and remote pads talk to each other |
| `app/js/queue.js` | Reading and writing a queue as text |
| `app/js/qr.js` | Draws QR codes |
| `app/js/util.js` | Small things that the others share |
| `app/js/clock-worker.js` | A tick every second, which keeps a hidden kiosk counting |
| `app/sw.js`, `app/manifest.webmanifest`, `app/icons/` | Installing and working offline |
| `app/vendor/` | PeerJS, as it was published |
| `README.md` | This file |
| `CHANGELOG.md` | What each version added |
| `AGENTS.md` | How to work on the project, for people and AI agents |
| `tests/` | Browser tests (Playwright) |
| `scripts/` | The rule checks, a test server, and a feedback helper |
| `vercel.json` | How the live version is published and protected |

---

## Deployment

The live version at [acari.vercel.app](https://acari.vercel.app) is published by Vercel, using `vercel.json`. The `app` folder is published as it is, at the root of the site. The tests and documents are not published. Every file is sent with the security headers in `vercel.json`. One of them, the Content-Security-Policy, lets the page run only its own scripts. It also lets the page reach only the services listed in [External services](#external-services-what-leaves-this-computer).

One small part runs on Vercel's servers: `api/turn.js`, which gives the page login details for a TURN relay (see [What needs the internet](#what-needs-the-internet)). It works with Metered's Open Relay, or with Cloudflare's. The environment variable `TURN_PROVIDER` chooses: `metered`, which is also what an empty or missing one means, or `cloudflare`. Both can be set up at once, and switched by changing that one variable and deploying again.

To set up Metered's Open Relay:

1. Sign up at [metered.ca](https://www.metered.ca/tools/openrelay/). Under **Developers**, note the app's domain, such as `acari.metered.live`.
2. Under **TURN Server**, on the credential's row, choose **Get credential**, then **Show API Key**. Note the key.
3. In the Vercel project's **Settings**, under **Environment Variables**, add `METERED_DOMAIN` (the domain, or just its first part, such as `acari`) and `METERED_API_KEY` (the key).

To set up Cloudflare's instead:

1. In the Cloudflare dashboard, under **Realtime**, then **TURN Server**, create a TURN key. Note its **Turn Token ID** and **API Token**.
2. In Vercel, add `CF_TURN_KEY_ID` (the Turn Token ID), `CF_TURN_API_TOKEN` (the API Token), and `TURN_PROVIDER` set to `cloudflare`.

Then deploy again. `https://acari.vercel.app/api/turn`, opened in a browser, should show a list of servers instead of an empty page.

Without the chosen provider's keys, `/api/turn` answers that there is no relay, and remote control works as before. A remote session sends about 1.5 MB an hour to each device that goes through the relay. Metered's free plan is 20 GB a month; Cloudflare's first 1,000 GB a month are free. Check each one's current terms.

---

## Credit and licence

Dialectic Acheiropoieton of Heracles Papatheodorou and Claude.

The MIT licence applies. See [LICENSE](./LICENSE).
