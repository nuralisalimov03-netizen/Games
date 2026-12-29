'use strict';

const TILE = 36, COLS = 40, ROWS = 24;
const DAY_LENGTH = 300, LESSON_TIME = 40, BREAK_TIME = 12;

const canvas = document.getElementById('cv');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);

const WALKABLE = new Set(['.', 'D', 'E', 'F', 'C']);
const CLASS_ZONES = ['class1', 'class2'];
const EMOTES = ['😀', '😂', '🔥', '💀', '🤡', '😎'];

let grid = buildMap();
let npcs = [];
let mode = 'menu';
let paused = false;
let dayTime = DAY_LENGTH;
let phaseT = LESSON_TIME;
let isLesson = true;
let adminAngry = false;
let currentAction = null;
let remotePlayers = [];
let playerName = 'Школяр';
let emote = null;
let emoteIdx = 0;

const player = {
  x: 2.5, y: 12.5, dir: 0, speed: 3.4,
  hidden: false, hasKeys: false,
  hunger: 30, cool: 0, calls: 0, remarks: 0
};

function buildMap() {
  const g = Array.from({ length: ROWS }, () => Array(COLS).fill('#'));
  const carve = (x1, y1, x2, y2, c = '.') => {
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) g[y][x] = c;
    }
  };
  carve(1, 11, 38, 12, '.');
  carve(2, 2, 11, 9, '.');
  g[10][6] = 'D';
  carve(14, 2, 23, 9, '.');
  g[10][18] = 'D';
  carve(26, 2, 37, 9, '.');
  g[10][31] = 'D';
  carve(2, 14, 11, 21, '.');
  g[13][6] = 'D';
  carve(14, 14, 23, 21, '.');
  g[13][18] = 'L';
  carve(26, 14, 37, 21, '.');
  g[13][31] = 'L';
  g[11][1] = 'E';
  g[12][1] = 'E';
  for (let x = 3; x <= 10; x++) g[1][x] = 'B';
  for (let x = 15; x <= 22; x++) g[1][x] = 'B';
  for (const x of [4, 7, 10]) for (const y of [4, 6, 8]) g[y][x] = 'S';
  for (const x of [16, 19, 22]) for (const y of [4, 6, 8]) g[y][x] = 'S';
  g[2][6] = 'T';
  g[2][18] = 'T';
  for (let x = 27; x <= 36; x++) g[3][x] = 'F';
  g[6][29] = 'S';
  g[6][33] = 'S';
  g[8][29] = 'S';
  g[8][33] = 'S';
  g[20][21] = 'C';
  g[17][31] = 'C';
  return g;
}

function makeNPCs() {
  const teacher = (name, classId, x, y, lessonPts, breakPts) => ({
    name, kind: 'teacher', classId, x, y, dir: 0,
    state: 'patrol', target: null, wp: 0, speed: 1.1, see: 0, waitT: 0,
    lessonPts, breakPts, corridorGuard: false
  });
  return [
    teacher('Учитель А', 'class1', 3.5, 3.5,
      [[3.5, 3.5], [10.5, 3.5], [6.5, 8.5]],
      [[6.5, 11.5], [31.5, 11.5], [31.5, 3.5]]),
    teacher('Учитель Б', 'class2', 15.5, 3.5,
      [[15.5, 3.5], [22.5, 3.5], [18.5, 8.5]],
      [[18.5, 11.5], [6.5, 11.5], [6.5, 3.5]]),
    Object.assign(teacher('Дежурный', null, 3.5, 11.5,
      [[3.5, 11.5], [36.5, 11.5]],
      [[31.5, 11.5], [31.5, 3.5]]), { corridorGuard: true }),
    {
      name: 'Охранник', kind: 'guard', x: 4.5, y: 11.5, dir: 0,
      state: 'patrol', target: null, wp: 0, speed: 1.0, see: 0, waitT: 0,
      lessonPts: [[3.5, 11.5], [9.5, 11.5]], breakPts: [[3.5, 11.5], [9.5, 11.5]]
    },
    { name: 'Завуч', kind: 'admin', x: 6.5, y: 16.5, dir: 0, state: 'idle' },
    { name: 'Директор', kind: 'admin', x: 18.5, y: 16.5, dir: 0, state: 'idle' }
  ];
}

function tileAt(x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return '#';
  return grid[ty][tx];
}

function blocksSight(ch) {
  return ch === '#' || ch === 'B' || ch === 'S' || ch === 'T' || ch === 'L';
}

function canWalkTile(ch) {
  if (ch === 'L') return player.hasKeys;
  return WALKABLE.has(ch);
}

function canStand(x, y, r) {
  return canWalkTile(tileAt(x - r, y - r)) && canWalkTile(tileAt(x + r, y - r)) &&
    canWalkTile(tileAt(x - r, y + r)) && canWalkTile(tileAt(x + r, y + r));
}

function tryMove(o, vx, vy) {
  const r = 0.28;
  if (canStand(o.x + vx, o.y, r)) o.x += vx;
  if (canStand(o.x, o.y + vy, r)) o.y += vy;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function los(x1, y1, x2, y2) {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 4);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (blocksSight(tileAt(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t))) return false;
  }
  return true;
}

function angleDiff(a, b) {
  return Math.abs(((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
}

function canSee(n, tx, ty, range, halfAngle) {
  const dx = tx - n.x, dy = ty - n.y;
  const d = Math.hypot(dx, dy);
  if (d > range) return false;
  if (d > 0.01 && angleDiff(Math.atan2(dy, dx), n.dir) > halfAngle) return false;
  return los(n.x, n.y, tx, ty);
}

function moveToward(o, tx, ty, speed, dt) {
  const dx = tx - o.x, dy = ty - o.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.001) return;
  o.dir = Math.atan2(dy, dx);
  tryMove(o, dx / d * speed * dt, dy / d * speed * dt);
}

function playerZone() {
  const zones = [
    ['class1', 2, 2, 11, 9], ['class2', 14, 2, 23, 9], ['canteen', 26, 2, 37, 9],
    ['zavuch', 2, 14, 11, 21], ['dir', 14, 14, 23, 21], ['gym', 26, 14, 37, 21]
  ];
  for (const [id, x1, y1, x2, y2] of zones) {
    if (player.x >= x1 && player.x <= x2 + 1 && player.y >= y1 && player.y <= y2 + 1) return id;
  }
  return 'corridor';
}

function nearTile(ch, range) {
  const px = Math.floor(player.x), py = Math.floor(player.y);
  for (let y = py - 1; y <= py + 1; y++) {
    for (let x = px - 1; x <= px + 1; x++) {
      if (grid[y] && grid[y][x] === ch &&
        Math.hypot(x + 0.5 - player.x, y + 0.5 - player.y) < range) return { x, y };
    }
  }
  return null;
}

function detect(n, dt) {
  if (player.hidden || mode !== 'offline') return;
  const zone = playerZone();
  let bad = false;
  if (n.kind === 'teacher' && isLesson) {
    if (n.corridorGuard && zone === 'corridor') bad = true;
    else if (!n.corridorGuard && zone === n.classId) bad = true;
  } else if (n.kind === 'guard') {
    const d = dist(n, player);
    if (d < 3 && (player.hasKeys || d < 1.6)) bad = true;
  }
  const range = n.kind === 'guard' ? 4 : 6.5;
  if (bad && canSee(n, player.x, player.y, range, 0.6)) {
    n.see += dt;
    if (n.see > 0.5) {
      n.state = 'chase';
      n.see = 0;
      toast(n.name + ': «А ну-ка, стой!»');
    }
  } else {
    n.see = Math.max(0, n.see - dt);
  }
}

function updateNPC(n, dt) {
  if (n.kind === 'admin') return;
  const angry = adminAngry ? 1.15 : 1;
  if (n.state === 'chase') {
    if (player.hidden || dist(n, player) > 10) {
      n.state = 'patrol';
      n.see = 0;
      n.target = null;
    } else {
      moveToward(n, player.x, player.y, 3.6 * angry, dt);
      if (dist(n, player) < 0.7) caught(n);
      return;
    }
  }
  if (n.state === 'investigate') {
    n.waitT -= dt;
    if (n.target && dist(n, n.target) > 0.5) moveToward(n, n.target.x, n.target.y, 2.4, dt);
    else n.target = null;
    if (n.waitT <= 0) {
      n.state = 'patrol';
      n.target = null;
    }
  } else {
    const pts = isLesson ? n.lessonPts : n.breakPts;
    const p = pts[n.wp % pts.length];
    if (Math.hypot(p[0] - n.x, p[1] - n.y) < 0.3) n.wp++;
    else moveToward(n, p[0], p[1], n.speed * angry, dt);
  }
  detect(n, dt);
}

function caught(n) {
  player.x = 2.5;
  player.y = 12.5;
  player.hidden = false;
  player.remarks++;
  player.cool = Math.max(0, player.cool - 5);
  toast('Поймали! ' + n.name + ': +1 замечание, -5 крутости');
  for (const n2 of npcs) {
    if (n2.kind !== 'admin') {
      n2.state = n2.kind === 'admin' ? 'idle' : 'patrol';
      n2.target = null;
      n2.see = 0;
    }
  }
}

const keysDown = {};
const joyVec = { x: 0, y: 0 };

function updatePlayer(dt) {
  if (player.hidden || paused) return;
  let vx = 0, vy = 0;
  if (keysDown['a'] || keysDown['arrowleft']) vx--;
  if (keysDown['d'] || keysDown['arrowright']) vx++;
  if (keysDown['w'] || keysDown['arrowup']) vy--;
  if (keysDown['s'] || keysDown['arrowdown']) vy++;
  vx += joyVec.x;
  vy += joyVec.y;
  const len = Math.hypot(vx, vy);
  if (len > 0.05) {
    vx /= Math.max(1, len);
    vy /= Math.max(1, len);
    const sp = player.speed * (player.hunger > 80 ? 0.65 : 1) * dt;
    player.dir = Math.atan2(vy, vx);
    tryMove(player, vx * sp, vy * sp);
  }
}

function computeAction() {
  if (mode !== 'offline') return null;
  if (player.hidden) return { id: 'unhide', label: '🚶 Выйти' };
  const admin = npcs.find(n => n.kind === 'admin' && dist(n, player) < 1.8);
  if (admin) return { id: 'talk', label: '💬 Поговорить', npc: admin };
  if (!player.hasKeys) {
    const g = npcs.find(n => n.kind === 'guard');
    if (g && dist(g, player) < 1.6) {
      const a = Math.atan2(player.y - g.y, player.x - g.x);
      if (angleDiff(a, g.dir) > 1.9) return { id: 'steal', label: '🔑 Тырить ключи' };
    }
  }
  if (nearTile('L', 1.6)) return { id: 'open', label: '🚪 Открыть дверь' };
  if (nearTile('C', 1.6)) return { id: 'collect', label: '📂 Забрать папку' };
  if (nearTile('F', 1.6)) return { id: 'eat', label: '🍔 Поесть' };
  const zone = playerZone();
  if (CLASS_ZONES.includes(zone) && nearTile('S', 1.6)) return { id: 'hide', label: '🤫 Под парту' };
  if (CLASS_ZONES.includes(zone) && isLesson) return { id: 'cheat', label: '✍️ Списать' };
  return null;
}

function doAction() {
  if (paused || !currentAction) return;
  const a = currentAction;
  if (a.id === 'unhide') {
    player.hidden = false;
    toast('Ты вышел из-под парты');
  } else if (a.id === 'hide') {
    player.hidden = true;
    toast('Сидишь под партой. Тихо... 🤫');
  } else if (a.id === 'eat') {
    player.hunger = Math.max(0, player.hunger - 40);
    toast('Поел в столовой 🍔');
  } else if (a.id === 'cheat') {
    player.cool += 3;
    toast('+3 крутости. Списал! ✍️');
    const zone = playerZone();
    for (const n of npcs) {
      if (n.kind === 'teacher' && n.classId === zone && dist(n, player) < 5 &&
        los(n.x, n.y, player.x, player.y)) n.see += 0.4;
    }
  } else if (a.id === 'steal') {
    player.hasKeys = true;
    player.cool += 10;
    toast('Ключи твои! 🔑 +10 крутости');
    const g = npcs.find(n => n.kind === 'guard');
    if (g) {
      g.state = 'investigate';
      g.target = { x: player.x, y: player.y };
      g.waitT = 5;
    }
  } else if (a.id === 'open') {
    const d = nearTile('L', 1.6);
    if (!d) return;
    if (player.hasKeys) {
      grid[d.y][d.x] = 'D';
      player.cool += 5;
      toast('Дверь открыта! +5 крутости');
    } else {
      toast('Заперто. Нужны ключи охранника 🔒');
    }
  } else if (a.id === 'collect') {
    const c = nearTile('C', 1.6);
    if (c) {
      grid[c.y][c.x] = '.';
      player.cool += 25;
      toast('Папка забрана! +25 крутости 📂');
    }
  } else if (a.id === 'talk') {
    openDialog(a.npc);
  }
}

function secondAction() {
  if (paused) return;
  if (mode === 'offline' && player.hidden && CLASS_ZONES.includes(playerZone())) {
    player.hunger = Math.max(0, player.hunger - 40);
    toast('Ням-ням под партой 😋');
    if (Math.random() < 0.25) {
      const t = npcs.find(n => n.kind === 'teacher' && n.classId === playerZone());
      if (t) {
        t.state = 'investigate';
        t.target = { x: player.x, y: player.y };
        t.waitT = 4;
      }
    }
    return;
  }
  emoteCycle();
}

function emoteCycle() {
  emote = { t: EMOTES[emoteIdx++ % EMOTES.length], until: Date.now() + 2000 };
  if (mode === 'online') Net.sendEvent({ kind: 'emote', em: emote.t });
}

let actx = null;

function soundSynth() {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const melodies = [
      [523, 659, 784, 1046],
      [392, 523, 659, 784],
      [440, 554, 659, 880]
    ];
    const m = melodies[Math.floor(Math.random() * melodies.length)];
    const t0 = actx.currentTime;
    m.forEach((f, i) => {
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = 'square';
      o.frequency.value = f;
      o.connect(g);
      g.connect(actx.destination);
      g.gain.setValueAtTime(0.0001, t0 + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.2, t0 + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.12 + 0.11);
      o.start(t0 + i * 0.12);
      o.stop(t0 + i * 0.12 + 0.12);
    });
  } catch (e) {}
}

function playSound() {
  if (paused) return;
  soundSynth();
  if (mode === 'offline') {
    for (const n of npcs) {
      if ((n.kind === 'teacher' || n.kind === 'guard') && dist(n, player) < 9) {
        n.state = 'investigate';
        n.target = { x: player.x, y: player.y };
        n.waitT = 4;
      }
    }
    toast('📱 Мем-звук! Учителя идут проверить...');
  } else if (mode === 'online') {
    Net.sendEvent({ kind: 'sound' });
  }
}

const DIALOG_LINES = {
  'Завуч': [
    'Что за шум в коридоре? Кому ещё нужны родители на линовке?',
    'Я видел лучше поведение у восьмиклассников на перемене.'
  ],
  'Директор': [
    'Я знаю каждого ученика в лицо. Даже тебя, пранкер.',
    'Разговор короткий: или ты исправляешься, или родители.'
  ]
};

function openDialog(n) {
  paused = true;
  const lines = DIALOG_LINES[n.name] || ['...'];
  $('dialogText').textContent = n.name + ': «' + lines[Math.floor(Math.random() * lines.length)] + '»';
  $('dialog').classList.remove('hidden');
  $('btnGross').onclick = () => {
    player.cool += 15;
    player.calls++;
    adminAngry = true;
    toast('Нагрубил! +15 крутости, но родителей вызвали 😈');
    closeDialog();
  };
  $('btnExplain').onclick = () => {
    const chance = 0.4 + player.cool / 200;
    if (Math.random() < chance) {
      toast('Объяснился. Пронесло! 🙄');
    } else {
      player.calls++;
      toast('Не поверили... вызов родителей 📞');
    }
    closeDialog();
  };
}

function closeDialog() {
  $('dialog').classList.add('hidden');
  paused = false;
}

let toastTimer = null;

function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

window.addEventListener('resize', resize);
resize();

function drawTile(ch, x, y) {
  const px = x * TILE, py = y * TILE;
  if (ch === '#') {
    ctx.fillStyle = '#37474f';
    ctx.fillRect(px, py, TILE, TILE);
    return;
  }
  if (ch === 'B') {
    ctx.fillStyle = '#37474f';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = '#1b5e20';
    ctx.fillRect(px + 3, py + 8, TILE - 6, TILE - 16);
    return;
  }
  ctx.fillStyle = '#d8cfc0';
  ctx.fillRect(px, py, TILE, TILE);
  if (ch === 'D') {
    ctx.fillStyle = '#8d6e63';
    ctx.fillRect(px + 6, py + 2, TILE - 12, TILE - 4);
  } else if (ch === 'L') {
    ctx.fillStyle = '#c62828';
    ctx.fillRect(px + 6, py + 2, TILE - 12, TILE - 4);
    ctx.font = TILE * 0.5 + 'px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🔒', px + TILE / 2, py + TILE / 2);
  } else if (ch === 'E') {
    ctx.fillStyle = '#2e7d32';
    ctx.fillRect(px + 4, py + 2, TILE - 8, TILE - 4);
  } else if (ch === 'F') {
    ctx.fillStyle = '#ef6c00';
    ctx.fillRect(px + 2, py + 6, TILE - 4, TILE - 12);
  } else if (ch === 'S') {
    ctx.fillStyle = '#8d6e63';
    ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6);
  } else if (ch === 'T') {
    ctx.fillStyle = '#5d4037';
    ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
  } else if (ch === 'C') {
    ctx.font = TILE * 0.7 + 'px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('📂', px + TILE / 2, py + TILE / 2);
  }
}

function drawVision(n) {
  const px = n.x * TILE, py = n.y * TILE;
  const range = (n.kind === 'guard' ? 4 : 6.5) * TILE;
  ctx.fillStyle = n.state === 'chase' ? 'rgba(255,60,60,0.15)' : 'rgba(255,200,60,0.09)';
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.arc(px, py, range, n.dir - 0.6, n.dir + 0.6);
  ctx.closePath();
  ctx.fill();
}

function drawNPC(n) {
  if (n.kind !== 'admin') drawVision(n);
  const px = n.x * TILE, py = n.y * TILE;
  ctx.fillStyle = n.kind === 'admin' ? '#7e57c2' : n.kind === 'guard' ? '#546e7a' : '#e53935';
  ctx.beginPath();
  ctx.arc(px, py, TILE * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = TILE * 0.5 + 'px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const emoji = n.kind === 'admin' ? '🧑‍💼' : n.kind === 'guard' ? '👮' : '🧑‍🏫';
  ctx.fillText(emoji, px, py);
  if (n.state === 'chase') {
    ctx.fillStyle = '#fff';
    ctx.font = TILE * 0.45 + 'px sans-serif';
    ctx.fillText('!', px, py - TILE * 0.6);
  }
}

function drawPlayerFigure(x, y, color, emoji, name, em) {
  const px = x * TILE, py = y * TILE;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(px, py, TILE * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = TILE * 0.5 + 'px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, px, py);
  if (name) {
    ctx.fillStyle = '#fff';
    ctx.font = '12px sans-serif';
    ctx.fillText(name, px, py - TILE * 0.6);
  }
  if (em && em.until > Date.now()) {
    ctx.font = TILE * 0.6 + 'px serif';
    ctx.fillText(em.t, px + TILE * 0.5, py - TILE * 0.4);
  }
}

function draw() {
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = '#111118';
  ctx.fillRect(0, 0, w, h);
  let cx = player.x * TILE - w / 2;
  let cy = player.y * TILE - h / 2;
  cx = COLS * TILE > w ? Math.max(0, Math.min(COLS * TILE - w, cx)) : (COLS * TILE - w) / 2;
  cy = ROWS * TILE > h ? Math.max(0, Math.min(ROWS * TILE - h, cy)) : (ROWS * TILE - h) / 2;
  ctx.save();
  ctx.translate(-cx, -cy);
  const x0 = Math.max(0, Math.floor(cx / TILE) - 1);
  const x1 = Math.min(COLS - 1, Math.ceil((cx + w) / TILE) + 1);
  const y0 = Math.max(0, Math.floor(cy / TILE) - 1);
  const y1 = Math.min(ROWS - 1, Math.ceil((cy + h) / TILE) + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) drawTile(grid[y][x], x, y);
  }
  if (mode === 'offline') {
    for (const n of npcs) drawNPC(n);
  }
  for (const p of remotePlayers) {
    drawPlayerFigure(p.x, p.y, '#43a047', '🧑‍🎓', p.name, p.e);
  }
  if (mode !== 'menu') {
    ctx.globalAlpha = player.hidden ? 0.45 : 1;
    drawPlayerFigure(player.x, player.y, '#1e88e5', '🧑‍🎓', null, emote);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function updateHUD() {
  if (mode !== 'offline' && mode !== 'online') return;
  $('hudCool').textContent = '😎 ' + player.cool;
  $('hudHunger').textContent = '🍽 ' + Math.round(player.hunger) + '%';
  $('hudCalls').textContent = '📞 ' + player.calls;
  $('hudRemarks').textContent = '⚠️ ' + player.remarks;
  if (mode === 'offline') {
    $('hudPhase').textContent = (isLesson ? '📚 Урок ' : '🔔 Перемена ') + Math.ceil(phaseT) + 'с';
    $('hudDay').textContent = '⏳ ' + Math.ceil(dayTime) + 'с';
    $('btnAction').style.visibility = currentAction ? 'visible' : 'hidden';
    if (currentAction) $('btnAction').textContent = currentAction.label;
    const eatHidden = player.hidden && CLASS_ZONES.includes(playerZone());
    $('btnSecond').textContent = eatHidden ? '🍔' : '😀';
  } else {
    $('hudPhase').textContent = '🌐 Онлайн';
    $('hudDay').textContent = '🔑 ' + Net.getRoomCode();
    $('btnAction').style.visibility = 'hidden';
    $('btnSecond').textContent = '😀';
  }
}

function endDay() {
  mode = 'end';
  const rank = player.cool >= 120 ? '🏆 Легенда школы'
    : player.cool >= 70 ? '😎 Крутой пранкер'
    : player.cool >= 30 ? '🙂 Обычный школяр'
    : '🐣 Новичок';
  $('endText').innerHTML =
    rank + '<br><br>😎 Крутость: ' + player.cool +
    '<br>📞 Вызовов родителей: ' + player.calls +
    '<br>⚠️ Замечаний: ' + player.remarks;
  $('end').classList.remove('hidden');
  $('btns').classList.add('hidden');
  $('joy').classList.add('hidden');
}

let lastTs = 0;

function loop(ts) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0);
  lastTs = ts;
  if (mode === 'offline' && !paused) {
    dayTime -= dt;
    phaseT -= dt;
    if (phaseT <= 0) {
      isLesson = !isLesson;
      phaseT = isLesson ? LESSON_TIME : BREAK_TIME;
      toast(isLesson ? '📚 Урок начался!' : '🔔 Перемена!');
    }
    player.hunger = Math.min(100, player.hunger + dt * 0.35);
    updatePlayer(dt);
    for (const n of npcs) updateNPC(n, dt);
    currentAction = computeAction();
    if (dayTime <= 0) endDay();
  } else if (mode === 'online' && !paused) {
    updatePlayer(dt);
  }
  updateHUD();
  if (mode !== 'menu') draw();
}

function startOffline() {
  grid = buildMap();
  npcs = makeNPCs();
  Object.assign(player, {
    x: 2.5, y: 12.5, dir: 0, hidden: false, hasKeys: false,
    hunger: 30, cool: 0, calls: 0, remarks: 0
  });
  dayTime = DAY_LENGTH;
  phaseT = LESSON_TIME;
  isLesson = true;
  adminAngry = false;
  remotePlayers = [];
  mode = 'offline';
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('joy').classList.remove('hidden');
  $('btns').classList.remove('hidden');
  toast('Добро пожаловать в школу 🏫 Не попадись!');
}

async function startOnline(hostIt) {
  playerName = $('nick').value.trim() || 'Школяр';
  const code = $('roomCode').value.trim();
  $('onlineStatus').textContent = 'Подключение...';
  try {
    if (hostIt) await Net.host();
    else {
      if (code.length < 4) throw new Error('Введи код комнаты');
      await Net.join(code);
    }
    npcs = [];
    remotePlayers = [];
    mode = 'online';
    $('menu').classList.add('hidden');
    $('onlinePanel').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('joy').classList.remove('hidden');
    $('btns').classList.remove('hidden');
    toast(hostIt ? 'Комната создана. Зови друзей! 🌐' : 'Ты в комнате 🌐');
  } catch (e) {
    $('onlineStatus').textContent = e.message;
  }
}

Net.configure({
  getState: () => ({ x: player.x, y: player.y, e: emote, name: playerName }),
  onStates: arr => {
    const myId = Net.myId();
    remotePlayers = arr.filter(p => p.id !== myId);
  },
  onEvent: ev => {
    if (ev.kind === 'sound') {
      soundSynth();
      toast('📱 Мем-звук от ' + (ev.name || 'друга'));
    }
  },
  onStatus: t => {
    $('onlineStatus').textContent = t;
  }
});

const joyEl = $('joy');
const knob = $('knob');
const JOY_R = 45;
let joyId = null;

function joyMove(t) {
  const r = joyEl.getBoundingClientRect();
  let dx = t.clientX - (r.left + r.width / 2);
  let dy = t.clientY - (r.top + r.height / 2);
  const d = Math.hypot(dx, dy);
  if (d > JOY_R) {
    dx = dx / d * JOY_R;
    dy = dy / d * JOY_R;
  }
  knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  joyVec.x = dx / JOY_R;
  joyVec.y = dy / JOY_R;
}

joyEl.addEventListener('touchstart', e => {
  joyId = e.changedTouches[0].identifier;
  joyMove(e.changedTouches[0]);
  e.preventDefault();
}, { passive: false });

joyEl.addEventListener('touchmove', e => {
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      joyMove(t);
      e.preventDefault();
    }
  }
}, { passive: false });

function joyEnd(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      joyId = null;
      joyVec.x = 0;
      joyVec.y = 0;
      knob.style.transform = 'translate(0,0)';
    }
  }
}

joyEl.addEventListener('touchend', joyEnd);
joyEl.addEventListener('touchcancel', joyEnd);

$('btnAction').addEventListener('pointerdown', e => {
  e.preventDefault();
  doAction();
});
$('btnSound').addEventListener('pointerdown', e => {
  e.preventDefault();
  playSound();
});
$('btnSecond').addEventListener('pointerdown', e => {
  e.preventDefault();
  secondAction();
});

window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keysDown[k] = true;
  if (e.repeat) return;
  if (k === ' ') doAction();
  else if (k === 'q') playSound();
  else if (k === 'e') secondAction();
});

window.addEventListener('keyup', e => {
  keysDown[e.key.toLowerCase()] = false;
});

$('btnOffline').onclick = startOffline;
$('btnOnline').onclick = () => {
  $('menu').classList.add('hidden');
  $('onlinePanel').classList.remove('hidden');
};
$('btnHowto').onclick = () => {
  $('menu').classList.add('hidden');
  $('howto').classList.remove('hidden');
};
$('btnHowtoBack').onclick = () => {
  $('howto').classList.add('hidden');
  $('menu').classList.remove('hidden');
};
$('btnOnlineBack').onclick = () => {
  $('onlinePanel').classList.add('hidden');
  $('menu').classList.remove('hidden');
};
$('btnHost').onclick = () => startOnline(true);
$('btnJoin').onclick = () => startOnline(false);
$('btnRestart').onclick = () => location.reload();

requestAnimationFrame(loop);
