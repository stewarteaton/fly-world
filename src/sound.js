let ctx, eng, wind, master;
export function startSound() {
  if (ctx) { ctx.resume(); return; }
  ctx = new AudioContext();
  master = new GainNode(ctx, { gain: 0.25 }); master.connect(ctx.destination);
  const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 420 });
  eng = { gain: new GainNode(ctx, { gain: 0 }), lp, osc: [1, 1.012, 2.01].map((r) => { const o = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 60 * r }); o.ratio = r; o.connect(lp); o.start(); return o; }) };
  lp.connect(eng.gain).connect(master);
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = new AudioBufferSourceNode(ctx, { buffer: buf, loop: true }), bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 500, Q: 0.4 });
  wind = new GainNode(ctx, { gain: 0 }); src.connect(bp).connect(wind).connect(master); src.start();
}
let muted = false;
export const toggleMute = () => (muted = !muted);
export function updateSound(throttle, speed, active) {
  if (!ctx) return;
  const t = ctx.currentTime, on = active && !muted ? 1 : 0;
  eng.osc.forEach((o) => o.frequency.setTargetAtTime((48 + throttle * 42) * o.ratio, t, 0.3));
  eng.lp.frequency.setTargetAtTime(260 + throttle * 420, t, 0.3);
  eng.gain.gain.setTargetAtTime(on * (0.12 + throttle * 0.3), t, 0.15);
  wind.gain.setTargetAtTime(on * Math.min(0.5, (speed / 160) ** 2 * 0.6), t, 0.2);
}
