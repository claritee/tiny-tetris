'use strict';
const COLS = 8, ROWS = 12;
// Falling speed in ms per row. It stays the same at every level.
const SPEEDS = [3600, 2400, 1500];
const HOLD = 1200;           // ms a shape waits after she moves, turns or swaps it
const SETTLE = 2000;         // ms a landed shape can still be moved before it sticks
const SHAPES = {
  I: { cells: [[0,0],[1,0],[2,0],[3,0]], fill: '#b5e3e1', edge: '#7fb5b5', weight: 3 },
  O: { cells: [[0,0],[1,0],[0,1],[1,1]], fill: '#fae08e', edge: '#d0a75d', weight: 4 },
  T: { cells: [[1,0],[0,1],[1,1],[2,1]], fill: '#d3bfec', edge: '#a184c0', weight: 3 },
  L: { cells: [[2,0],[0,1],[1,1],[2,1]], fill: '#fbc9a5', edge: '#d29371', weight: 3 },
  J: { cells: [[0,0],[0,1],[1,1],[2,1]], fill: '#b4d3f5', edge: '#7f9fcb', weight: 3 },
  S: { cells: [[1,0],[2,0],[0,1],[1,1]], fill: '#b9dd9d', edge: '#83aa6b', weight: 1 },
  Z: { cells: [[0,0],[1,0],[1,1],[2,1]], fill: '#f9b9c2', edge: '#cb8590', weight: 1 },
};
const KINDS = Object.keys(SHAPES);
const $ = id => document.getElementById(id);

/* ---------- shapes ---------- */
function turnCells(cells) {
  const h = Math.max(...cells.map(c => c[1]));
  return cells.map(([x, y]) => [h - y, x]);
}
const TURNS = {};            // TURNS.T[2] = cells of T turned twice, packed to the top left
for (const k of KINDS) {
  TURNS[k] = [SHAPES[k].cells];
  for (let i = 1; i < 4; i++) TURNS[k].push(turnCells(TURNS[k][i - 1]));
}
const keyOf = cells => cells.map(c => c.join()).sort().join(' ');
const widthOf = cells => Math.max(...cells.map(c => c[0])) + 1;

/* ---------- state ---------- */
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('tiny-tetris-' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('tiny-tetris-' + k, JSON.stringify(v)); } catch {} },
};
const opts = Object.assign({ speed: 1, help: true, sound: true, fall: false }, store.get('opts'));
// opts.fall off (the default): a shape waits at the top until she places it.
const emptyGrid = () => Array.from({ length: ROWS }, () => Array(COLS).fill(null));
const game = {
  grid: emptyGrid(), piece: null, tray: [], score: 0, lines: 0,
  mode: 'start',            // start | play | clear | drop
  fall: 0, ground: 0, hold: 0, idle: 0, age: 0, anim: 0, rows: [], target: null, rescue: false,
  paused: false,
};
const playing = () => game.mode === 'play' && !game.paused;
const cellsAt = (kind, rot, x, y) => TURNS[kind][rot].map(c => [c[0] + x, c[1] + y]);
const free = cells => cells.every(([x, y]) => x >= 0 && x < COLS && y < ROWS && (y < 0 || !game.grid[y][x]));
const fits = (p, x = p.x, y = p.y, rot = p.rot) => free(cellsAt(p.kind, rot, x, y));
const landing = p => { let y = p.y; while (fits(p, p.x, y + 1)) y++; return y; };

/* ---------- finding a good spot ---------- */
function rate(cells) {
  const g = game.grid.map(r => r.map(Boolean));
  cells.forEach(([x, y]) => { if (y >= 0) g[y][x] = true; });
  const full = g.filter(r => r.every(Boolean)).length;
  const left = g.filter(r => !r.every(Boolean));
  while (left.length < ROWS) left.unshift(Array(COLS).fill(false));
  let holes = 0, bumps = 0, sum = 0, prev = null;
  for (let x = 0; x < COLS; x++) {
    let top = left.findIndex(r => r[x]); if (top < 0) top = ROWS;
    for (let y = top; y < ROWS; y++) if (!left[y][x]) holes++;
    const h = ROWS - top; sum += h;
    if (prev !== null) bumps += Math.abs(h - prev);
    prev = h;
  }
  return { score: full * 8 - holes * 7 - bumps * 1.1 - sum * .5, holes };
}
function bestSpot(kind) {
  let best = null; const seen = new Set();
  for (let rot = 0; rot < 4; rot++) {
    const k = keyOf(TURNS[kind][rot]); if (seen.has(k)) continue; seen.add(k);
    for (let x = 0; x + widthOf(TURNS[kind][rot]) <= COLS; x++) {
      const p = { kind, rot, x, y: 0 }; if (!fits(p)) continue;
      const cells = cellsAt(kind, rot, x, landing(p)), r = rate(cells);
      if (!best || r.score > best.score) best = { ...r, cells, x, shape: k, key: keyOf(cells) };
    }
  }
  return best;
}
const holesNow = () => rate([]).holes;

/* ---------- turns of play ---------- */
function pick(not) {
  const pool = KINDS.filter(k => !not.includes(k)).flatMap(k => Array(SHAPES[k].weight).fill(k));
  return pool[Math.random() * pool.length | 0];
}
function newPiece() {
  const kind = pick(game.piece ? [game.piece.kind] : ['S', 'Z', 'T']);
  const tray = [];
  while (tray.length < 3) tray.push(pick([kind, ...tray]));
  // Always offer at least one shape that sits neatly somewhere.
  const holes = holesNow(), neat = k => { const b = bestSpot(k); return b && b.holes <= holes; };
  if (![kind, ...tray].some(neat)) { const k = KINDS.find(neat); if (k) tray[1] = k; }
  game.tray = tray;
  place(kind, COLS >> 1, 0);
  game.age = 0;
  drawTray(); save();
}
function place(kind, centre, y) {
  const w = widthOf(TURNS[kind][0]);
  const x = Math.max(0, Math.min(COLS - w, Math.round(centre - w / 2)));
  const p = { kind, rot: 0, x, y, vx: x, vy: y };
  while (!fits(p) && p.y > -4) p.y--;
  p.vy = p.y - .6; p.home = p.y;
  game.piece = p; game.target = bestSpot(kind);
  game.fall = game.ground = 0;
}
const level = () => 1 + Math.floor(game.lines / 3);

// With falling off, a shape that climbed over blocks settles back to where it was waiting.
function settle(p) { if (!opts.fall) while (p.y < p.home && fits(p, p.x, p.y + 1)) p.y++; }
function touched() { game.hold = HOLD; game.ground = 0; game.idle = 0; }   // the shape waits while she is busy with it
function move(dx) {
  if (!playing()) return false;
  const p = game.piece;
  // If other blocks are in the way, climb over them instead of getting stuck.
  for (let y = p.y; y >= Math.min(p.y, -3); y--) {
    if (y < p.y && !fits(p, p.x, y)) break;
    if (fits(p, p.x + dx, y)) { p.x += dx; p.y = y; settle(p); touched(); sfx.move(); return true; }
  }
  touched(); return false;
}
function turn() {
  if (!playing()) return;
  const p = game.piece, rot = (p.rot + 1) % 4;
  const oldW = widthOf(TURNS[p.kind][p.rot]), newW = widthOf(TURNS[p.kind][rot]);
  const base = p.x + Math.trunc((oldW - newW) / 2);
  // Nudge sideways or up until the turned shape fits, so a turn always works.
  for (let up = 0; up <= 4; up++) for (const dx of [0, -1, 1, -2, 2]) {
    if (fits(p, base + dx, p.y - up, rot)) {
      p.x = base + dx; p.y -= up; p.rot = rot; p.spin = 1; settle(p); touched(); sfx.turn(); return;
    }
  }
}
function swap(i) {
  if (!playing()) return;
  const p = game.piece, centre = p.x + widthOf(TURNS[p.kind][p.rot]) / 2, kind = game.tray[i];
  game.tray[i] = p.kind;
  place(kind, centre, p.y);
  touched(); sfx.swap(); drawTray(); save();
  const c = cellsAt(kind, 0, game.piece.x, game.piece.y); c.forEach(([x, y]) => sparkle(x, y, 3));
}
function drop() {
  if (!playing()) return;
  game.piece.y = landing(game.piece); game.mode = 'drop'; game.anim = 0; sfx.drop();
}
// Where the shape, turned as it is now, should land for a tap at (tx, ty) in board cells.
function spotFor(p, tx, ty) {
  let best = null;
  const w = widthOf(TURNS[p.kind][p.rot]);
  for (let x = 0; x + w <= COLS; x++) {
    const from = { ...p, x, y: Math.min(p.y, p.home) };
    while (!fits(from) && from.y > -4) from.y--;
    if (!fits(from)) continue;
    const y = landing(from), cells = cellsAt(p.kind, p.rot, x, y);
    const under = cells.some(c => c[0] === Math.floor(tx) && c[1] === Math.floor(ty));
    // A spot covering the tapped square wins, then the one centred closest to the finger.
    const far = (under ? 0 : COLS) + Math.abs(x + w / 2 - tx);
    if (!best || far < best.far) best = { x, y, rot: p.rot, far };
  }
  return best;
}
// A tap on the shape turns it. A tap anywhere else on the board puts it there.
function tap(tx, ty) {
  if (!playing()) return;
  const p = game.piece, col = Math.floor(tx), row = Math.floor(ty);
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return;
  const has = cells => cells.some(c => c[0] === col && c[1] === row);
  const cells = cellsAt(p.kind, p.rot, p.x, p.y);
  if (has(cells)) return turn();
  let spot;
  if (helping() && has(game.target.cells)) {           // the gold outline: turn it to match, too
    const rot = TURNS[p.kind].findIndex(c => keyOf(c) === game.target.shape);
    const dy = Math.min(...game.target.cells.map(c => c[1]));
    spot = { x: game.target.x, y: dy, rot };
  } else {
    // Just beside the shape still counts as tapping it, for small fingers.
    const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]);
    if (tx > Math.min(...xs) - .4 && tx < Math.max(...xs) + 1.4 && ty > Math.min(...ys) - .4 && ty < Math.max(...ys) + 1.4) return turn();
    spot = spotFor(p, tx, ty);
  }
  if (!spot) return;
  Object.assign(p, { x: spot.x, y: spot.y, rot: spot.rot, spin: 0 });
  game.mode = 'drop'; game.anim = 0; sfx.drop();
}
function lock() {
  const p = game.piece, cells = cellsAt(p.kind, p.rot, p.x, p.y);
  const neat = game.target && keyOf(cells) === game.target.key;
  cells.forEach(([x, y]) => { if (y >= 0) game.grid[y][x] = p.kind; });
  sfx.land();
  if (neat) { game.score += 5; cells.forEach(([x, y]) => sparkle(x, y, 4)); }
  game.score += 5;
  game.rows = game.grid.map((r, y) => r.every(Boolean) ? y : -1).filter(y => y >= 0);
  const left = game.grid.filter((r, y) => !game.rows.includes(y));
  // No game over: when the pile gets near the top, a rainbow clears the lower rows.
  const spare = ROWS - left.length;
  game.rescue = left.some((r, i) => i + spare < 2 && r.some(Boolean)) || cells.some(c => c[1] < 0);
  if (game.rescue) game.rows = [...new Set([...game.rows, ...Array.from({ length: 6 }, (_, i) => ROWS - 1 - i)])];
  if (game.rows.length) {
    game.mode = 'clear'; game.anim = 0; sfx.sweep();
  } else { game.mode = 'play'; newPiece(); }
  stats();
}
function finishClear() {
  const n = game.rows.length, before = level();
  game.grid = [...Array.from({ length: n }, () => Array(COLS).fill(null)), ...game.grid.filter((r, y) => !game.rows.includes(y))];
  if (!game.rescue) {
    game.lines += n; game.score += n * 50;
    [...$('stars').children].forEach(s => { s.classList.remove('pop'); void s.getBoundingClientRect(); s.classList.add('pop'); });
    if (level() > before) { sfx.level(); for (let i = 0; i < 40; i++) sparkle(Math.random() * COLS, Math.random() * ROWS, 1); }
    else sfx.clear();
  }
  game.rows = []; game.rescue = false; game.mode = 'play';
  stats(); newPiece();
}
function newGame() {
  Object.assign(game, { grid: emptyGrid(), piece: null, score: 0, lines: 0, rows: [], rescue: false, mode: 'play' });
  newPiece(); stats();
}
function save() { store.set('game', { grid: game.grid, kind: game.piece.kind, tray: game.tray, score: game.score, lines: game.lines }); }
function load() {
  const s = store.get('game');
  try {
    if (s && s.grid.length === ROWS && s.grid.every(r => r.length === COLS && r.every(c => c === null || SHAPES[c])) && SHAPES[s.kind] && s.tray.length === 3 && s.tray.every(k => SHAPES[k])) {
      Object.assign(game, { grid: s.grid, tray: s.tray, score: +s.score || 0, lines: +s.lines || 0 });
      place(s.kind, COLS >> 1, 0); drawTray(); stats(); return;
    }
  } catch {}
  newGame();
}

/* ---------- sound ---------- */
let ac;
function wakeSound() {
  if (!opts.sound) return;
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running') ac.resume(); } catch {}
}
function tone(f, at = 0, len = .12, vol = .1, type = 'sine', to = f) {
  if (!ac || !opts.sound || ac.state !== 'running') return;
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + len);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len + .02);
}
const sfx = {
  move: () => tone(420, 0, .06, .05), turn: () => tone(520, 0, .1, .08, 'sine', 700),
  swap: () => [523, 784].forEach((f, i) => tone(f, i * .07, .14, .09)),
  drop: () => tone(600, 0, .16, .07, 'sine', 240), land: () => tone(210, 0, .13, .13, 'triangle', 150),
  clear: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .09, .26, .1, 'triangle')),
  level: () => [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, i * .1, .34, .1, 'triangle')),
  sweep: () => [1319, 1175, 1047, 880, 784, 659].forEach((f, i) => tone(f, i * .08, .22, .05)),
};

/* ---------- drawing ---------- */
const cv = $('board'), cx = cv.getContext('2d');
let S = 30, F = 10, dpr = 1;
const bits = [];
function sparkle(x, y, n) {
  for (let i = 0; i < n; i++) bits.push({ x: x + Math.random(), y: y + Math.random(), vx: (Math.random() - .5) * 3, vy: -Math.random() * 3 - .5, t: 0, life: .5 + Math.random() * .5, c: ['#ffd66e', '#d3bfec', '#f9b9c2', '#a9ddd6'][Math.random() * 4 | 0], r: .1 + Math.random() * .12 });
}
function fit() {
  const box = $('boardbox'), land = innerWidth > innerHeight;
  dpr = Math.min(3, devicePixelRatio || 1);
  const h = box.clientHeight, w = land ? innerWidth * .4 : box.clientWidth;
  F = Math.max(6, Math.min(16, h * .022));
  S = Math.max(12, Math.floor(Math.min((w - 2 * F) / COLS, (h - 2 * F) / ROWS)));
  const W = S * COLS + 2 * F, H = S * ROWS + 2 * F;
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  cv.width = W * dpr; cv.height = H * dpr;
  drawTray();
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
function block(c, x, y, s, kind, face = 0) {
  const { fill, edge } = SHAPES[kind], g = s * .03, w = s - 2 * g;
  c.lineWidth = Math.max(1, s * .045);
  rr(c, x + g, y + g, w, w, s * .2); c.fillStyle = edge; c.globalAlpha *= .55; c.fill(); c.globalAlpha /= .55;
  rr(c, x + g, y + g, w, w * .93, s * .2); c.fillStyle = fill; c.fill();
  rr(c, x + g, y + g, w, w, s * .2); c.strokeStyle = edge; c.stroke();
  c.fillStyle = '#ffffff99'; rr(c, x + s * .14, y + s * .1, s * .3, s * .09, s * .05); c.fill();
  // face: 0 smiling, 1 blinking, 2 surprised
  c.fillStyle = c.strokeStyle = '#7b5348'; c.lineWidth = Math.max(1, s * .045); c.lineCap = 'round';
  for (const ex of [.31, .69]) {
    c.beginPath();
    if (face === 1) { c.arc(x + s * ex, y + s * .49, s * .055, .2, Math.PI - .2); c.stroke(); }
    else { c.arc(x + s * ex, y + s * .5, s * .052, 0, 7); c.fill(); }
  }
  c.beginPath();
  if (face === 2) { c.arc(x + s * .5, y + s * .63, s * .07, 0, 7); c.fill(); } else { c.arc(x + s * .5, y + s * .57, s * .09, .25, Math.PI - .25); c.stroke(); }
  c.fillStyle = '#f0808055'; for (const ex of [.2, .8]) { c.beginPath(); c.ellipse(x + s * ex, y + s * .6, s * .07, s * .045, 0, 0, 7); c.fill(); }
}
function star(c, x, y, r) {
  c.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, q = i % 2 ? r * .35 : r; c.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q); } c.fill();
}
const helping = () => opts.help && game.mode === 'play' && game.target && game.age > 1500;
function draw(now) {
  const c = cx, W = S * COLS, H = S * ROWS;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W + 2 * F, H + 2 * F);
  rr(c, 1, 1, W + 2 * F - 2, H + 2 * F - 2, F * 1.6); c.fillStyle = '#fdeac8'; c.fill(); c.strokeStyle = '#dcb79c'; c.lineWidth = 2; c.stroke();
  c.translate(F, F);
  rr(c, -1, -1, W + 2, H + 2, F * .7); c.fillStyle = '#fffcf0'; c.fill(); c.stroke();
  c.save(); rr(c, 0, 0, W, H, F * .6); c.clip();
  c.strokeStyle = '#ecdccb'; c.lineWidth = 1; c.setLineDash([4, 3]); c.beginPath();
  for (let x = 1; x < COLS; x++) { c.moveTo(x * S, 0); c.lineTo(x * S, H); }
  for (let y = 1; y < ROWS; y++) { c.moveTo(0, y * S); c.lineTo(W, y * S); }
  c.stroke(); c.setLineDash([]);

  const sweep = game.anim / 750;                       // 0 to 1 across the row, right to left
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const k = game.grid[y][x]; if (!k) continue;
    if (game.rows.includes(y)) {
      const q = Math.max(0, Math.min(1, (sweep * 1.5 - (COLS - 1 - x) / COLS) * 2.5));
      if (q >= 1) continue;
      const s = S * (1 - q); c.globalAlpha = 1 - q; block(c, x * S + (S - s) / 2, y * S + (S - s) / 2 - q * S * .3, s, k, 2); c.globalAlpha = 1;
    } else block(c, x * S, y * S, S, k, (now / 130 + x * 7 + y * 13 | 0) % 43 === 0 ? 1 : 0);
  }
  const p = game.piece;
  if (p && (game.mode === 'play' || game.mode === 'start' || game.mode === 'drop')) {
    const at = cellsAt(p.kind, p.rot, p.x, landing(p)), neat = game.target && keyOf(at) === game.target.key;
    if (helping() && !neat) {
      const a = .55 + .35 * Math.sin(now / 260);
      for (const [x, y] of game.target.cells) {
        rr(c, x * S + 3, y * S + 3, S - 6, S - 6, S * .2); c.fillStyle = '#ffe08a55'; c.fill();
        c.strokeStyle = `rgba(240,170,60,${a})`; c.lineWidth = 2.5; c.stroke();
        c.fillStyle = `rgba(245,180,70,${a})`; star(c, (x + .5) * S, (y + .5) * S, S * .22);
      }
    }
    if (game.mode !== 'drop') for (const [x, y] of at) {
      rr(c, x * S + 2.5, y * S + 2.5, S - 5, S - 5, S * .2);
      c.globalAlpha = .5; c.fillStyle = neat && opts.help ? '#ffe08a' : SHAPES[p.kind].fill; c.fill(); c.globalAlpha = 1;
      c.strokeStyle = neat && opts.help ? '#f0aa3c' : SHAPES[p.kind].edge; c.lineWidth = 2; c.setLineDash([5, 4]); c.stroke(); c.setLineDash([]);
    }
    const cells = TURNS[p.kind][p.rot], w = widthOf(cells), h = Math.max(...cells.map(q => q[1])) + 1;
    c.save(); c.translate((p.vx + w / 2) * S, (p.vy + h / 2) * S);
    if (p.spin) c.rotate(-p.spin * Math.PI / 2);
    for (const [x, y] of cells) block(c, (x - w / 2) * S, (y - h / 2) * S, S, p.kind, (now / 140 | 0) % 29 === 0 ? 1 : 0);
    c.restore();
  }
  if (game.mode === 'clear') {                         // a rainbow of stars sweeps the rows away
    const fx = (1.15 - sweep * 1.5) * W;
    for (const y of game.rows) for (let i = 0; i < 14; i++) {
      const u = i / 14, wob = Math.sin(now / 60 + i * 2 + y) * S * .16;
      c.globalAlpha = (1 - u) * .8; c.fillStyle = ['#f9a8b8', '#ffc08a', '#ffd66e', '#a9dd9d', '#93cdf0', '#c5a8ee'][i % 6];
      star(c, fx + u * S * 3.2, (y + .5) * S + wob, S * (.55 - u * .3));
    }
    c.globalAlpha = 1;
  }
  c.restore();
  for (const b of bits) { c.globalAlpha = 1 - b.t / b.life; c.fillStyle = b.c; star(c, b.x * S, b.y * S, b.r * S * 1.6); } c.globalAlpha = 1;
}

/* ---------- panels ---------- */
for (let i = 0; i < 3; i++) {
  $('stars').insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path class="star" stroke-linejoin="round" d="M12 2.500l2.900 6 6.600.9-4.800 4.600 1.200 6.500L12 17.400 6.100 20.500l1.200-6.500L2.500 9.400l6.600-.9z"/></svg>');
  const b = document.createElement('button'); b.className = 'slot'; b.setAttribute('aria-label', 'Swap to shape ' + (i + 1));
  b.append(document.createElement('canvas')); $('tray').append(b); press(b, () => swap(i));
}
function drawTray() {
  document.querySelectorAll('.slot').forEach((b, i) => {
    const k = game.tray[i]; if (!k) return;
    const c = b.firstChild, w = b.clientWidth - 14, h = b.clientHeight - 10, x = c.getContext('2d'), cells = TURNS[k][0];
    c.width = w * dpr; c.height = h * dpr; c.style.width = w + 'px'; c.style.height = h + 'px'; x.scale(dpr, dpr);
    const cw = widthOf(cells), ch = Math.max(...cells.map(q => q[1])) + 1, s = Math.min(w / 4, h / 2);
    for (const [a, d] of cells) block(x, (w - cw * s) / 2 + a * s, (h - ch * s) / 2 + d * s, s, k);
  });
}
function stats() {
  $('lv').textContent = level(); $('sc').textContent = game.score;
  document.querySelectorAll('.star').forEach((s, i) => s.classList.toggle('on', i < game.lines % 3));
}

/* ---------- input ---------- */
// Act on touch-down for instant response; keyboard "clicks" (detail 0) still work.
function press(el, fn, repeat) {
  let t; const stop = () => { clearTimeout(t); clearInterval(t); };
  el.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); wakeSound(); stop(); fn(); if (repeat) t = setTimeout(() => { t = setInterval(fn, 170); }, 380); });
  for (const n of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(n, stop);
  addEventListener('blur', stop);
  el.addEventListener('click', e => { if (e.detail === 0) fn(); });
}
press($('bL'), () => move(-1), true); press($('bR'), () => move(1), true);
press($('bT'), turn); press($('bD'), drop);
press($('pause'), pause); press($('reset'), askReset);

let drag = null;
const box = $('boardbox');
box.addEventListener('pointerdown', e => {
  if (drag || !playing()) return;
  wakeSound(); try { box.setPointerCapture(e.pointerId); } catch {}
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), col: game.piece.x, piece: game.piece, moved: false };
});
box.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id || game.mode !== 'play' || game.piece !== drag.piece) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.abs(dx) > Math.max(14, S * .45) && Math.abs(dx) > Math.abs(dy)) drag.moved = true;
  if (!drag.moved) return;
  const want = Math.max(0, Math.min(COLS - widthOf(TURNS[drag.piece.kind][drag.piece.rot]), drag.col + Math.round(dx / S)));
  for (let i = 0; i < COLS && game.piece.x !== want; i++) if (!move(Math.sign(want - game.piece.x))) break;
});
function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null;
  if (e.type === 'pointercancel' || game.piece !== d.piece || d.moved) return;
  const dy = e.clientY - d.y, dx = e.clientX - d.x, quick = performance.now() - d.at < 450;
  if (dy > S * 1.3 && dy > Math.abs(dx) * 1.5) { if (quick) drop(); }
  else if (Math.hypot(dx, dy) < 26) {
    const r = cv.getBoundingClientRect();
    tap((e.clientX - r.left - F) / S, (e.clientY - r.top - F) / S);
  }
}
box.addEventListener('pointerup', endDrag); box.addEventListener('pointercancel', endDrag);
addEventListener('keydown', e => {
  if (!$('settings').hidden) { if (e.key === 'Escape') closeSettings(); return; }
  if (!$('again').hidden) { if (e.key === 'Escape') { e.preventDefault(); closeReset(); } return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (game.mode === 'start') { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); begin(); } return; }
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { e.preventDefault(); if (!e.repeat) game.paused ? resume() : pause(); return; }
  if (game.paused) return;                             // Enter and Space still press the focused button
  const act = { ArrowLeft: () => move(-1), ArrowRight: () => move(1), ArrowUp: turn, ArrowDown: drop, ' ': turn, 1: () => swap(0), 2: () => swap(1), 3: () => swap(2) }[e.key];
  if (!act || (e.key === ' ' && document.activeElement.matches('button'))) return;
  e.preventDefault(); if (e.repeat && !/Left|Right/.test(e.key)) return; wakeSound(); act();
});
for (const n of ['gesturestart', 'contextmenu', 'dblclick']) addEventListener(n, e => e.preventDefault());
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

function begin() { wakeSound(); $('start').hidden = true; game.mode = 'play'; game.hold = 900; sfx.swap(); }
$('play').addEventListener('click', begin);

function pause() {
  if (game.mode === 'start' || game.paused) return;
  game.paused = true; drag = null; $('paused').hidden = false; $('resume').focus({ preventScroll: true });
}
function resume() { wakeSound(); game.paused = false; $('paused').hidden = true; $('resume').blur(); game.hold = 900; }
$('resume').addEventListener('click', resume);

// Reset asks first, in pictures, so a stray tap doesn't lose her game.
function askReset() {
  if (game.mode === 'start' || game.paused) return;
  game.paused = true; drag = null; $('again').hidden = false; $('keep').focus({ preventScroll: true });
}
function closeReset() { wakeSound(); game.paused = false; $('again').hidden = true; document.activeElement.blur(); game.hold = HOLD; }
$('keep').addEventListener('click', closeReset);
$('restart').addEventListener('click', () => { newGame(); closeReset(); sfx.swap(); });

// Grown-up settings: hold for a second on a touch screen, so little fingers don't open it.
let gearT;
const openSettings = () => { drag = null; $('settings').hidden = false; showOpts(); };
const closeSettings = () => { $('settings').hidden = true; };
$('gear').addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return openSettings(); clearTimeout(gearT); gearT = setTimeout(openSettings, 900); });
for (const n of ['pointerup', 'pointerleave', 'pointercancel']) $('gear').addEventListener(n, () => clearTimeout(gearT));
$('gear').addEventListener('click', e => { if (e.detail === 0) openSettings(); });
function showOpts() {
  [...$('speed').children].forEach((b, i) => b.setAttribute('aria-pressed', i === opts.speed));
  for (const [id, k] of [['oFall', 'fall'], ['oHelp', 'help'], ['oSound', 'sound']]) { $(id).textContent = opts[k] ? 'On' : 'Off'; $(id).setAttribute('aria-pressed', opts[k]); }
  $('speedbox').hidden = !opts.fall;
  store.set('opts', opts);
}
[...$('speed').children].forEach((b, i) => b.addEventListener('click', () => { opts.speed = i; showOpts(); }));
$('oFall').addEventListener('click', () => { opts.fall = !opts.fall; game.fall = game.ground = 0; showOpts(); });
$('oHelp').addEventListener('click', () => { opts.help = !opts.help; showOpts(); });
$('oSound').addEventListener('click', () => { opts.sound = !opts.sound; showOpts(); wakeSound(); });
$('oNew').addEventListener('click', () => { newGame(); closeSettings(); });
$('oBack').addEventListener('click', closeSettings);

/* ---------- main loop ---------- */
function step(dt) {
  if (game.mode === 'clear') { if ((game.anim += dt) > 850) finishClear(); return; }
  if (game.mode === 'drop') { if ((game.anim += dt) > 170) lock(); return; }
  if (game.mode !== 'play') return;
  game.age += dt;
  if (drag) { game.ground = 0; return; }
  if (game.hold > 0) { game.hold -= dt; return; }
  if (!opts.fall) return;                              // the shape waits for her
  if (fits(game.piece, game.piece.x, game.piece.y + 1)) {
    game.ground = 0;
    if ((game.fall += dt) >= SPEEDS[opts.speed]) { game.fall = 0; game.piece.y++; }
  } else if ((game.ground += dt) > SETTLE) lock();
}
function guide() {
  const p = game.piece, on = helping() && !drag;
  const turned = on && keyOf(TURNS[p.kind][p.rot]) === game.target.shape;
  $('bT').classList.toggle('glow', on && !turned);
  $('bL').classList.toggle('glow', turned && p.x > game.target.x);
  $('bR').classList.toggle('glow', turned && p.x < game.target.x);
  $('bD').classList.toggle('glow', !opts.fall && turned && p.x === game.target.x);
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(50, now - last); last = now;
  if ($('settings').hidden && !game.paused) step(dt);
  const p = game.piece;
  if (p) { const e = 1 - Math.exp(-dt / 55); p.vx += (p.x - p.vx) * e; p.vy += (p.y - p.vy) * e; if (p.spin && (p.spin -= dt / 130) < 0) p.spin = 0; }
  for (let i = bits.length; i--;) { const b = bits[i]; b.t += dt / 1000; b.x += b.vx * dt / 1000; b.y += b.vy * dt / 1000; b.vy += 5 * dt / 1000; if (b.t > b.life) bits.splice(i, 1); }
  guide(); draw(now); requestAnimationFrame(frame);
}
new ResizeObserver(fit).observe(box);
addEventListener('resize', fit);
document.addEventListener('visibilitychange', () => { drag = null; if (!document.hidden) last = performance.now(); });
for (const [x, y, k] of [[1, 0, 'T'], [0, 1, 'Z'], [1, 1, 'O'], [2, 1, 'I']]) block($('hello').getContext('2d'), x * 200, y * 200, 200, k);
load(); game.mode = 'start'; fit(); requestAnimationFrame(frame);

if ('serviceWorker' in navigator && isSecureContext && location.protocol !== 'file:' && window.top === window) navigator.serviceWorker.register('sw.js').catch(() => {});
