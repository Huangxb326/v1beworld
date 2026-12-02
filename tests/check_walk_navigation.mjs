import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

// Supply the Canvas polygon hit test and events used by navigation, with no page or renderer.
class PolygonPath {
  rings = [];
  moveTo(x, y) { this.rings.push([[x, y]]); }
  lineTo(x, y) { this.rings.at(-1).push([x, y]); }
  closePath() {}
}

function isPointInPath(path, x, y) {
  let inside = false;
  for (const ring of path.rings) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
      if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
    }
  }
  return inside;
}

const listeners = new Map();
const on = (type, fn) => listeners.set(type, [...(listeners.get(type) || []), fn]);
const context = createContext({
  Path2D: PolygonPath,
  document: { createElement: () => ({ getContext: () => ({ isPointInPath }) }), addEventListener: on },
  addEventListener: on,
});
for (const path of ['kit/cityTerrain.js', 'interior.js', 'walk.js']) {
  const file = new URL(`../assets/${path}`, import.meta.url);
  runInContext(readFileSync(file, 'utf8'), context, { filename: path });
}

const { cityTerrainHeight, cityWalkingHeight, cityWalkNavigation, createCityWalk } = context;
const { scene, interior } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: got ${actual}, expected ${expected}`);

function key(type, code) {
  for (const handler of listeners.get(type) || []) {
    handler({ code, target: {}, preventDefault() {}, stopPropagation() {} });
  }
}

function walker(scene, p) {
  const walk = createCityWalk({ textContent: JSON.stringify(scene) }, { setAttribute() {} },
    { querySelectorAll: () => [] }, () => {}, () => {}, () => {});
  assert.ok(walk.enter({ x: p[0], y: p[1], yaw: 180 }));
  walk.relocate(p, [1, 0]);
  return walk;
}

function walkTo(walk, x, y, level, description) {
  const dx = x - walk.player.p[0], dy = y - walk.player.p[1];
  const distance = Math.hypot(dx, dy);
  if (distance > 1e-8) walk.step(distance / 2.1, Math.atan2(-dy, -dx) * 180 / Math.PI);
  near(Math.hypot(x - walk.player.p[0], y - walk.player.p[1]), 0, .001, description);
  near(walk.player.z, level, .03, description);
}

function checkBridgeBend() {
  const terrain = { grid: 2, frame: { size: 20 }, heights: [0, 0, 0, 0] };
  const outline = [[-4, -1], [0, -1], [1, 0], [1, 4], [-1, 4], [-1, 1], [-4, 1]];
  const deck = { width: 2, outline: [[outline]], points: [[-4, 0, 2], [0, 0, 2], [0, 4, 2]] };
  const pool = [[-6, -2], [2, -2], [2, 6], [-6, 6]];
  const local = { meta: terrain.frame, terrain, crossings: [{}], bridgeDecks: [deck],
    walk: [[pool]], water: [[pool]], routes: [{ kind: 'ped', p: deck.points.map(p => p.slice(0, 2)) }] };
  const nav = cityWalkNavigation(local);
  const sample = cityWalkingHeight(cityTerrainHeight(terrain), [deck]);
  assert.ok(nav.canWalk(.24, -.24), 'the bevel fits a player on the outer bend');
  near(sample(.24, -.24), 2, .001, 'outer bend keeps the bridge elevation');
  assert.equal(sample(.65, -.60), 0, 'water outside the bridge has no bridge elevation');
  assert.ok(!nav.canWalk(.65, -.60), 'the route cannot be used to enter open water');

  const walk = walker(local, [-.3, -.24]);
  key('keydown', 'KeyW');
  for (let frame = 0; frame < 16; frame++) {
    walk.step(1 / 60, 180);
    near(walk.player.z, 2, .001, 'continuous movement over the outer bend');
  }
  key('keyup', 'KeyW');
  assert.ok(walk.player.p[0] > .2, 'the player crosses into the outer bevel');
  walk.exit();
}

function checkStairSurface() {
  const outline = [[0,-1],[3,-1],[3,1],[0,1]];
  const deck = { kind:'stairs', width:2, outline:[[outline]], points:[[0,0,0],[1,0,.2],[2,0,.4],[3,0,.6]] };
  const ground = cityWalkingHeight(() => -.06, [deck]);
  near(ground(.1,0), .2, .001, 'lower tread is level');
  near(ground(.9,0), .2, .001, 'lower tread stays level through its full length');
  near(ground(1.1,0), .4, .001, 'next tread has a real riser');
  near(ground(1.1,1.3), -.06, .001, 'path outside the stairs follows the ground');
}

function checkDoorway() {
  const ground = cityWalkingHeight(cityTerrainHeight(scene.terrain), scene.bridgeDecks);
  const nav = cityWalkNavigation(scene);
  const { door } = interior;
  const [start, end] = door.approachRoute;
  const walk = walker(scene, start);
  key('keydown', 'KeyW');
  const steps = Math.ceil(Math.hypot(end[0] - start[0], end[1] - start[1]) / .075);
  let previous = ground(...start);
  for (let i = 0; i <= steps; i++) {
    const p = start.map((value, axis) => value + (end[axis] - value) * i / steps);
    assert.ok(nav.canWalk(...p), 'door approach is walkable from the lane');
    const z = ground(...p);
    near(z, previous, .17, 'door approach has no height jump');
    walkTo(walk, ...p, z, 'player walks towards the entrance');
    previous = z;
  }

  key('keyup', 'KeyW');
  near(walk.player.z, door.outsideZ, .01, 'outside elevation matches the entrance');
  walk.relocate(door.inside, door.heading, interior);
  near(walk.player.z, interior.floor + interior.groundOffset, .001, 'entry uses the indoor floor');
  near(walk.player.z, door.outsideZ, .55, 'door transition stays within the entrance rise');
  walk.relocate(door.outside, door.normal);
  near(walk.player.z, ground(...door.outside), .001, 'exit restores outdoor elevation');
  key('keydown', 'KeyW');
  const next = end.map((value, axis) => value + (start[axis] - value) / steps);
  walkTo(walk, ...next, ground(...next), 'player can walk away from the entrance');
  key('keyup', 'KeyW');
  walk.exit();
}

checkBridgeBend();
checkStairSurface();
checkDoorway();
