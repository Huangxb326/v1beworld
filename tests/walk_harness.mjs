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

export { context, listeners };
export function key(type, code) {
  for (const handler of listeners.get(type) || []) {
    handler({ code, target: {}, preventDefault() {}, stopPropagation() {} });
  }
}
