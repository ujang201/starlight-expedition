// Starlight Expedition — synthesized sound effects only (WebAudio, no audio files).
// Every sound is a short oscillator blip; nothing is fetched over the network.
// Audio starts only after a user gesture, and any failure leaves the game silent.

let ctx = null;
let enabled = true;

function audio() {
  if (!enabled) return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        enabled = false;
        return null;
      }
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    enabled = false;
    return null;
  }
}

export function unlockAudio() {
  audio();
}

function blip(freq, dur, type = 'sine', gain = 0.08, slideTo = null) {
  const ac = audio();
  if (!ac) return;
  try {
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {
    // Sound is decoration; a failure must never break the game.
  }
}

export const sfx = {
  thrust() {
    blip(90, 0.12, 'sawtooth', 0.02, 70);
  },
  scanStart() {
    blip(520, 0.18, 'sine', 0.06, 780);
  },
  scanTick() {
    blip(880, 0.05, 'sine', 0.03);
  },
  scanDone() {
    blip(660, 0.12, 'sine', 0.07, 990);
    setTimeout(() => blip(990, 0.2, 'sine', 0.06, 1320), 90);
  },
  waypoint() {
    blip(440, 0.08, 'triangle', 0.05, 560);
  },
  dock() {
    blip(392, 0.15, 'triangle', 0.06, 523);
  },
  thud() {
    blip(140, 0.18, 'square', 0.06, 60);
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.25, 'triangle', 0.07), i * 130));
  },
  lose() {
    [330, 262, 196, 131].forEach((f, i) => setTimeout(() => blip(f, 0.3, 'sawtooth', 0.05), i * 160));
  },
  click() {
    blip(700, 0.05, 'sine', 0.04);
  },
};
