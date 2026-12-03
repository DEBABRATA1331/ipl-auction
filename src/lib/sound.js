let ctx = null;
let muted = localStorage.getItem('ipl_muted') === '1';

export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  localStorage.setItem('ipl_muted', m ? '1' : '0');
}

function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
// Browsers need a user gesture before audio can play.
export function unlockAudio() {
  try { ac(); } catch { /* ignore */ }
}

function tone(freq, start, dur, type = 'sine', gain = 0.18) {
  const c = ac();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, c.currentTime + start);
  g.gain.linearRampToValueAtTime(gain, c.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + start);
  o.stop(c.currentTime + start + dur + 0.05);
}

const vibrate = (p) => navigator.vibrate && navigator.vibrate(p);

export function playBid() {
  if (muted) return;
  try { tone(880, 0, 0.12, 'triangle'); tone(1320, 0.07, 0.15, 'triangle', 0.12); } catch { /* */ }
  vibrate(40);
}
export function playSold() {
  if (muted) return;
  try {
    tone(180, 0, 0.18, 'square', 0.2);
    tone(180, 0.25, 0.18, 'square', 0.2);
    tone(523, 0.55, 0.2, 'triangle');
    tone(659, 0.7, 0.2, 'triangle');
    tone(784, 0.85, 0.45, 'triangle');
  } catch { /* */ }
  vibrate([80, 60, 80, 60, 200]);
}
export function playUnsold() {
  if (muted) return;
  try { tone(300, 0, 0.3, 'sawtooth', 0.1); tone(200, 0.25, 0.45, 'sawtooth', 0.1); } catch { /* */ }
  vibrate(150);
}
export function playTick() {
  if (muted) return;
  try { tone(1000, 0, 0.05, 'square', 0.05); } catch { /* */ }
}
