// A second's tick from a worker. A browser slows the timers of a tab that is
// hidden for long (to once a minute, in Chrome), but not a worker's: a kiosk
// in a tab behind another keeps counting, handing over and answering its
// pads. timer.js listens; this file only ticks.
setInterval(() => postMessage(0), 1000);
