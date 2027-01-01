// The teal skip. It reads the house, names a shot (draw, guard, freeze or
// takeout), then test-throws a spread of candidates on a cloned sheet and
// keeps the one whose resting position scores best. Difficulty is mostly
// how much hand tremor gets added to the chosen throw.

import { SHEET, simulate, scoreEnd, shotStone, distToButton, inHouse } from './physics.js';

export const DIFFICULTY = {
  club:   { label: 'Club night',   tremorAngle: 0.016, tremorSpeed: 13, candidates: 26 },
  league: { label: 'League',       tremorAngle: 0.008, tremorSpeed: 7,  candidates: 44 },
  skip:   { label: "Skip's final", tremorAngle: 0.0035, tremorSpeed: 3.5, candidates: 70 },
};

const DRAW_SPEED = 281; // hack to button at rest, from the friction model

function angleTo(x, y) {
  return Math.atan2(y - SHEET.centreY, x - SHEET.hackX);
}

// Value of a resting sheet from the AI's point of view.
function evaluate(stones, team, stonesLeftMine, stonesLeftTheirs) {
  const result = scoreEnd(stones);
  let value = 0;
  if (result.team === team) value += 100 + result.points * 46;
  else if (result.team) value -= 100 + result.points * 46;

  const shot = shotStone(stones);
  if (shot) value += shot.team === team ? 26 : -26;

  for (const s of stones) {
    if (s.removed) continue;
    const d = distToButton(s);
    if (s.team === team) {
      if (inHouse(s)) value += Math.max(0, 30 - d * 0.22);
      // A guard in front of the house protects what is behind it.
      if (s.x > SHEET.hogX + 120 && s.x < SHEET.teeX - SHEET.houseR &&
          Math.abs(s.y - SHEET.centreY) < 90) value += 9;
    } else if (inHouse(s)) {
      value -= Math.max(0, 30 - d * 0.22);
    }
  }
  // With the last stone coming, a blank end is worth less than scoring.
  if (stonesLeftMine === 0 && result.team === null) value -= 14;
  if (stonesLeftTheirs === 0 && result.team === team) value += 12;
  return value;
}

function candidateThrows(stones, team) {
  const list = [];
  const shot = shotStone(stones);
  const enemyShot = shot && shot.team !== team ? shot : null;
  const myShot = shot && shot.team === team ? shot : null;

  const add = (name, angle, speed, spin) => list.push({ name, team, angle, speed, spin });

  // Draws to the button and to either side of it, both curls.
  for (const spin of [-1, 1]) {
    for (const dy of [-46, -22, 0, 22, 46]) {
      for (const ds of [-9, 0, 9]) {
        add('draw', angleTo(SHEET.teeX, SHEET.centreY + dy) - spin * 0.035,
            DRAW_SPEED + ds, spin);
      }
    }
    // Guards: centre and corner, stopping in front of the house.
    for (const gx of [735, 800]) {
      for (const dy of [-58, 0, 58]) {
        const dist = gx - SHEET.hackX;
        add('guard', angleTo(gx, SHEET.centreY + dy) - spin * 0.03,
            Math.sqrt(2 * 46 * dist), spin);
      }
    }
  }

  if (enemyShot) {
    // Takeout: hit it full or on either shoulder, with takeout weight.
    for (const spin of [-0.6, 0.6]) {
      for (const dy of [-14, 0, 14]) {
        for (const speed of [338, 368, 402]) {
          add('takeout', angleTo(enemyShot.x, enemyShot.y + dy) - spin * 0.02, speed, spin);
        }
      }
    }
    // Freeze: draw right up against the shot stone.
    for (const spin of [-1, 1]) {
      add('freeze', angleTo(enemyShot.x - 36, enemyShot.y) - spin * 0.035,
          DRAW_SPEED - 16, spin);
    }
  }
  if (myShot && !enemyShot) {
    // Sitting shot: add a second counter or a guard over it.
    for (const spin of [-1, 1]) {
      add('draw', angleTo(SHEET.teeX + 30, SHEET.centreY + (spin > 0 ? -52 : 52)) - spin * 0.035,
          DRAW_SPEED + 6, spin);
    }
  }
  return list;
}

export function chooseThrow(stones, team, difficultyKey, context = {}) {
  const diff = DIFFICULTY[difficultyKey] || DIFFICULTY.league;
  const candidates = candidateThrows(stones, team);
  // Deterministic shuffle so a smaller candidate budget still samples widely.
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  let best = null;
  for (const cand of candidates.slice(0, diff.candidates)) {
    const { stones: after } = simulate(stones, cand);
    const value = evaluate(after, team,
      context.stonesLeftMine ?? 0, context.stonesLeftTheirs ?? 0)
      + Math.random() * 2;
    if (!best || value > best.value) best = { ...cand, value };
  }
  // The skip's hand is not a machine's.
  best.angle += (Math.random() * 2 - 1) * diff.tremorAngle;
  best.speed += (Math.random() * 2 - 1) * diff.tremorSpeed;
  best.call = callFor(best.name, context);
  return best;
}

function callFor(name, context) {
  const last = context.stonesLeftMine === 0;
  switch (name) {
    case 'takeout': return last ? 'Teal calls the takeout for the end.' : 'Teal is peeling your shot stone.';
    case 'guard': return 'Teal puts up a guard.';
    case 'freeze': return 'Teal freezes onto your stone.';
    default: return last ? 'Teal draws for the point.' : 'Teal draws into the house.';
  }
}
