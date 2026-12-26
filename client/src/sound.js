let audioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(ctx, freq, startOffset, duration, type = 'triangle', peak = 0.09) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(peak, ctx.currentTime + startOffset + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function playBallSound(ball) {
  const ctx = getAudioContext();
  if (!ctx || !ball) return;
  try {
    if (ball.isWicket) {
      // Dramatic descending wicket sting
      playTone(ctx, 520, 0, 0.16, 'sawtooth', 0.06);
      playTone(ctx, 390, 0.14, 0.18, 'sawtooth', 0.06);
      playTone(ctx, 260, 0.30, 0.32, 'triangle', 0.09);
    } else if (ball.batterRuns === 6 && !ball.extraType) {
      // Bright stadium six fanfare
      playTone(ctx, 523.25, 0, 0.14, 'triangle', 0.09);
      playTone(ctx, 659.25, 0.1, 0.14, 'triangle', 0.09);
      playTone(ctx, 783.99, 0.2, 0.16, 'triangle', 0.09);
      playTone(ctx, 1046.5, 0.32, 0.32, 'sine', 0.1);
    } else if (ball.batterRuns === 4 && !ball.extraType) {
      // Crisp boundary chime
      playTone(ctx, 587.33, 0, 0.12, 'triangle', 0.08);
      playTone(ctx, 880, 0.1, 0.22, 'sine', 0.08);
    }
  } catch {
    // Ignore audio context autoplay errors
  }
}

export function unlockAudio() {
  getAudioContext();
}
