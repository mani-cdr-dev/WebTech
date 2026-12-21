import { loadState } from './state.js';

let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function playTone(freq, duration = 0.08, type = 'sine', gain = 0.08, delay = 0) {
  if (!loadState().soundEnabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  osc.connect(g);
  g.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

export function playClap() {
  playTone(220, 0.05, 'triangle', 0.1);
}

export function playSuccess() {
  playTone(523.25, 0.09, 'sine', 0.08, 0);
  playTone(659.25, 0.12, 'sine', 0.08, 0.07);
}

export function playFail() {
  playTone(170, 0.16, 'sawtooth', 0.06, 0);
}

export function playPremiere() {
  playTone(523.25, 0.1, 'triangle', 0.08, 0);
  playTone(659.25, 0.1, 'triangle', 0.08, 0.09);
  playTone(783.99, 0.18, 'triangle', 0.09, 0.18);
}
