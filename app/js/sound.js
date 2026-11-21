// The bells, made with Web Audio rather than played from recordings: the bell
// at the end, the softer ones that answer a button, and the theater bells.
// Nothing here knows about the timer.
let audioCtx = null;
export const getCtx = () => {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext ?? window.webkitAudioContext)();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    });
  }
  return audioCtx;
};
document.addEventListener('pointerdown', () => {
  audioCtx?.state !== 'running' && audioCtx?.resume().catch(() => {});
}, {passive:true, capture:true});
// A touch wakes it too, as a click does above.
export const resumeAudio = () => { try { audioCtx?.resume().catch(() => {}); } catch {} };

// loud: through a compressor and make-up gain, which raises the whole ring
// (not only its strike) without letting the strike clip. end: the sound
// stops then, with a short fade (FADE) before it, however long its partials
// would ring; so a bell can ring long and full, yet be over soon.
const FADE = 0.5;
function playBell(freq=440, dur=3.0, vol=0.5, parts, loud=false, end=0) {
  try {
    const ctx = getCtx();
    const go = () => {
      const t = ctx.currentTime, master = ctx.createGain();
      master.gain.setValueAtTime(vol, t);
      if (end) {
        master.gain.setValueAtTime(vol, t + end - FADE);
        master.gain.linearRampToValueAtTime(0, t + end);
      }
      if (loud) {
        const squash = ctx.createDynamicsCompressor(), makeup = ctx.createGain();
        squash.threshold.value = -20; squash.knee.value = 6; squash.ratio.value = 8;
        squash.attack.value = 0.002; squash.release.value = 0.25;
        makeup.gain.value = loud;
        master.connect(squash); squash.connect(makeup); makeup.connect(ctx.destination);
      } else master.connect(ctx.destination);
      (parts ?? [[0.5,0.12,1.8],[1.0,0.35,1.0],[1.19,0.25,0.7],
        [1.56,0.20,0.55],[2.0,0.18,0.4],[2.75,0.10,0.3],[3.36,0.06,0.22]]
      ).forEach(([r,a,dm]) => {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.connect(g); g.connect(master); osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * r, t);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(a, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur * dm);
        osc.start(t); osc.stop(t + (end ? Math.min(end, dur * dm) : dur * dm) + 0.05);
      });
    };
    ctx.state === 'running' ? go() : ctx.resume().then(go).catch(() => {});
  } catch {}
}
export const playDampBell = () => playBell(440, 0.7, 0.28);
// The bell: low (247 Hz, a B) and the loudest sound here, louder than the
// theater bells, as a low note needs to be to carry; compressed so it
// doesn't clip. It rings as a 4 s bell would, full and slow to decay, but
// stops at 2 s with a half-second fade: loud for most of it, then over.
export const playOTBell   = () => playBell(247, 4.0, 1.0, undefined, 1.6, 2.0);
export const playPing     = () => playBell(1047, 1.2, 0.35);

// Three rings of a theater bell, from a long press on the pad's Bell: the
// electric bell that calls the audience back in. Made here like the bell,
// with Web Audio, not a recording. A small bell with a crystal tone (pure
// sine partials, high, spaced as glass rings rather than metal) is struck
// by a hammer about 18 times a second: each strike brings the sound up and
// it starts to die away before the next, which is the bell's "brrring". A
// faint, very high tick marks each strike. Three rings of 0.8 s in a small
// bright room: a short reverb whose room is made here too (decaying noise,
// fed to a convolver), kept low so the tone stays clear. Each ring, and its echo in the hall, dies away completely, and a
// moment of silence follows before the next. Loud: a compressor lets it sit
// near full volume without clipping. About 6.7 s: rings 2.4 s apart (0.8
// ringing, 1.6 apart), the last one's fade and room taking 1.1 s more.
export function playCallBells(vol = 0.9) {
  try {
    const ctx = getCtx();
    const go = () => {
      const t0 = ctx.currentTime, f = 2093, RING = 0.8, HZ = 18, TAIL = 0.4, RT = 0.7, QUIET = 0.5;
      // From the end of one ring's strikes to the next ring: the bell fading,
      // then the hall, then silence.
      const GAP = TAIL + RT + QUIET;
      const squash = ctx.createDynamicsCompressor(), makeup = ctx.createGain(), soft = ctx.createBiquadFilter();
      squash.threshold.value = -18; squash.ratio.value = 6; squash.attack.value = 0.003; squash.release.value = 0.15;
      soft.type = 'lowpass'; soft.frequency.value = 14000; // only the click's top
      makeup.gain.value = 1.05; // headroom: pure sines line up into sharp peaks, too quick for the compressor
      // The room: RT seconds of stereo noise dying away, a little darker as it goes
      // (each sample averaged with the last, more so later), as a room's
      // echoes are. The dry bell and the hall are mixed, then compressed.
      const len = Math.ceil(ctx.sampleRate * RT), room = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = room.getChannelData(ch); let last = 0;
        for (let i = 0; i < len; i++) {
          const x = i / len, smooth = 0.1 + 0.3 * x; // bright: a small room of hard surfaces
          last = last * smooth + (Math.random() * 2 - 1) * (1 - smooth);
          d[i] = last * Math.pow(1 - x, 2.5);
        }
      }
      const hall = ctx.createConvolver(), dry = ctx.createGain(), wet = ctx.createGain();
      hall.buffer = room; dry.gain.value = 1; wet.gain.value = 0.3;
      soft.connect(dry); soft.connect(hall); hall.connect(wet);
      dry.connect(squash); wet.connect(squash);
      squash.connect(makeup); makeup.connect(ctx.destination);
      for (let r = 0; r < 3; r++) {
        const t = t0 + r * (RING + GAP), stop = t + RING + TAIL;
        const strikes = ctx.createGain();
        strikes.connect(soft);
        strikes.gain.setValueAtTime(0.0001, t);
        // The hammer: up at once at each strike, then dying away until the next.
        for (let k = 0; k < Math.round(RING * HZ); k++) {
          const s = t + k / HZ;
          strikes.gain.setValueAtTime(vol, s);
          strikes.gain.exponentialRampToValueAtTime(vol * 0.2, s + 1 / HZ - 0.002);
        }
        // The hammer's click: bright noise, a few milliseconds at each strike.
        const clickBuf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * RING), ctx.sampleRate), cd = clickBuf.getChannelData(0);
        for (let i = 0; i < cd.length; i++) cd[i] = Math.random() * 2 - 1;
        const click = ctx.createBufferSource(), bright = ctx.createBiquadFilter(), tick = ctx.createGain();
        click.buffer = clickBuf; bright.type = 'highpass'; bright.frequency.value = 8000;
        click.connect(bright); bright.connect(tick); tick.connect(soft);
        tick.gain.setValueAtTime(0, t);
        for (let k = 0; k < Math.round(RING * HZ); k++) {
          const s = t + k / HZ;
          tick.gain.setValueAtTime(vol * 0.06, s);
          tick.gain.exponentialRampToValueAtTime(0.0001, s + 0.004);
        }
        click.start(t); click.stop(t + RING);
        // After the last strike the bell rings on, fading.
        strikes.gain.setValueAtTime(vol * 0.6, t + RING);
        strikes.gain.exponentialRampToValueAtTime(0.0001, stop);
        // The bell: a glass's partials (a free plate's, not a note's
        // harmonics), as pure sines; a twin a hair off the first gives it
        // the shimmer of crystal.
        for (const [ratio, level] of [[1, 0.4], [1.003, 0.22], [2.32, 0.14], [4.25, 0.06], [6.63, 0.03]]) {
          const osc = ctx.createOscillator(), g = ctx.createGain();
          osc.type = 'sine'; osc.frequency.value = f * ratio; g.gain.value = level;
          osc.connect(g); g.connect(strikes); osc.start(t); osc.stop(stop + 0.05);
        }
      }
    };
    ctx.state === 'running' ? go() : ctx.resume().then(go).catch(() => {});
  } catch {}
}