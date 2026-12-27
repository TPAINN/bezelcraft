/**
 * The film's soundtrack, made in code: no samples and no recordings.
 * 120 beats a minute, so one beat is 12 frames and every cut falls on a beat.
 */
const RATE = 48000;
const TAU = Math.PI * 2;
const at = (frame) => frame / 24;

/** The same noise on every run. */
const noise = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
};
const hz = (note) => 440 * 2 ** ((note - 69) / 12);

export function soundtrack(seconds = 15) {
  const n = Math.round(seconds * RATE);
  const dry = [new Float32Array(n), new Float32Array(n)];
  const wet = [new Float32Array(n), new Float32Array(n)];
  /** Adds a voice: `f(t)` is its wave, `pan` runs from -1 to 1 and may move, `room` is its share of echo. */
  const add = (start, length, gain, f, { pan = 0, room = 0.15 } = {}) => {
    const from = Math.round(start * RATE);
    for (let i = 0; i < length * RATE && from + i < n; i++) {
      if (from + i < 0) continue;
      const t = i / RATE;
      const v = f(t) * gain * Math.min(1, t * 700) * Math.min(1, (length - t) * 200);
      const p = ((typeof pan === 'function' ? pan(t / length) : pan) + 1) * (Math.PI / 4);
      for (const [c, k] of [[0, Math.cos(p)], [1, Math.sin(p)]]) {
        dry[c][from + i] += v * k * (1 - room);
        wet[c][from + i] += v * k * room;
      }
    }
  };
  /** Noise through a band filter whose centre may move. */
  const band = (seed, centre, width) => {
    const r = noise(seed);
    let [low, mid] = [0, 0];
    return (t) => {
      const f = 2 * Math.sin((Math.PI * Math.min(9000, typeof centre === 'function' ? centre(t) : centre)) / RATE);
      low += f * mid;
      mid += f * (r() - low - width * mid);
      return mid;
    };
  };

  const kick = (t, g = 0.85) => {
    add(t, 0.34, g, (x) => Math.sin(TAU * (48 * x + 3.4 * (1 - Math.exp(-x * 34)))) * Math.exp(-x * 11), { room: 0.03 });
    add(t, 0.02, g * 0.25, band(7, 3200, 0.8), { room: 0.05 });
  };
  const clap = (t, g = 0.3) => add(t, 0.22, g, ((b) => (x) => b(x) * (Math.exp(-x * 26) + 0.6 * Math.exp(-Math.abs(x - 0.012) * 300)))(band(11 + Math.round(t * 100), 1700, 0.7)), { room: 0.35 });
  const hat = (t, g = 0.07, pan = 0.3) => add(t, 0.05, g, ((b) => (x) => b(x) * Math.exp(-x * 75))(band(Math.round(t * 1000), 8800, 0.6)), { pan, room: 0.1 });
  const pluck = (t, note, g = 0.16, pan = 0, long = 0.9) =>
    add(t, long, g, (x) => Math.sin(TAU * hz(note) * x + 1.8 * Math.exp(-x * 9) * Math.sin(TAU * hz(note) * 2 * x)) * Math.exp(-x * (3.2 / long)), { pan, room: 0.38 });
  const bass = (t, note, length, g = 0.34) =>
    add(t, length, g, (x) => Math.tanh(1.6 * (Math.sin(TAU * hz(note) * x) + 0.28 * Math.sin(TAU * hz(note) * 2 * x))) * (0.35 + 0.65 * Math.exp(-x * 4)), { room: 0.02 });
  const pad = (t, notes, length, g = 0.05) => {
    notes.forEach((note, i) =>
      [-0.06, 0.07].forEach((off, k) => {
        const f = hz(note + off);
        add(t, length, g, (x) => {
          let v = 0;
          for (let h = 1; h < 6; h++) v += Math.sin(TAU * f * h * x + h * i) / (h * h);
          return v * Math.min(1, x / 0.35) * Math.min(1, (length - x) / 0.4);
        }, { pan: (k ? 1 : -1) * (0.3 + 0.12 * i), room: 0.45 });
      }),
    );
  };
  const sweep = (t, length, from, to, g, pan) => add(t, length, g, ((b) => (x) => b(x) * (x / length) ** 1.8)(band(29 + Math.round(t * 10), (x) => from * (to / from) ** (x / length), 0.45)), { pan, room: 0.3 });
  const thud = (t, note, g, pan) => {
    add(t, 0.3, g, (x) => Math.sin(TAU * hz(note) * x + 2 * (1 - Math.exp(-x * 40))) * Math.exp(-x * 17), { pan, room: 0.22 });
    add(t, 0.03, g * 0.5, ((b) => (x) => b(x) * Math.exp(-x * 160))(band(Math.round(t * 977), 2600, 0.7)), { pan, room: 0.25 });
  };

  // 0 to 3 s: a flat screenshot, almost silent.
  pad(0, [50, 57, 64, 66], 3.05, 0.034);
  [[8, 78], [20, 81], [32, 85], [44, 83]].forEach(([f, note], i) => pluck(at(f), note, 0.085, i % 2 ? 0.35 : -0.35));
  sweep(at(44), at(27), 350, 6200, 0.34, (x) => 0.9 - 0.7 * x);
  // 3 s: it snaps into the phone.
  kick(at(72), 1);
  add(at(72), 0.03, 0.5, ((b) => (x) => b(x) * Math.exp(-x * 190))(band(3, 4200, 0.5)), { pan: 0.25, room: 0.2 });
  clap(at(72), 0.26);
  [62, 66, 69, 76].forEach((note, i) => pluck(at(72) + i * 0.012, note, 0.13, (i - 1.5) * 0.3, 1.6));

  // 3 to 11 s: the groove. Two seconds for each chord.
  const chords = [[72, 48, 38, [57, 62, 66, 73]], [120, 48, 35, [57, 62, 66, 71]], [168, 24, 31, [59, 62, 66, 69]], [192, 48, 31, [59, 62, 66, 69]], [240, 24, 33, [57, 61, 64, 71]]];
  for (const [f, length, root, notes] of chords) {
    pad(at(f), notes, at(length) + 0.1, 0.03);
    for (let b = 0; b < length; b += 12) {
      bass(at(f + b), root, 0.24);
      bass(at(f + b + 9), root + (b % 24 ? 12 : 0), 0.11, 0.24);
    }
  }
  for (let f = 84; f < 264; f += 12) {
    kick(at(f), 0.8);
    if ((f / 12) % 2) clap(at(f), f >= 192 ? 0.26 : 0.17);
  }
  for (let f = 96; f < 264; f += 3) if (f % 12) hat(at(f), f % 6 ? 0.035 : 0.08, f % 2 ? 0.4 : -0.3);
  // The light runs over the lenses.
  [[126, 86], [138, 90], [150, 93], [156, 97], [174, 93], [183, 90]].forEach(([f, note], i) => pluck(at(f), note, 0.05, i % 2 ? 0.5 : -0.5, 1.4));
  // Six devices, six cuts, one tune.
  [74, 78, 81, 83, 81, 85].forEach((note, i) => {
    const t = at(192 + i * 12);
    pluck(t, note, 0.17, i % 2 ? 0.3 : -0.3);
    pluck(t, note - 12, 0.12, 0);
    sweep(t - 0.13, 0.13, 900, 5200, 0.16, i % 2 ? 0.6 : -0.6);
  });
  sweep(at(240), at(23.5), 500, 7800, 0.3, 0);

  // 11 s: everything lands around the logo, and the chord comes home.
  kick(at(267), 1.1);
  add(at(267), 1.6, 0.5, (x) => Math.sin(TAU * (37 * x + 1.6 * (1 - Math.exp(-x * 9)))) * Math.exp(-x * 3.2), { room: 0.08 });
  add(at(267), 1.8, 0.13, ((b) => (x) => b(x) * Math.exp(-x * 2.8))(band(5, 5200, 0.9)), { room: 0.6 });
  [[272, 50, -0.55], [275, 52, 0.55], [278, 47, 0.2], [280, 57, -0.25], [282, 62, 0.4]].forEach(([f, note, pan]) => thud(at(f), note, 0.32, pan));
  pad(at(265), [50, 57, 62, 66, 69, 76], 3.9, 0.036);
  bass(at(267), 38, 1.2, 0.3);
  [[288, 78, -0.2], [294, 81, 0.2], [300, 86, 0], [312, 90, 0.15]].forEach(([f, note, pan]) => pluck(at(f), note, 0.17, pan, 2.2));

  // A small room: eight echoes that feed each other, and a slow fade at the end.
  const lines = [1557, 1789, 2017, 2351, 2683, 2999, 3331, 3709].map((l) => ({ b: new Float32Array(l), i: 0, low: 0 }));
  const mix = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const out = lines.map((l) => l.b[l.i]);
    const sum = out.reduce((a, b) => a + b, 0) / 4;
    lines.forEach((l, k) => {
      l.low += 0.42 * ((out[k] - sum) * 0.83 - l.low);
      l.b[l.i] = wet[k % 2][i] + l.low;
      l.i = (l.i + 1) % l.b.length;
    });
    const fade = Math.min(1, (n - i) / RATE / 0.9) ** 1.5;
    for (const c of [0, 1]) mix[c][i] = (dry[c][i] + 0.5 * wet[c][i] + 0.3 * (out[c] + out[c + 2] + out[c + 4] + out[c + 6])) * fade;
  }
  // Two passes, because the limiter takes a little of the loudness away.
  let gain = 1;
  let result = mix;
  for (let pass = 0; pass < 3; pass++) {
    gain *= 10 ** ((-14 - loudness(result)) / 20);
    result = mix.map((c) => c.map((v) => 0.86 * Math.tanh((v * gain) / 0.86)));
  }
  return { channels: result, loudness: loudness(result), peak: 20 * Math.log10(result.reduce((m, c) => c.reduce((a, v) => Math.max(a, Math.abs(v)), m), 0)) };
}

/** Integrated loudness in LUFS, after ITU-R BS.1770. */
export function loudness(channels) {
  const weighted = channels.map((c) => {
    let x = c;
    for (const [b0, b1, b2, a1, a2] of [[1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585], [1, -2, 1, -1.99004745483398, 0.99007225036621]]) {
      const y = new Float64Array(x.length);
      for (let i = 0; i < x.length; i++) y[i] = b0 * x[i] + b1 * (x[i - 1] ?? 0) + b2 * (x[i - 2] ?? 0) - a1 * (y[i - 1] ?? 0) - a2 * (y[i - 2] ?? 0);
      x = y;
    }
    return x;
  });
  const [block, step] = [0.4 * RATE, 0.1 * RATE];
  const power = [];
  for (let s = 0; s + block <= weighted[0].length; s += step) power.push(weighted.reduce((sum, c) => { let e = 0; for (let i = s; i < s + block; i++) e += c[i] * c[i]; return sum + e / block; }, 0));
  const level = (p) => -0.691 + 10 * Math.log10(p || 1e-12);
  const mean = (list) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
  const loud = power.filter((p) => level(p) > -70);
  return level(mean(loud.filter((p) => level(p) > level(mean(loud)) - 10)));
}

export function wav(channels) {
  const n = channels[0].length;
  const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (const c of [0, 1]) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, channels[c][i])) * 32767), 44 + i * 4 + c * 2);
  return b;
}
