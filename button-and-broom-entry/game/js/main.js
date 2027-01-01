// Button & Broom — a four-end curling duel against the teal skip.
// Red is you. Aim with the mouse, hold to charge weight, release to deliver,
// then scrub in front of the running stone to sweep it home.

import {
  SHEET, RINGS, makeStone, stepStones, anyMoving, applyHogRule,
  scoreEnd, shotStone, distToButton, simulate,
} from './physics.js';
import { chooseThrow } from './ai.js';
import * as sound from './audio.js';

const canvas = document.getElementById('ice');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;

const TEAMS = {
  red:  { name: 'You',  handle: '#c93a32', dark: '#8e2620', light: '#e8736a' },
  teal: { name: 'Teal', handle: '#0e7c86', dark: '#084f56', light: '#3fa8b2' },
};
const ENDS = 4;
const STONES_PER_END = 8;
const MIN_SPEED = 175, MAX_SPEED = 435;

const game = {
  phase: 'title',        // title | aim | charging | running | ai-wait | banner | over
  difficulty: 'league',
  end: 1,
  hammer: 'red',         // who throws last this end
  turn: 'red',
  thrown: { red: 0, teal: 0 },
  stones: [],
  score: { red: 0, teal: 0 },
  endScores: [],         // {red, teal} per finished end
  aimAngle: 0,
  spin: 1,
  charge: 0,
  chargeDir: 1,
  sweeping: false,
  sweepHeat: 0,          // how hard the brooms are working, for the trail
  brushMarks: [],        // glossy swept streaks left on the ice
  particles: [],
  message: '',
  aiTimer: 0,
  paused: false,
  counting: [],
  lastThrowTeam: null,
};

const mouse = { x: SHEET.teeX, y: SHEET.centreY, down: false, scrub: 0, lastX: 0, lastY: 0 };
const keys = new Set();

// ---------- match flow ----------

function startMatch() {
  game.end = 1;
  game.score = { red: 0, teal: 0 };
  game.endScores = [];
  game.hammer = 'red';
  startEnd();
}

function startEnd() {
  game.stones = [];
  game.thrown = { red: 0, teal: 0 };
  game.brushMarks = [];
  game.counting = [];
  // The team without hammer throws first.
  game.turn = game.hammer === 'red' ? 'teal' : 'red';
  game.message = game.turn === 'red'
    ? `End ${game.end} — you throw first, teal has hammer.`
    : `End ${game.end} — teal throws first, you have hammer.`;
  nextTurn();
}

function stonesLeft(team) {
  return STONES_PER_END - game.thrown[team];
}

function nextTurn() {
  if (stonesLeft('red') === 0 && stonesLeft('teal') === 0) { finishEnd(); return; }
  if (game.turn === 'red') {
    game.phase = 'aim';
    game.aimAngle = Math.atan2(SHEET.centreY - SHEET.centreY, SHEET.teeX - SHEET.hackX);
  } else {
    game.phase = 'ai-wait';
    game.aiTimer = 0.9;
  }
}

function deliver(team, angle, speed, spin) {
  const stone = makeStone(team, SHEET.hackX, SHEET.centreY);
  stone.vx = Math.cos(angle) * speed;
  stone.vy = Math.sin(angle) * speed;
  stone.spin = spin;
  stone.moving = true;
  game.stones.push(stone);
  game.thrown[team]++;
  game.lastThrowTeam = team;
  game.phase = 'running';
  game.sweeping = false;
  sound.release();
  return stone;
}

function finishThrow() {
  const delivered = game.stones[game.stones.length - 1];
  if (applyHogRule(game.stones, delivered)) {
    toast(delivered.team === 'red'
      ? 'Short of the hog line — stone removed.'
      : 'Teal came up short of the hog line.');
  }
  game.sweeping = false;
  game.turn = game.turn === 'red' ? 'teal' : 'red';
  const shot = shotStone(game.stones);
  if (shot) {
    game.message = shot.team === 'red'
      ? 'You are sitting shot stone.'
      : 'Teal is sitting shot stone.';
  }
  nextTurn();
}

function finishEnd() {
  const result = scoreEnd(game.stones);
  game.counting = result.counting.map((s) => s.id);
  const line = { red: 0, teal: 0 };
  if (result.team) {
    line[result.team] = result.points;
    game.score[result.team] += result.points;
    // Hammer passes to the team that did not score.
    game.hammer = result.team === 'red' ? 'teal' : 'red';
  }
  game.endScores.push(line);
  sound.chime(result.team === 'red');

  const title = result.team === null
    ? `End ${game.end} blanked`
    : result.team === 'red'
      ? `You score ${result.points}`
      : `Teal scores ${result.points}`;
  const body = result.team === null
    ? `No stones in the house. Hammer stays with ${game.hammer === 'red' ? 'you' : 'teal'}.\nScore: You ${game.score.red} — ${game.score.teal} Teal`
    : `${result.points === 1 ? 'One counter' : `${result.points} counters`} in the house.\nScore: You ${game.score.red} — ${game.score.teal} Teal`;

  if (game.end >= ENDS) {
    if (game.score.red === game.score.teal) {
      showBanner('All square', `${body}\nOne extra end decides it.`, () => { game.end++; startEnd(); });
    } else {
      game.phase = 'over';
      const won = game.score.red > game.score.teal;
      showBanner(won ? 'You win the match' : 'Teal takes the match',
        `${body}\n${won ? 'The button was yours all day.' : 'The teal skip read the ice better.'}`,
        () => { document.getElementById('title-screen').classList.remove('hidden'); game.phase = 'title'; });
    }
  } else {
    showBanner(title, body, () => { game.end++; startEnd(); });
  }
}

function showBanner(title, body, onOk) {
  game.phase = 'banner';
  document.getElementById('banner-title').textContent = title;
  document.getElementById('banner-body').textContent = body;
  const banner = document.getElementById('banner');
  banner.classList.remove('hidden');
  document.getElementById('banner-ok').onclick = () => {
    banner.classList.add('hidden');
    onOk();
  };
}

let toastTimer = null;
function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

// ---------- per-frame update ----------

function update(dt) {
  if (game.paused) return;

  if (game.phase === 'aim' || game.phase === 'charging') {
    // Mouse sets the line; arrow keys nudge it.
    const toMouse = Math.atan2(mouse.y - SHEET.centreY, Math.max(60, mouse.x - SHEET.hackX));
    game.aimAngle += (toMouse - game.aimAngle) * Math.min(1, dt * 14);
    if (keys.has('ArrowUp')) game.aimAngle -= dt * 0.12;
    if (keys.has('ArrowDown')) game.aimAngle += dt * 0.12;
    if (keys.has('q')) game.spin = -1;
    if (keys.has('e')) game.spin = 1;
  }

  if (game.phase === 'charging') {
    game.charge += game.chargeDir * dt * 0.85;
    if (game.charge >= 1) { game.charge = 1; game.chargeDir = -1; }
    if (game.charge <= 0) { game.charge = 0; game.chargeDir = 1; }
  }

  if (game.phase === 'ai-wait') {
    game.aiTimer -= dt;
    if (game.aiTimer <= 0) {
      const choice = chooseThrow(game.stones, 'teal', game.difficulty, {
        stonesLeftMine: stonesLeft('teal') - 1,
        stonesLeftTheirs: stonesLeft('red'),
      });
      game.message = choice.call;
      deliver('teal', choice.angle, choice.speed, choice.spin);
    }
  }

  if (game.phase === 'running') {
    // Sweeping: hold the mouse (or Space) and scrub. Scrub speed is heat.
    const scrubbing = mouse.down || keys.has(' ');
    game.sweepHeat = scrubbing
      ? Math.min(1, game.sweepHeat + mouse.scrub * 0.004 + dt * 1.6)
      : Math.max(0, game.sweepHeat - dt * 2.4);
    game.sweeping = scrubbing && game.sweepHeat > 0.25;
    mouse.scrub *= 0.6;

    const sweepTeam = game.lastThrowTeam;
    const events = stepStones(game.stones, dt, game.sweeping, sweepTeam);
    for (const ev of events) {
      if (ev.type === 'hit') {
        sound.clack(ev.force);
        spray(ev.x, ev.y, Math.min(16, 4 + ev.force / 22));
      }
    }
    const runner = game.stones[game.stones.length - 1];
    if (game.sweeping && runner.moving && !runner.removed) {
      game.brushMarks.push({
        x: runner.x + runner.vx * 0.14, y: runner.y + runner.vy * 0.14,
        angle: Math.atan2(runner.vy, runner.vx), heat: game.sweepHeat,
      });
      if (game.brushMarks.length > 340) game.brushMarks.shift();
    }
    if (!anyMoving(game.stones)) finishThrow();
  }

  // Particles and brush marks fade.
  for (const p of game.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.92; p.vy *= 0.92; p.life -= dt;
  }
  game.particles = game.particles.filter((p) => p.life > 0);

  const fastest = Math.max(0, ...game.stones.filter((s) => s.moving)
    .map((s) => Math.hypot(s.vx, s.vy)));
  sound.updateLoops(fastest, game.sweeping);
}

function spray(x, y, count) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = 30 + Math.random() * 110;
    game.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: 0.35 + Math.random() * 0.4, r: 1 + Math.random() * 2.2,
    });
  }
}

// ---------- input ----------

function canvasPos(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width * W,
    y: (event.clientY - rect.top) / rect.height * H,
  };
}

canvas.addEventListener('pointermove', (event) => {
  const pos = canvasPos(event);
  mouse.scrub += Math.hypot(pos.x - mouse.lastX, pos.y - mouse.lastY);
  mouse.x = pos.x; mouse.y = pos.y;
  mouse.lastX = pos.x; mouse.lastY = pos.y;
});

canvas.addEventListener('pointerdown', (event) => {
  sound.unlock();
  const pos = canvasPos(event);
  mouse.x = pos.x; mouse.y = pos.y; mouse.down = true;
  if (game.phase === 'aim') {
    game.phase = 'charging';
    game.charge = 0; game.chargeDir = 1;
  }
});

window.addEventListener('pointerup', () => {
  mouse.down = false;
  if (game.phase === 'charging') {
    const speed = MIN_SPEED + game.charge * (MAX_SPEED - MIN_SPEED);
    deliver('red', game.aimAngle, speed, game.spin);
    game.charge = 0;
  }
});

window.addEventListener('keydown', (event) => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  keys.add(key);
  if (key === ' ' && game.phase === 'aim') {
    event.preventDefault();
    game.phase = 'charging'; game.charge = 0; game.chargeDir = 1;
  }
  if (key === 'p') { game.paused = !game.paused; toast(game.paused ? 'Paused' : 'Back on the ice'); }
  if (key === 'm') { sound.setMuted(!sound.isMuted()); toast(sound.isMuted() ? 'Sound off' : 'Sound on'); }
  if (key === 'r' && game.phase !== 'title') { startMatch(); toast('New match'); }
});

window.addEventListener('keyup', (event) => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  keys.delete(key);
  if (key === ' ' && game.phase === 'charging') {
    const speed = MIN_SPEED + game.charge * (MAX_SPEED - MIN_SPEED);
    deliver('red', game.aimAngle, speed, game.spin);
    game.charge = 0;
  }
});

document.querySelectorAll('.difficulty button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.difficulty button').forEach((b) => b.classList.remove('chosen'));
    btn.classList.add('chosen');
    game.difficulty = btn.dataset.diff;
  });
});

document.getElementById('play').addEventListener('click', () => {
  sound.unlock();
  document.getElementById('title-screen').classList.add('hidden');
  startMatch();
});

// ---------- rendering ----------

// Pebble texture, baked once.
const pebble = (() => {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  for (let i = 0; i < 9000; i++) {
    const x = SHEET.left + Math.random() * (SHEET.right - SHEET.left);
    const y = SHEET.top + Math.random() * (SHEET.bottom - SHEET.top);
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.20)' : 'rgba(120,160,185,.16)';
    g.beginPath(); g.arc(x, y, 0.8 + Math.random() * 1.4, 0, Math.PI * 2); g.fill();
  }
  return c;
})();

function drawArena() {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#16303f'); grad.addColorStop(0.5, '#1d4256'); grad.addColorStop(1, '#122a38');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);

  // Crowd silhouettes behind the boards, top and bottom.
  for (const bandY of [18, H - 58]) {
    for (let x = 24; x < W - 10; x += 26) {
      const bob = Math.sin(x * 1.7 + bandY) * 2;
      ctx.fillStyle = `hsl(${(x * 7) % 360} 22% ${26 + (x % 5) * 4}%)`;
      ctx.beginPath(); ctx.arc(x, bandY + 16 + bob, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(x - 8, bandY + 22 + bob, 16, 14);
    }
  }
  // Boards.
  ctx.fillStyle = '#0d2230';
  ctx.fillRect(0, SHEET.top - 34, W, 22);
  ctx.fillRect(0, SHEET.bottom + 12, W, 22);
  ctx.fillStyle = '#e8a33d';
  ctx.fillRect(0, SHEET.top - 14, W, 3);
  ctx.fillRect(0, SHEET.bottom + 11, W, 3);
  ctx.fillStyle = 'rgba(234,244,248,.75)';
  ctx.font = '700 13px "Avenir Next", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('B U T T O N   &   B R O O M   C U R L I N G   C L U B', W / 2, SHEET.top - 19);
}

function drawSheet() {
  const ice = ctx.createLinearGradient(SHEET.left, 0, SHEET.right, 0);
  ice.addColorStop(0, '#dceef5'); ice.addColorStop(0.55, '#eef7fa'); ice.addColorStop(1, '#d8ecf4');
  ctx.fillStyle = ice;
  ctx.fillRect(SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top);
  ctx.drawImage(pebble, 0, 0);

  // House rings.
  for (const ring of RINGS) {
    ctx.fillStyle = ring.fill;
    ctx.beginPath(); ctx.arc(SHEET.teeX, SHEET.centreY, ring.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(16,34,46,.35)'; ctx.lineWidth = 1.5;
  for (const ring of RINGS) {
    ctx.beginPath(); ctx.arc(SHEET.teeX, SHEET.centreY, ring.r, 0, Math.PI * 2); ctx.stroke();
  }

  // Lines: centre, tee, hog, back.
  ctx.strokeStyle = 'rgba(46,111,183,.55)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(SHEET.left, SHEET.centreY); ctx.lineTo(SHEET.right, SHEET.centreY); ctx.stroke();
  ctx.strokeStyle = 'rgba(201,58,50,.75)'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(SHEET.hogX, SHEET.top); ctx.lineTo(SHEET.hogX, SHEET.bottom); ctx.stroke();
  ctx.strokeStyle = 'rgba(16,34,46,.5)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(SHEET.teeX, SHEET.top); ctx.lineTo(SHEET.teeX, SHEET.bottom); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(SHEET.backX, SHEET.top); ctx.lineTo(SHEET.backX, SHEET.bottom); ctx.stroke();
  ctx.strokeStyle = 'rgba(16,34,46,.65)'; ctx.lineWidth = 2;
  ctx.strokeRect(SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top);

  // Hack.
  ctx.fillStyle = '#33424c';
  ctx.fillRect(SHEET.hackX - 26, SHEET.centreY - 30, 10, 60);
  ctx.fillStyle = 'rgba(16,34,46,.55)';
  ctx.font = '600 11px "Avenir Next", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('HOG LINE', SHEET.hogX, SHEET.top + 16);
  ctx.fillText('BACK LINE', SHEET.backX, SHEET.top + 16);
  ctx.fillText('TEE', SHEET.teeX, SHEET.bottom - 8);
}

function drawBrushMarks() {
  for (const mark of game.brushMarks) {
    ctx.save();
    ctx.translate(mark.x, mark.y);
    ctx.rotate(mark.angle);
    ctx.fillStyle = `rgba(255,255,255,${0.10 + mark.heat * 0.22})`;
    // Two broom heads scrubbing either side of the stone's path.
    ctx.fillRect(-4, -30, 26, 13);
    ctx.fillRect(-4, 17, 26, 13);
    ctx.restore();
  }
}

function drawTrails() {
  for (const s of game.stones) {
    if (s.removed || s.trail.length < 2) continue;
    ctx.strokeStyle = TEAMS[s.team].handle + '55';
    ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.trail[0].x, s.trail[0].y);
    for (const p of s.trail) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
}

function drawStone(s, scale = 1, ox = 0, oy = 0) {
  const x = ox + s.x * scale, y = oy + s.y * scale, r = SHEET.stoneR * scale;
  const team = TEAMS[s.team];
  // Shadow.
  ctx.fillStyle = 'rgba(20,45,60,.28)';
  ctx.beginPath(); ctx.ellipse(x + 3 * scale, y + 5 * scale, r, r * 0.82, 0, 0, Math.PI * 2); ctx.fill();
  // Granite body with speckle.
  const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.2, x, y, r);
  body.addColorStop(0, '#f2f4f5'); body.addColorStop(0.65, '#c9d2d6'); body.addColorStop(1, '#8fa0a8');
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(40,60,72,.5)'; ctx.lineWidth = 1.2 * scale; ctx.stroke();
  ctx.fillStyle = 'rgba(70,90,100,.35)';
  for (let i = 0; i < 7; i++) {
    const a = s.id * 2.3 + i * 0.9;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72, 1.4 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  // Running band and handle, rotating with the stone's spin.
  ctx.strokeStyle = team.dark; ctx.lineWidth = 3 * scale;
  ctx.beginPath(); ctx.arc(x, y, r * 0.82, 0, Math.PI * 2); ctx.stroke();
  ctx.save();
  ctx.translate(x, y); ctx.rotate(s.angle);
  ctx.fillStyle = team.handle;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = team.light;
  ctx.fillRect(-r * 0.52, -r * 0.14, r * 1.04, r * 0.28);
  ctx.fillStyle = team.dark;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (game.counting.includes(s.id)) {
    ctx.strokeStyle = '#e8a33d'; ctx.lineWidth = 3 * scale;
    ctx.setLineDash([6 * scale, 5 * scale]);
    ctx.beginPath(); ctx.arc(x, y, r + 6 * scale, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawSweepers() {
  const runner = game.stones[game.stones.length - 1];
  if (game.phase !== 'running' || !runner || !runner.moving || runner.removed) return;
  const team = TEAMS[runner.team];
  const ahead = 34;
  const dir = Math.atan2(runner.vy, runner.vx);
  for (const side of [-1, 1]) {
    const bx = runner.x + Math.cos(dir) * ahead - Math.sin(dir) * side * 26;
    const by = runner.y + Math.sin(dir) * ahead + Math.cos(dir) * side * 26;
    const scrub = game.sweeping ? Math.sin(performance.now() / 28 + side) * 7 : 0;
    // Broom head and shaft.
    ctx.strokeStyle = '#7a5a34'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx + Math.cos(dir) * scrub, by + Math.sin(dir) * scrub);
    ctx.lineTo(bx - Math.cos(dir) * 30 + side * 8, by - Math.sin(dir) * 30 - side * 14);
    ctx.stroke();
    ctx.fillStyle = team.handle;
    ctx.save();
    ctx.translate(bx + Math.cos(dir) * scrub, by + Math.sin(dir) * scrub);
    ctx.rotate(dir);
    ctx.fillRect(-5, -13, 10, 26);
    ctx.restore();
    // Sweeper figure: jacket dot and head.
    const fx = bx - Math.cos(dir) * 40 + side * 10;
    const fy = by - Math.sin(dir) * 40 - side * 18;
    ctx.fillStyle = team.dark;
    ctx.beginPath(); ctx.arc(fx, fy, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8c39a';
    ctx.beginPath(); ctx.arc(fx, fy - 2, 5.5, 0, Math.PI * 2); ctx.fill();
  }
  if (game.sweeping) {
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.font = '800 17px "Avenir Next", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SWEEP!', runner.x, runner.y - 44);
  }
}

function drawAim() {
  if (game.phase !== 'aim' && game.phase !== 'charging') return;
  const speed = game.phase === 'charging'
    ? MIN_SPEED + game.charge * (MAX_SPEED - MIN_SPEED)
    : 281;
  // Preview only the first part of the slide: reading the rest is the game.
  const preview = simulate(game.stones, { team: 'red', angle: game.aimAngle, speed, spin: game.spin });
  const path = preview.stone.trail;
  ctx.fillStyle = 'rgba(201,58,50,.75)';
  for (let i = 4; i < Math.min(path.length, 130); i += 7) {
    ctx.beginPath();
    ctx.arc(path[i].x, path[i].y, 3.2 - i / 130 * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // The stone in the hack.
  drawStone({ id: 999, team: 'red', x: SHEET.hackX, y: SHEET.centreY, angle: game.spin > 0 ? 0.5 : -0.5 });

  // Weight meter with draw / guard / takeout zones.
  const mx = 120, my = SHEET.bottom + 44, mw = 420;
  ctx.fillStyle = 'rgba(10,28,38,.75)';
  ctx.beginPath(); ctx.roundRect(mx - 12, my - 26, mw + 24, 58, 10); ctx.fill();
  const zones = [
    [175, 225, '#7fb3c8', 'GUARD'], [225, 305, '#3fa8b2', 'DRAW'],
    [305, 365, '#e8a33d', 'HIT'], [365, 435, '#c93a32', 'PEEL'],
  ];
  for (const [lo, hi, colour, label] of zones) {
    const x0 = mx + (lo - MIN_SPEED) / (MAX_SPEED - MIN_SPEED) * mw;
    const x1 = mx + (hi - MIN_SPEED) / (MAX_SPEED - MIN_SPEED) * mw;
    ctx.fillStyle = colour;
    ctx.fillRect(x0, my, x1 - x0 - 2, 14);
    ctx.fillStyle = '#eaf4f8'; ctx.font = '700 10px "Avenir Next", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(label, (x0 + x1) / 2, my + 26);
  }
  const needle = mx + (speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED) * mw;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(needle, my - 8); ctx.lineTo(needle - 6, my - 18); ctx.lineTo(needle + 6, my - 18);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#eaf4f8'; ctx.font = '700 12px "Avenir Next", sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(game.phase === 'charging' ? 'Release to deliver!' : 'Hold mouse / Space to charge weight', mx, my - 34 + 26);

  // Curl indicator.
  ctx.textAlign = 'center';
  ctx.fillStyle = '#eaf4f8'; ctx.font = '700 13px "Avenir Next", sans-serif';
  const cx = mx + mw + 92;
  ctx.fillText(game.spin > 0 ? 'Curl ↷ (E)' : 'Curl ↶ (Q)', cx, my + 4);
  ctx.strokeStyle = '#e8a33d'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, my - 2, 17, game.spin > 0 ? -0.4 : Math.PI + 0.4, game.spin > 0 ? 1.9 : Math.PI - 1.9, game.spin < 0);
  ctx.stroke();
}

function drawScoreboard() {
  const x = 36, y = 64, w = 560, h = 64;
  ctx.fillStyle = 'rgba(10,28,38,.82)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(232,163,61,.6)'; ctx.lineWidth = 1.5; ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#eaf4f8';
  ctx.font = '800 21px "Avenir Next", sans-serif';
  ctx.fillText(`END ${Math.min(game.end, ENDS)}${game.end > ENDS ? ' (extra)' : ` / ${ENDS}`}`, x + 18, y + 27);
  ctx.font = '600 14px "Avenir Next", sans-serif';
  ctx.fillStyle = '#bcd6e0';
  ctx.fillText(game.message || '', x + 18, y + 50);

  // Per-end columns and totals, broadcast style.
  const colX = x + 300;
  ctx.font = '700 12px "Avenir Next", sans-serif'; ctx.textAlign = 'center';
  for (let e = 0; e < Math.max(ENDS, game.endScores.length); e++) {
    ctx.fillStyle = '#8fb2c0';
    ctx.fillText(String(e + 1), colX + e * 34, y + 18);
    const line = game.endScores[e];
    ctx.font = '800 16px "Avenir Next", sans-serif';
    ctx.fillStyle = TEAMS.red.light;
    ctx.fillText(line ? String(line.red) : '·', colX + e * 34, y + 38);
    ctx.fillStyle = TEAMS.teal.light;
    ctx.fillText(line ? String(line.teal) : '·', colX + e * 34, y + 58);
    ctx.font = '700 12px "Avenir Next", sans-serif';
  }
  const totalX = colX + Math.max(ENDS, game.endScores.length) * 34 + 14;
  ctx.fillStyle = '#8fb2c0'; ctx.fillText('TOT', totalX, y + 18);
  ctx.font = '800 19px "Avenir Next", sans-serif';
  ctx.fillStyle = TEAMS.red.light; ctx.fillText(String(game.score.red), totalX, y + 39);
  ctx.fillStyle = TEAMS.teal.light; ctx.fillText(String(game.score.teal), totalX, y + 59);

  // Team rows: name, hammer, stones remaining as pips.
  const rows = [['red', 96], ['teal', 118]];
  for (const [team, ry] of rows) {
    ctx.textAlign = 'left';
    ctx.font = '800 15px "Avenir Next", sans-serif';
    ctx.fillStyle = TEAMS[team].light;
    ctx.fillText(TEAMS[team].name.toUpperCase(), 640, ry);
    if (game.hammer === team) {
      ctx.fillStyle = '#e8a33d';
      ctx.font = '800 13px "Avenir Next", sans-serif';
      ctx.fillText('⚒ HAMMER', 712, ry);
    }
    for (let i = 0; i < STONES_PER_END; i++) {
      const px = 830 + i * 26;
      const left = i < stonesLeft(team);
      ctx.globalAlpha = left ? 1 : 0.22;
      drawStone({ id: 500 + i, team, x: px, y: ry - 5, angle: 0.4 });
      ctx.globalAlpha = 1;
    }
    if (game.turn === team && (game.phase === 'aim' || game.phase === 'charging' || game.phase === 'ai-wait')) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(622, ry - 10); ctx.lineTo(632, ry - 5); ctx.lineTo(622, ry);
      ctx.closePath(); ctx.fill();
    }
  }

  // Shot stone readout.
  const shot = shotStone(game.stones);
  ctx.textAlign = 'right';
  ctx.font = '700 14px "Avenir Next", sans-serif';
  ctx.fillStyle = shot ? TEAMS[shot.team].light : '#8fb2c0';
  ctx.fillText(shot
    ? `Shot stone: ${TEAMS[shot.team].name} · ${Math.round(distToButton(shot))} from button`
    : 'House is empty', W - 36, 84);
  ctx.fillStyle = '#8fb2c0'; ctx.font = '600 12px "Avenir Next", sans-serif';
  ctx.fillText('P pause · M mute · R restart', W - 36, 104);
}

// Broadcast-style close-up of the house, bottom right.
function drawHouseInset() {
  const size = 196, x = W - size - 26, y = H - size - 18;
  const scale = size / (SHEET.houseR * 2 + 90);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, size, size, 14); ctx.clip();
  ctx.fillStyle = '#e9f4f8'; ctx.fillRect(x, y, size, size);
  const ox = x + size / 2 - SHEET.teeX * scale;
  const oy = y + size / 2 - SHEET.centreY * scale;
  for (const ring of RINGS) {
    ctx.fillStyle = ring.fill;
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, ring.r * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(16,34,46,.4)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x, y + size / 2); ctx.lineTo(x + size, y + size / 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + size / 2, y); ctx.lineTo(x + size / 2, y + size); ctx.stroke();
  for (const s of game.stones) {
    if (!s.removed && distToButton(s) < SHEET.houseR + 70) drawStone(s, scale, ox, oy);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(232,163,61,.75)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, size, size, 14); ctx.stroke();
  ctx.fillStyle = 'rgba(10,28,38,.85)';
  ctx.beginPath(); ctx.roundRect(x + 10, y + 10, 92, 22, 7); ctx.fill();
  ctx.fillStyle = '#eaf4f8'; ctx.font = '700 12px "Avenir Next", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('HOUSE CAM', x + 56, y + 25);
}

function drawParticles() {
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  for (const p of game.particles) {
    ctx.globalAlpha = Math.min(1, p.life * 2.4);
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function render() {
  drawArena();
  drawSheet();
  drawBrushMarks();
  drawTrails();
  drawAim();
  for (const s of game.stones) if (!s.removed) drawStone(s);
  drawSweepers();
  drawParticles();
  drawScoreboard();
  drawHouseInset();
  if (game.paused) {
    ctx.fillStyle = 'rgba(8,26,36,.45)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff'; ctx.font = '800 44px "Avenir Next", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('Paused', W / 2, H / 2);
  }
}

// ---------- screenshot scenes (?shot=...) ----------
// Deterministic mid-game tableaux rendered by the game's own code, so the
// entry screenshots show real play: house, both teams, brush trail, HUD.

function place(team, x, y, angle = 0.6) {
  const s = makeStone(team, x, y);
  s.angle = angle;
  game.stones.push(s);
  return s;
}

function setupShot(name) {
  document.getElementById('title-screen').classList.add('hidden');
  game.end = 3;
  game.score = { red: 3, teal: 2 };
  game.endScores = [{ red: 2, teal: 0 }, { red: 0, teal: 2 }];
  game.hammer = 'red';
  game.thrown = { red: 5, teal: 5 };

  if (name === 'aim') {
    place('teal', SHEET.teeX - 18, SHEET.centreY + 26);
    place('red', SHEET.teeX + 52, SHEET.centreY - 40);
    place('teal', 792, SHEET.centreY - 54);          // corner guard
    place('red', SHEET.teeX - 96, SHEET.centreY + 62);
    game.turn = 'red'; game.phase = 'aim';
    game.aimAngle = -0.028; game.spin = 1;
    game.message = 'End 3 — draw around the guard.';
  } else if (name === 'sweep' || name === 'house') {
    place('teal', SHEET.teeX - 10, SHEET.centreY + 18);
    place('red', SHEET.teeX + 44, SHEET.centreY - 34);
    place('teal', SHEET.teeX - 84, SHEET.centreY - 58);
    place('red', 806, SHEET.centreY + 30);           // guard
    place('teal', SHEET.teeX + 88, SHEET.centreY + 52);
    const runner = place('red', 884, SHEET.centreY - 66);
    runner.vx = 118; runner.vy = 26; runner.spin = 1; runner.moving = true;
    runner.trail = [];
    for (let i = 0; i < 46; i++) {
      runner.trail.push({ x: 884 - i * 9.5, y: SHEET.centreY - 66 - i * 1.15, swept: i < 22 });
    }
    game.brushMarks = [];
    for (let i = 0; i < 30; i++) {
      game.brushMarks.push({
        x: 884 - i * 11, y: SHEET.centreY - 66 - i * 1.3,
        angle: 0.12, heat: 0.95 - i * 0.02,
      });
    }
    game.turn = 'red'; game.phase = 'running';
    game.lastThrowTeam = 'red'; game.sweeping = true; game.sweepHeat = 0.95;
    game.message = 'Sweep it home — teal sits shot.';
    if (name === 'house') {
      runner.x = SHEET.teeX - 38; runner.y = SHEET.centreY - 8;
      runner.moving = false;
      game.phase = 'aim'; game.sweeping = false;
      game.message = 'You are sitting shot stone.';
    }
  } else { // title tableau behind the panel
    document.getElementById('title-screen').classList.remove('hidden');
    place('red', SHEET.teeX - 24, SHEET.centreY + 12);
    place('teal', SHEET.teeX + 58, SHEET.centreY - 46);
    place('teal', 800, SHEET.centreY - 40);
    place('red', SHEET.teeX - 92, SHEET.centreY + 58);
    game.phase = 'title';
    game.message = 'End 3 — you have hammer.';
  }
}

// ---------- main loop ----------

const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) setupShot(shotParam);

let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;
  if (!shotParam) update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
