function cityWalkNavigation(scene) {
  const ctx = document.createElement('canvas').getContext('2d');
  const half = scene.meta.size / 2;
  const radius = .25;

  function polygon(rings) {
    const path = new Path2D();
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const ring of rings) {
      if (ring.length < 3) continue;
      path.moveTo(...ring[0]);
      for (const [x, y] of ring) {
        path.lineTo(x, y);
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      path.closePath();
    }
    return { path, left, top, right, bottom };
  }

  // The same painted surfaces permit sidewalks, shared streets and mapped bridge decks.
  const surfaces = [...(scene.paths || []), ...(scene.walk || []), ...(scene.roads || [])].map(polygon);
  const openWater = scene.terrain&&scene.crossings?(scene.water||[]).map(polygon):[];
  const crossingSurfaces = (scene.bridgeDecks||[]).flatMap(deck=>deck.outline).map(polygon);
  const walls = (scene.buildings || []).map(b => polygon([b.ring, ...(b.holes || [])]));
  const routes = (scene.routes || []).filter(route => route.kind === 'ped');

  function contains(polygons, x, y) {
    return polygons.some(p => x >= p.left && x <= p.right && y >= p.top && y <= p.bottom &&
      ctx.isPointInPath(p.path, x, y, 'evenodd'));
  }

  function openAt(x, y) {
    return Math.max(Math.abs(x), Math.abs(y)) < half &&
      !contains(walls, x, y) && (contains(crossingSurfaces, x, y) ||
        (contains(surfaces, x, y) && !contains(openWater, x, y)));
  }

  function canWalk(x, y) {
    return openAt(x, y) && openAt(x - radius, y) && openAt(x + radius, y) &&
      openAt(x, y - radius) && openAt(x, y + radius);
  }

  function startingPoint(x, y) {
    if (!surfaces.length) return null;
    let nearest = null, distance = Infinity;
    function consider(px, py, direction = null) {
      const d = Math.hypot(px - x, py - y);
      if (d < distance && canWalk(px, py)) {
        nearest = { p: [px, py], direction };
        distance = d;
      }
    }
    for (const { p } of routes) {
      for (let i = 1; i < p.length; i++) {
        const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay;
        const length2 = dx * dx + dy * dy;
        if (!length2) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length2));
        const length = Math.sqrt(length2), direction = [dx / length, dy / length];
        for (const u of [t, .25, .5, .75]) consider(ax + dx * u, ay + dy * u, direction);
      }
    }
    if (nearest) return nearest;

    // Small plazas and short walkways may have no animated pedestrian routes.
    const step = Math.max(.6, half / 150);
    const cx = Math.max(-half, Math.min(half, x)), cy = Math.max(-half, Math.min(half, y));
    for (let r = 0; r <= Math.ceil(2 * half / step) && !nearest; r++) {
      for (let i = -r; i <= r; i++) {
        consider(cx + i * step, cy - r * step);
        consider(cx + i * step, cy + r * step);
        consider(cx - r * step, cy + i * step);
        consider(cx + r * step, cy + i * step);
      }
    }
    return nearest;
  }

  return { canWalk, startingPoint };
}

function createCityWalk(sceneData, toggle, controls, onToggle, onEscape, onInteract) {
  const directions = {
    KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right'
  };
  const keys = new Map(), pointers = new Map(), sprint = new Set();
  let navigation, interiorNavigation, player = null, floor = null, groundAt = () => 0;
  let unavailable = false;
  const elevationAt = (x, y) => floor ?? groundAt(x, y);
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');
  let vx=0,vy=0;
  const clear = () => { keys.clear(); pointers.clear(); sprint.clear(); vx=vy=0; };

  toggle.hidden = false;
  toggle.onclick = onToggle;
  addEventListener('keydown', event => {
    if (!player || event.ctrlKey || event.metaKey || event.altKey ||
        event.target.closest?.('dialog, input, select, textarea, [contenteditable]')) return;
    const direction = directions[event.code];
    const interact = event.code === 'KeyE' && onInteract;
    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
      sprint.add(event.code);
      return;
    }
    if (!direction && event.key !== 'Escape' && !interact) return;
    event.preventDefault();
    event.stopPropagation();
    if (direction) keys.set(event.code, direction);
    else if (!event.repeat) {
      if (interact) onInteract();
      else onEscape();
    }
  }, true);
  addEventListener('keyup', event => { keys.delete(event.code); sprint.delete(event.code); });
  addEventListener('blur', clear);
  document.addEventListener('visibilitychange', clear);
  for (const button of controls.querySelectorAll('button')) {
    button.onpointerdown = event => {
      if (!player || event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, button.dataset.direction);
    };
    // Pointer capture keeps the move finger independent of a second finger
    // looking around the room. Sliding onto a neighbour changes direction.
    button.onpointermove = event => {
      if (!interiorNavigation || !pointers.has(event.pointerId)) return;
      const hovered = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-direction]');
      if (hovered && controls.contains(hovered)) pointers.set(event.pointerId, hovered.dataset.direction);
    };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture =
      event => pointers.delete(event.pointerId);
  }

  return {
    get player() { return player; },
    routeTo(target, from=player?.p) { return interiorNavigation?.route(from, target) || []; },
    get unavailable() { return unavailable; },
    enter(camera) {
      if (!navigation) {
        const scene = JSON.parse(sceneData.textContent);
        navigation = cityWalkNavigation(scene);
        if (scene.terrain) groundAt = cityWalkingHeight(cityTerrainHeight(scene.terrain),scene.bridgeDecks);
      }
      const start = navigation.startingPoint(camera.x, camera.y);
      if (!start) {
        unavailable = true;
        toggle.textContent = 'Walk unavailable';
        toggle.disabled = true;
        return false;
      }
      const yaw = camera.yaw * Math.PI / 180;
      const forward = [-Math.cos(yaw), -Math.sin(yaw)];
      const { p, direction } = start;
      let d = direction || forward;
      if (d[0] * forward[0] + d[1] * forward[1] < 0) d = [-d[0], -d[1]];
      const clearAhead = sign => [1, 2, 3].every(m => navigation.canWalk(
        p[0] + sign * m * d[0], p[1] + sign * m * d[1]));
      if (!clearAhead(1) && clearAhead(-1)) d = [-d[0], -d[1]];
      player = { p, d, z: elevationAt(...p), walked: 0 };
      toggle.setAttribute('aria-pressed', 'true');
      controls.hidden = false;
      return true;
    },
    exit() {
      player = null;
      interiorNavigation = null;
      floor = null;
      clear();
      toggle.setAttribute('aria-pressed', 'false');
      controls.hidden = true;
    },
    relocate(p,d,layout=null) {
      floor = layout ? layout.floor + (layout.groundOffset || 0) : null;
      player = {p:[...p],d:[...d],z:elevationAt(...p),walked:0};
      interiorNavigation = layout ? indoorNavigation(layout) : null;
      clear();
    },
    // A guided segment still has to clear the same walls, water and deck edges.
    followTo(x, y) {
      if (!player) return false;
      const collision = interiorNavigation || navigation;
      const [px,py] = player.p, dx=x-px, dy=y-py;
      const length = Math.hypot(dx,dy);
      if (length < 1e-6) return true;
      const steps = Math.ceil(length/.075);
      for (let i=1; i<=steps; i++) {
        if (!collision.canWalk(px+dx*i/steps, py+dy*i/steps,
          px+dx*(i-1)/steps, py+dy*(i-1)/steps)) return false;
      }
      player.p=[x,y];
      player.z=elevationAt(x,y);
      player.d=[dx/length,dy/length];
      player.walked+=length;
      return true;
    },
    step(dt, yaw) {
      if (!keys.size && !pointers.size && !vx && !vy) return;
      const held = new Set([...keys.values(), ...pointers.values()]);
      const forward = Number(held.has('up')) - Number(held.has('down'));
      const right = Number(held.has('right')) - Number(held.has('left'));
      if (dt<=0 || (!interiorNavigation && !forward && !right)) return;
      const theta = yaw * Math.PI / 180;
      const running = sprint.size > 0;
      const speed = interiorNavigation ? (running ? 2.45 : 1.47) : (running ? 3.5 : 2.1);
      const gain = speed / (Math.hypot(forward, right) || 1);
      let ux = gain * (-forward * Math.cos(theta) - right * Math.sin(theta));
      let uy = gain * (-forward * Math.sin(theta) + right * Math.cos(theta));
      if (interiorNavigation) {
        // Integrate the exponential velocity curve analytically. The distance
        // to stop does not depend on frame rate. Settle immediately on blur.
        const tau = reduced?.matches ? 0 : forward||right ? .103 : .052;
        const alpha = tau ? 1-Math.exp(-dt/tau) : 1;
        const ax = ux-vx, ay = uy-vy;
        vx += ax*alpha; vy += ay*alpha;
        ux -= ax*tau*alpha/dt; uy -= ay*tau*alpha/dt;
        if (Math.hypot(vx,vy) < .012) vx=vy=0;
      }
      const distance=Math.hypot(ux,uy)*dt;
      const steps=interiorNavigation||running ? Math.max(1,Math.ceil(distance/.075)) : 1;
      const dx=ux*dt/steps,dy=uy*dt/steps;
      const collision = interiorNavigation || navigation;
      for (let i = 0; i < steps; i++) {
        const [x, y] = player.p;
        let nx = x + dx, ny = y + dy;
        if (interiorNavigation) {
          [nx,ny]=interiorNavigation.move(x,y,dx,dy);
        } else if (!collision.canWalk(nx, ny, x, y)) {
          if (collision.canWalk(nx, y, x, y)) ny = y;
          else if (collision.canWalk(x, ny, x, y)) nx = x;
          else break;
        }
        const moved = Math.hypot(nx - x, ny - y);
        if (!moved) break;
        player.p = [nx, ny];
        player.z = elevationAt(nx, ny);
        player.d = [(nx - x) / moved, (ny - y) / moved];
        player.walked += moved;
      }
    }
  };
}
