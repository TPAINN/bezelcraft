/* Demo content only. Everything is drawn from the numbers below, so every capture is identical. */
const spots = [
  { name: 'Gull Steps', kind: 'Harbour steps', at: '14:20', temp: 15.8, x: 0.46, y: 0.55, phase: 0 },
  { name: 'Otter Pool', kind: 'Rock pool', at: '12:50', temp: 17.1, x: 0.63, y: 0.33, phase: 0.6 },
  { name: 'Long Ledge', kind: 'Open water', at: '15:05', temp: 14.6, x: 0.8, y: 0.62, phase: 1.1 },
  { name: 'Saltmarsh Slip', kind: 'Slipway', at: '13:35', temp: 16.4, x: 0.44, y: 0.19, phase: 1.7 },
  { name: 'Bell Cove', kind: 'Shingle beach', at: '16:10', temp: 15.2, x: 0.55, y: 0.82, phase: 2.3 },
  { name: 'North Mole', kind: 'Harbour wall', at: '17:25', temp: 14.9, x: 0.72, y: 0.14, phase: 2.9 },
];
const mark = '<svg viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9c5-1 8 1 11 7 3-6 6-8 11-7"/><path d="M13 16v5"/></svg>';
const level = (h, phase = 0) => 2.4 + 1.9 * Math.cos(((h - 15.4) / 12.42) * 2 * Math.PI + phase * 0.2);

/* ---- tide curve ---- */
function tide({ from = 6, to = 24, start = 14 + 1 / 3, end = 16 + 5 / 6, now = 11.2, w = 360, h = 150, step = 3, invert = false, days = false }) {
  const pad = 22;
  const X = (t) => ((t - from) / (to - from)) * w;
  const Y = (v) => h - pad - ((v - 0.2) / 4.4) * (h - pad - 14);
  const path = (a, b) => {
    let d = '';
    for (let i = 0; i <= 120; i++) d += `${i ? 'L' : 'M'}${X(a + ((b - a) * i) / 120).toFixed(1)} ${Y(level(a + ((b - a) * i) / 120)).toFixed(1)}`;
    return d;
  };
  const base = h - pad + 2;
  const windows = days ? [0, 1, 2, 3, 4, 5, 6].map((d) => [d * 24 + start + d * 0.84, d * 24 + end + d * 0.84]) : [[start, end]];
  const stroke = invert ? '#fff' : 'var(--curve)';
  let s = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${path(from, to)}L${w} ${base}L0 ${base}Z" fill="${invert ? 'rgb(255 255 255 / .16)' : 'var(--wash)'}"/>`;
  for (const [a, b] of windows) s += `<path d="${path(a, b)}L${X(b)} ${base}L${X(a)} ${base}Z" fill="var(--float)"/>`;
  s += `<path d="${path(from, to)}" fill="none" stroke="${stroke}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`;
  if (days) ['Today', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'].forEach((d, i) => (s += `<text x="${X(i * 24) + 2}" y="${h - 2}">${d}</text>`));
  else for (let t = from; t <= to - step / 2; t += step) s += `<text x="${X(t)}" y="${h - 2}" ${t > from ? 'text-anchor="middle"' : ''}>${String(t % 24).padStart(2, '0')}:00</text>`;
  if (now) s += `<circle cx="${X(now)}" cy="${Y(level(now))}" r="5.5" fill="${stroke}" stroke="${invert ? 'transparent' : 'var(--bg)'}" stroke-width="3"/>`;
  return s + '</svg>';
}
const spark = (p) => {
  let d = '';
  for (let i = 0; i <= 40; i++) d += `${i ? 'L' : 'M'}${(i * 2.1).toFixed(1)} ${(24 - ((level(6 + i * 0.45, p * 5) - 0.4) / 4) * 22).toFixed(1)}`;
  return `<svg class="spark" viewBox="0 0 84 26"><path d="${d}" fill="none" stroke="var(--curve)" stroke-width="2"/></svg>`;
};

/* ---- chart: depth bands from layered value noise ---- */
const hash = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
function noise(x, y) {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const [u, v] = [f(x - ix), f(y - iy)];
  const [a, b, c, d] = [hash(ix, iy), hash(ix + 1, iy), hash(ix, iy + 1), hash(ix + 1, iy + 1)];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const land = (x, y) => {
  // Coast runs down the left with a headland; negative is water.
  const coast = 0.3 + 0.13 * Math.sin(y * 5.2 + 0.7) + 0.05 * Math.sin(y * 13);
  const n = noise(x * 5 + 3, y * 5 + 9) * 0.55 + noise(x * 11, y * 11) * 0.27 + noise(x * 23, y * 23) * 0.12;
  return (coast - x) * 1.5 + (n - 0.47) * 0.75;
};
const BANDS = [[0.1, [221, 203, 160]], [0, [232, 217, 184]], [-0.035, [173, 212, 207]], [-0.13, [143, 195, 193]], [-0.27, [98, 162, 167]], [-0.45, [66, 134, 144]], [-0.66, [47, 116, 128]], [-0.92, [31, 92, 105]], [-9, [20, 72, 85]]];
function chart(box, view) {
  const canvas = box.querySelector('canvas');
  const dpr = devicePixelRatio;
  const [w, h] = [box.clientWidth, box.clientHeight];
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const g = canvas.getContext('2d');
  const img = g.createImageData(canvas.width, canvas.height);
  const night = matchMedia('(prefers-color-scheme: dark)').matches ? 0.62 : 1;
  const k = view.zoom / Math.max(w, h);
  const at = (px, py) => land(view.x + (px - w / 2) * k, view.y + (py - h / 2) * k);
  const px = k / dpr;
  for (let y = 0, i = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++, i += 4) {
      const v = at(x / dpr, y / dpr);
      let b = 0;
      while (v < BANDS[b][0]) b++;
      let c = BANDS[b][1];
      // Soft antialiased step to the next band, about one pixel wide.
      if (b > 0) {
        const t = (BANDS[b - 1][0] - v) / (px * 2.6);
        if (t < 1) c = c.map((q, j) => q * t + BANDS[b - 1][1][j] * (1 - t));
        const edge = Math.abs(BANDS[b - 1][0] - v) / (px * 1.7);
        if (edge < 1 && b > 1) c = c.map((q) => q * (1 - 0.13 * (1 - edge)));
      }
      const water = v < 0 ? night : 0.4 + night * 0.6;
      img.data[i] = c[0] * water;
      img.data[i + 1] = c[1] * water;
      img.data[i + 2] = c[2] * (v < 0 ? night * 0.94 + 0.06 : water);
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  for (const pin of box.querySelectorAll('.pin')) {
    const s = spots[pin.dataset.i];
    pin.style.left = `${(s.x - view.x) / k + w / 2}px`;
    pin.style.top = `${(s.y - view.y) / k + h / 2}px`;
  }
}
const map = (pins = [0]) => `<div class="map"><canvas></canvas>${pins.map((i) => `<div class="pin${i ? ' far' : ''}" data-i="${i}">${spots[i].name}</div>`).join('')}</div>`;

const facts = '<div class="facts"><div><b>15.8°</b><span>Water</span></div><div><b>0.4 m</b><span>Swell</span></div><div><b>SW 6</b><span>Wind, knots</span></div></div>';
const when = '<div class="when">Swim from <strong class="window">14:20 to 16:50</strong></div>';
const list = (n, on = true) => spots.slice(0, n).map((s, i) => `<div class="row${on && i === 0 ? ' on' : ''}"><strong>${s.name}</strong><span class="t">${s.at}</span><span>${s.kind}, ${s.temp.toFixed(1)}°</span>${spark(s.phase)}</div>`).join('');

/* ---- views ---- */
const [W, H] = [innerWidth, innerHeight];
const app = document.getElementById('app');
const asked = new URLSearchParams(location.search).get('view');
const view = asked ?? (W <= 260 || (W < 420 && H < 420) ? 'mini' : W < 560 ? 'phone' : W < 1100 ? 'tablet' : 'desk');

if (view === 'mini') {
  app.innerHTML = `<div class="mini"><div class="in"><b>3:08</b><span>until high water</span></div></div>`;
  const el = app.firstChild;
  el.style.fontSize = `${Math.min(W, H) / 13.4}px`;
  const round = new URLSearchParams(location.search).has('round');
  const m = Math.min(W, H) * 0.055;
  const r = round ? W / 2 - m : Math.min(W, H) * 0.19;
  const shape = `x="${m}" y="${m}" width="${W - 2 * m}" height="${H - 2 * m}" rx="${r}" fill="none" stroke-width="${m * 0.95}" pathLength="100"`;
  el.insertAdjacentHTML('afterbegin', `<svg class="ring" viewBox="0 0 ${W} ${H}"><rect ${shape} stroke="#1f5c69"/><rect ${shape} stroke="var(--float)" stroke-linecap="round" stroke-dasharray="${round ? 66 : 64} 100"/></svg>`);
} else if (view === 'phone') {
  app.innerHTML = `<div class="phone"><div class="status"><span>11:12</span><i></i></div>${map([0])}<div class="sheet"><h1>Gull Steps</h1>${when}<div class="tide"></div>${facts}<div class="btn">Plan this swim</div></div></div>`;
  const t = app.querySelector('.tide');
  t.innerHTML = tide({ w: t.clientWidth, h: t.clientHeight, step: 6 });
  chart(app.querySelector('.map'), { x: 0.42, y: 0.52, zoom: 0.52 });
} else if (view === 'tablet') {
  app.innerHTML = `<div class="tablet"><div class="map-wrap" style="position:relative;display:grid"><div class="brand">${mark}Tern</div>${map([0, 1, 2, 3])}</div><div class="body"><div class="detail"><h1>Gull Steps</h1>${when}<div class="tide"></div>${facts}</div><div class="list"><h2>Near you today</h2>${list(Math.max(3, Math.floor((H * 0.56 - 100) / 78)), false)}</div></div></div>`;
  const t = app.querySelector('.tide');
  t.innerHTML = tide({ w: t.clientWidth, h: t.clientHeight, step: 6 });
  chart(app.querySelector('.map'), { x: 0.5, y: 0.45, zoom: 0.92 });
} else if (view === 'desk') {
  if (W > 2200) document.body.classList.add('wide');
  app.innerHTML = `<div class="desk"><aside><div class="brand">${mark}Tern</div><h2>Near you today</h2><div>${list(Math.min(6, Math.floor((H - 170) / 80)))}</div></aside>${map([0, 1, 2, 3, 4, 5]).replace('</canvas>', '</canvas><div class="key"><span><i style="background:#add4cf"></i>2 m</span><span><i style="background:#62a2a7"></i>10 m</span><span><i style="background:#1f5c69"></i>30 m</span></div>')}<div class="bar"><div><h1>Gull Steps</h1>${when}${facts}</div><div class="tide week"></div></div></div>`;
  const t = app.querySelector('.tide');
  t.innerHTML = tide({ w: t.clientWidth, h: t.clientHeight, from: 0, to: 168, days: true, now: 11.2 });
  chart(app.querySelector('.map'), { x: 0.52, y: 0.48, zoom: W > 2200 ? 1.5 : 1.12 });
} else if (view === 'tv') {
  app.innerHTML = `<div class="tv">${map([])}<div class="shade"></div><div class="brand">${mark}Tern</div><div class="over"><div><h1>Gull Steps</h1><p>High water at 15:24</p></div><div class="tide"></div></div></div>`;
  const t = app.querySelector('.tide');
  t.innerHTML = tide({ w: t.clientWidth, h: t.clientHeight, invert: true });
  chart(app.querySelector('.map'), { x: 0.55, y: 0.4, zoom: 0.9 });
} else if (view === 'reader') {
  app.innerHTML = `<div class="reader"><h1>Slack water</h1><p>Twice a day the harbour holds its breath. The boats stop leaning on their ropes, the weed hangs straight, and for a quarter of an hour nothing in the channel wants to be anywhere else.</p><p>My aunt swam only then. She said the sea was not kinder at slack water, just undecided, and that a person could get a great deal done while the sea was making up its mind.</p><p>So we learned the tables before we learned to swim. She kept them folded in a biscuit tin with a pencil on a string, and beside each day she had written one word about the water. Most of the words were</p><footer><span>Chapter 1</span><span>4%</span></footer></div>`;
}
document.documentElement.dataset.ready = view;
