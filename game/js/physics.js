// Sheet geometry and stone physics for Button & Broom.
// The sheet is drawn left-to-right: hack on the left, house on the right.
// All units are canvas pixels; speeds are pixels per second.

export const SHEET = {
  left: 70,          // back of the hack area
  right: 1210,       // back line side padding
  top: 150,          // top sideline of the ice
  bottom: 590,       // bottom sideline of the ice
  hackX: 150,        // where stones are delivered from
  hogX: 430,         // far hog line: a stone must fully cross it (or hit another stone)
  teeX: 1010,        // centre of the house (the button)
  backX: 1145,       // back line: stones fully past it are removed
  centreY: 370,
  houseR: 118,       // 12-foot ring radius
  stoneR: 17,
};

export const RINGS = [
  { r: 118, fill: '#2e6fb7' },   // 12-foot
  { r: 79, fill: '#f4f8fa' },    // 8-foot
  { r: 40, fill: '#c93a32' },    // 4-foot
  { r: 13, fill: '#f4f8fa' },    // button
];

const FRICTION = 46;        // px/s^2 of ice friction at full pebble
const SWEEP_FRICTION = 30;  // friction while the sweepers are on it
const CURL = 0.055;         // lateral accel per unit spin at reference speed
const RESTITUTION = 0.92;   // stone-on-stone is lively, not billiard-perfect
const STOP_SPEED = 4;

let nextId = 1;

export function makeStone(team, x, y) {
  return {
    id: nextId++, team, x, y,
    vx: 0, vy: 0, spin: 0, angle: Math.random() * Math.PI * 2,
    moving: false, removed: false, touched: false, crossedHog: false,
    trail: [],
  };
}

export function cloneStones(stones) {
  return stones.map((s) => ({ ...s, trail: [] }));
}

// Advance every moving stone by dt seconds. `sweeping` lowers friction and
// straightens curl for stones of `sweepTeam`. Returns collision events.
export function stepStones(stones, dt, sweeping = false, sweepTeam = null) {
  const events = [];
  for (const s of stones) {
    if (s.removed || !s.moving) continue;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed <= STOP_SPEED) { s.moving = false; s.vx = 0; s.vy = 0; continue; }

    const swept = sweeping && s.team === sweepTeam;
    const friction = swept ? SWEEP_FRICTION : FRICTION;

    // Curl: a spinning stone bends toward its rotation, more as it slows.
    const curlScale = swept ? 0.35 : 1;
    const bend = CURL * s.spin * Math.min(1.6, 260 / Math.max(speed, 60)) * curlScale;
    const px = -s.vy / speed, py = s.vx / speed; // perpendicular to travel
    s.vx += px * bend * speed * dt * 0.22;
    s.vy += py * bend * speed * dt * 0.22;

    // Friction opposes travel.
    const drop = Math.min(speed, friction * dt);
    s.vx -= (s.vx / speed) * drop;
    s.vy -= (s.vy / speed) * drop;

    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.angle += s.spin * dt * 1.4;
    if (s.x - SHEET.stoneR > SHEET.hogX) s.crossedHog = true;

    s.trail.push({ x: s.x, y: s.y, swept });
    if (s.trail.length > 220) s.trail.shift();
  }

  // Stone-on-stone collisions (equal mass, near-elastic).
  for (let i = 0; i < stones.length; i++) {
    for (let j = i + 1; j < stones.length; j++) {
      const a = stones[i], b = stones[j];
      if (a.removed || b.removed) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const min = SHEET.stoneR * 2;
      if (dist === 0 || dist >= min) continue;
      const nx = dx / dist, ny = dy / dist;
      const overlap = (min - dist) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap;
      b.x += nx * overlap; b.y += ny * overlap;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
      const closing = rvx * nx + rvy * ny;
      if (closing < 0) {
        const impulse = -(1 + RESTITUTION) * closing / 2;
        a.vx -= impulse * nx; a.vy -= impulse * ny;
        b.vx += impulse * nx; b.vy += impulse * ny;
        // A glancing hit hands some spin across.
        const tangent = rvx * -ny + rvy * nx;
        a.spin += tangent * 0.004; b.spin -= tangent * 0.004;
        a.moving = b.moving = true;
        a.touched = b.touched = true;
        events.push({ type: 'hit', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, force: -closing });
      }
    }
  }

  // Out of play: past the back line, or touching a sideline.
  for (const s of stones) {
    if (s.removed) continue;
    if (s.x - SHEET.stoneR > SHEET.backX ||
        s.y - SHEET.stoneR < SHEET.top ||
        s.y + SHEET.stoneR > SHEET.bottom ||
        s.x + SHEET.stoneR < SHEET.left) {
      if (s.moving || s.touched) { s.removed = true; s.moving = false; events.push({ type: 'out', stone: s }); }
    }
  }
  return events;
}

export function anyMoving(stones) {
  return stones.some((s) => s.moving && !s.removed);
}

// Run a throw to rest on a cloned sheet. Used by the AI and the aim preview.
export function simulate(stones, throwSpec, sweepPlan = null) {
  const sim = cloneStones(stones.filter((s) => !s.removed));
  const stone = makeStone(throwSpec.team, SHEET.hackX, SHEET.centreY);
  stone.vx = Math.cos(throwSpec.angle) * throwSpec.speed;
  stone.vy = Math.sin(throwSpec.angle) * throwSpec.speed;
  stone.spin = throwSpec.spin;
  stone.moving = true;
  sim.push(stone);
  let guard = 0;
  while (anyMoving(sim) && guard++ < 60 * 30) {
    const sweeping = sweepPlan ? sweepPlan(stone) : false;
    stepStones(sim, 1 / 60, sweeping, throwSpec.team);
  }
  applyHogRule(sim, stone);
  return { stones: sim, stone };
}

// A delivered stone that stops short of the hog line without touching
// another stone is removed.
export function applyHogRule(stones, delivered) {
  if (delivered && !delivered.removed && !delivered.crossedHog && !delivered.touched) {
    delivered.removed = true;
    return true;
  }
  return false;
}

export function distToButton(s) {
  return Math.hypot(s.x - SHEET.teeX, s.y - SHEET.centreY);
}

export function inHouse(s) {
  return !s.removed && distToButton(s) <= SHEET.houseR + SHEET.stoneR;
}

// Curling scoring: only the team with the closest stone scores, one point
// for each of its stones closer than the opponent's closest.
export function scoreEnd(stones) {
  const live = stones.filter((s) => inHouse(s));
  if (!live.length) return { team: null, points: 0, counting: [] };
  live.sort((a, b) => distToButton(a) - distToButton(b));
  const best = live[0];
  const oppBest = live.find((s) => s.team !== best.team);
  const limit = oppBest ? distToButton(oppBest) : Infinity;
  const counting = live.filter((s) => s.team === best.team && distToButton(s) < limit);
  return { team: best.team, points: counting.length, counting };
}

// Who is sitting shot stone right now, and how many they would score.
export function shotStone(stones) {
  const live = stones.filter((s) => inHouse(s));
  if (!live.length) return null;
  live.sort((a, b) => distToButton(a) - distToButton(b));
  return live[0];
}
