// This runs only in the embedded gallery. The export still owns rendering,
// camera limits, view labels, terrain, rooms and navigation.
(() => {
  'use strict';
  const local = location.protocol === 'file:';
  const origin = local ? '*' : location.origin;
  const send = (type, info = {}) => parent.postMessage({ type, ...info }, origin);
  const presets = CITY.views || [];
  const director = $('directorData') && typeof cinema !== 'undefined' && cinema?.fitted
    ? read('directorData').shots : [];
  // An unlabelled director camera is a real shot, not the atlas overview.
  const views = director.length ? director.map(s => s.view || null) : presets.map(s => s.id);
  const frames = [...(views.length ? views : [null]), 'iso', 'bird'];
  const rooms = roomTiles.filter(tile => entranceById.has(tile.room.id));
  const ground = !landscapeMode && $('sceneData') && read('sceneData');
  // cityWalkNavigation requires a mapped surface, even for street exports.
  const hasSurface = ['paths','walk','roads'].some(key => ground?.[key]?.length);
  const heightAt = ground?.terrain && typeof cityTerrainHeight === 'function' && cityTerrainHeight(ground.terrain);
  const walkingHeight = heightAt && typeof cityWalkingHeight === 'function' && cityWalkingHeight(heightAt, ground.bridgeDecks);
  let index = 0, expanded = false, visible = true, animate = !smallerMotion, ready = false;
  let sent, entering, tint, staged = false, reveal, tintKey;
  const inlineAtlas = document.documentElement.dataset.viewer === 'ready';
  const atlasSlot = document.createComment('gallery stage');
  let inAtlas = false;
  const canWalk = () => Boolean(hasSurface && walkMode && !walkMode.unavailable && !firstPersonUnavailable);
  const words = () => ({
    en: ['Main view', 'Overview', 'Bird’s-eye', 'Detail', 'Surroundings'],
    'zh-Hans': ['主景', '全景', '俯视', '特写', '周边'],
    'zh-Hant': ['主景', '全景', '俯視', '特寫', '周邊'],
  })[edition];
  function label(i) {
    const id = frames[i];
    if (id === 'iso') return words()[1];
    if (id === 'bird') return words()[2];
    const title = labels.titles?.[id];
    if (title && !/^(视角|視角|View)\s*\d+$/i.test(title)) return title;
    return words()[i === 0 ? 0 : director[i]?.role === 'setting' ? 4 : 3];
  }

  // Reuse the exported lens without opening standalone Cinema over the walk controls.
  if (director.length) cinema.preview = (img, request) => {
    if (cinema.active) return;
    if (!request.cinema || !(landscapeMode || realisticStyle)) return img;
    const strength = Math.max(0, Math.min(1, (request.camera.zoom / cameras.iso.zoom - 1.05) * .68));
    return cinema.lens(img, strength, conditionStates.get(request.season),
      staged && director[index]?.focus, request);
  };

  // Use the offline director's occlusion checks, aspect-specific framing and
  // portrait target. Keep the focal point clear of the floating masthead.
  function composeDirected(shot) {
    const pose = cinema.fitted(shot);
    if (!expanded && !landscapeMode && !shot.focus?.length && pose.pitch > 40) {
      pose.pitch -= Math.min(10, (pose.pitch - 40) * .7);
    }
    const k = Math.sqrt(1.5) * Math.min(W / 302, H / 202) * pose.zoom;
    const pitch = pose.pitch * Math.PI / 180;
    if (!expanded && k > 0) {
      const [x, y] = focusStrip(shot.focus, {width:W, height:H, camera:pose});
      const top = x < .38 ? .38 : .33;
      const shift = Math.min(.10, Math.max(.02, top - y));
      pose.z += shift * H / k / Math.max(.48, Math.cos(pitch));
    }
    return pose;
  }
  function compose() {
    if (director[index]) return composeDirected(director[index]);
    const id = frames[index];
    if (id === 'iso') return { ...cameras.iso };
    if (id === 'bird') return { ...cameras.bird };
    const preset = presets.find(v => v.id === id);
    const pose = { ...openingCamera, ...(cameras[id] || preset?.camera) };
    const wide = W / Math.max(1, H);
    const fit = Math.max(302, 202 * wide) / (Math.sqrt(1.5) * META.size);
    const floor = fit * (landscapeMode ? 1.62 : 1.84);
    pose.zoom = Math.min(maxZoom, Math.max(Math.min(pose.zoom, floor * 2), floor));
    // Some archived cameras predate terrain. Keep the target above the
    // actual ground and leave space over a building for the masthead.
    if (heightAt) {
      const ground = heightAt(pose.x, pose.y);
      const span = Math.max(202, 302 / wide) / (Math.sqrt(1.5) * pose.zoom);
      const lift = preset?.building ? Math.min(16, span * .16) : Math.min(7, span * .055);
      pose.z = Math.max(pose.z, ground + lift);
    }
    return pose;
  }
  function shot(next, instant = false) {
    index = (next + frames.length) % frames.length;
    // A synthetic close-up must not inherit the gallery's fit-to-page
    // behaviour for its named overview on subsequent resizes.
    setView(frames[index] || 'free', null);
    goal = compose();
    staged = true;
    reveal = null;
    generation++;
    if (instant) camera = { ...goal };
    redraw();
  }
  function streetEntry() {
    const {p:[x,y], d:[dx,dy], z} = walkMode.player;
    if (!walkingHeight || !walkMode.followTo) return;
    // Keep a steep climb in context. Prefer a level approach, otherwise
    // look back from a higher tread. Both moves use the walker’s collision test.
    const rise = distance => walkingHeight(x + dx * distance, y + dy * distance) - z;
    if (rise(6) < .85 || rise(12) < 1.65) return;
    for (const setback of [12,8,5]) {
      if (Math.abs(rise(-setback)) > setback * .08) continue;
      if (!walkMode.followTo(x - dx * setback, y - dy * setback)) continue;
      walkMode.relocate(walkMode.player.p, [dx,dy]);
      camera.pitch = goal.pitch = Math.min(7, Math.atan2(rise(12), setback + 12) * 180/Math.PI);
      return;
    }
    for (const distance of [14,10,7]) {
      const slope = rise(distance) / distance;
      if (slope < .13 || !walkMode.followTo(x + dx * distance, y + dy * distance)) continue;
      walkMode.relocate(walkMode.player.p, [-dx,-dy]);
      camera.yaw = goal.yaw = Math.atan2(dy,dx)*180/Math.PI;
      camera.pitch = goal.pitch = -Math.min(17, 3 + Math.atan(slope)*180/Math.PI);
      break;
    }
  }
  function walk() {
    reveal = null;
    if (!canWalk()) return;
    if (walkMode.player) leaveWalk();
    else {
      // Pick a legal route from the selected shot, even mid camera tween.
      camera = {...goal};
      toggleWalk();
      if (walkMode.player) {
        camera.yaw = goal.yaw;
        setFirstPerson(true);
        streetEntry();
        transitionPending = true;
      }
    }
  }
  function room(next = false) {
    reveal = null;
    if (visit && !next) { leaveBuilding(); return; }
    if (!next && nearbyEntrance && walkMode?.player) { enterBuilding(nearbyEntrance); return; }
    const position = rooms.findIndex(t => t.room.id === visit?.layout.id);
    const tile = rooms[(position + 1) % rooms.length];
    if (!tile || !canWalk()) return;
    const street = visit ? visit.restore.fromStreet : !!walkMode.player;
    if (walkMode.player) leaveWalk();
    openRoomCard(tile.room, entranceById.get(tile.room.id), tile.button, false);
    // Opening a tour photo from the street should let the visitor walk
    // out of this building. Face away from the door on its own landing.
    if (visit && street) {
      const d = visit.layout.door.normal;
      visit.restore = {fromStreet:true, firstPerson:true, d,
        yaw:Math.atan2(-d[1],-d[0])*180/Math.PI, pitch:-4};
    }
  }
  function sampleHue() {
    const chip = document.createElement('canvas');
    chip.width = chip.height = 16;
    const ctx = chip.getContext('2d');
    ctx.drawImage(canvas, 0, 0, 16, 16);
    const pixels = ctx.getImageData(0, 0, 16, 16).data;
    let u = 0, v = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b, a] = pixels.subarray(i, i + 4);
      if (a < 180 || Math.max(r,g,b) - Math.min(r,g,b) < 24) continue;
      u += 2 * r - g - b;
      v += Math.sqrt(3) * (g - b);
    }
    return Math.hypot(u, v) > 720 ? Math.round(Math.atan2(v, u) * 180 / Math.PI) : 26;
  }
  // Reuse shipped photos first. Render missing views only on demand.
  let photographer;
  function photograph(i) {
    if (!Number.isInteger(i) || i < 0 || i >= frames.length || typeof createGalleryPhotographer !== 'function') return;
    photographer ||= createGalleryPhotographer(() => engine, {phone});
    const img = new Image();
    img.onload = () => send('v1beworld-preview-photo', {index:i, src:img.src});
    const id = frames[i];
    const pose = director[i] ? cinema.fitted(director[i]) : cameras[id] || openingCamera;
    photographer.view(img, id, pose, realisticStyle || landscapeMode ? 'realistic' : 'illustration', season);
  }
  let shotNames, shotEdition;
  function update(force = false) {
    if (shotEdition !== edition) {
      shotEdition = edition;
      shotNames = frames.map((view, i) => ({name:label(i), view, directed:!!director[i]}));
    }
    const walking = !!walkMode?.player;
    const state = {
      index, name: label(index), shots: shotNames,
      inlineAtlas, locale:edition, directed:staged && !!director[index],
      illustrated:!landscapeMode && realisticAvailable && !realisticStyle,
      view: inAtlas && !staged ? (Object.hasOwn(cameras,view) || view === 'cine' ? view : null) : frames[index],
      season, weather: chipSeasons.length > 1 ? conditionCopy(season).label : null,
      canWalk: canWalk(), film: !!director.length,
      canVisit: canWalk() && !!(visit || nearbyEntrance || rooms.length),
      roomName: visit && roomName(visit.layout), roomCount:rooms.length,
      roomIndex: visit && rooms.findIndex(t => t.room.id === visit.layout.id) + 1,
      room: visit?.layout.id, walking, firstPerson, playing: animate,
      style: !landscapeMode && realisticAvailable && !firstPerson ? (realisticStyle ? '3D' : 'art') : '',
      tint,
    };
    const key = JSON.stringify(state);
    if (!force && key === sent) return;
    sent = key;
    send('v1beworld-preview-state', state);
  }
  // Move the live stage back into its own gallery. Loading another export would
  // lose the current step, look direction, room route and any free camera edits.
  function showAtlas(on) {
    if (!inlineAtlas || !expanded || on === inAtlas) return;
    reveal = null;
    releaseMouseLook();
    const body = document.body, plan = $('planToggle');
    if (!on && cinema?.active) cinema.leave();
    inAtlas = on;
    if (on) {
      body.classList.remove('live-preview');
      body.classList.add('world-ui');
      atlasSlot.after(stage);
      if (plan) $('movement').append(plan);
      if ($('filmOpen')) $('filmOpen').hidden = false;
      photographs ||= photographer || createGalleryPhotographer(() => engine,{phone});
      photographer = photographs;
      document.dispatchEvent(new Event('vw-open-atlas'));
      if (staged && director[index] && !frames[index] && !walkMode?.player) {
        view = 'director-' + (index + 1);
      }
      syncPhotos();
      markViews();
    } else {
      showAdjustment(false);
      closeLanguageMenu();
      stopDiscovery();
      photographs = null; // No hidden gallery renders on later preview weather changes.
      if ($('filmOpen')) $('filmOpen').hidden = true;
      body.classList.remove('world-ui');
      body.classList.add('live-preview');
      body.append(stage);
      if (plan) stage.append(plan);
      animate = playing;
    }
    window.scrollTo({top:0,behavior:'instant'});
    resize();
    if (!smallerMotion) stage.animate([{opacity:.82},{opacity:1}],{duration:210});
    canvas.focus({preventScroll:true});
    redraw();
    update(true);
  }
  function resume() {
    if (inAtlas) send('v1beworld-preview-resume');
  }
  document.addEventListener('vw-resume',resume);
  document.addEventListener('click',event => {
    if (!inAtlas) return;
    const tile = event.target.closest('[data-camera]');
    if (!tile) return;
    const id = tile.dataset.camera;
    staged = tile.hasAttribute('data-shot');
    const i = staged ? Number(tile.dataset.shot) : frames.indexOf(id);
    if (i >= 0) index = i;
    update(true);
  });
  // Glide only once, using the director's protected focal points. Manual
  // camera input always takes over immediately and reduced motion stays still.
  function advanceReveal(now) {
    if (!reveal || walkMode?.player || !visible || !animate) return;
    if (!reveal.base) {
      reveal.start = now;
      reveal.base = staged ? compose() : {...goal};
    }
    const t = Math.min(1, (now - reveal.start) / 1850);
    const shot = director[index];
    const target = cameraMove(reveal.base, shot?.move ? shot : null, W, H, .46 + .46 * t);
    goal = target;
    if (t === 1) reveal = null;
  }
  function open(on, enter) {
    if (on === expanded) return;
    expanded = on;
    document.body.classList.toggle('expanded', on);
    if (on) {
      entering = { camera: { ...(walkReturn?.camera || goal) }, index, staged };
      tintKey = null;
      if (enter) {
        if (canWalk()) walk();
        if (!walkMode?.player && !smallerMotion && staged && frames[index] !== 'bird' &&
            typeof cameraMove === 'function') reveal = {};
      }
      animate = !smallerMotion;
      canvas.focus({ preventScroll: true });
    } else {
      reveal = null;
      leaveWalk();
      shot(entering.index, true);
      staged = entering.staged;
      goal = staged ? compose() : { ...entering.camera };
      camera = { ...goal };
      animate = !smallerMotion;
      send('v1beworld-preview-closed');
    }
    setPlay(animate && visible);
    redraw();
  }
  function receive(event) {
    if (event.source !== parent || (local ? !['null', 'file://'].includes(event.origin) : event.origin !== origin)) return;
    const data = event.data;
    if (data?.type !== 'v1beworld-preview') return;
    if (['in','out','play','weather','style'].includes(data.action)) reveal = null;
    switch (data.action) {
      case 'atlas': return showAtlas(data.on);
      case 'language':
        if (Object.hasOwn(editions, data.locale) && edition !== data.locale) showEdition(data.locale);
        break;
      case 'visible':
        visible = !!data.on;
        setPlay(animate && visible);
        break;
      case 'scroll': document.body.classList.toggle('scrollable', !!data.lock); break;
      case 'expand': open(!!data.on, data.enter); break;
      case 'photo': return photograph(data.index);
      case 'shot':
        if (!walkMode?.player && Number.isInteger(data.index) && data.index >= 0 && data.index < frames.length) {
          shot(data.index, smallerMotion);
        }
        break;
      case 'reset': shot(index); break;
      case 'in': staged = false; zoomBy(1.22); break;
      case 'out': staged = false; zoomBy(1 / 1.22); break;
      case 'play': animate = !animate; setPlay(visible && animate); break;
      case 'walk': if (expanded) walk(); break;
      case 'room': if (expanded) room(); break;
      case 'nextRoom': if (expanded && visit) room(true); break;
      case 'weather':
        if (chipSeasons.length) selectSeason(chipSeasons[(chipSeasons.findIndex(s => s.id === season) + 1) % chipSeasons.length].id);
        break;
      case 'style':
        styleChoices.find(b => b.dataset.style === (realisticStyle ? 'illustration' : 'realistic'))?.click();
        break;
      default: return;
    }
    if (expanded && !['language','visible','scroll'].includes(data.action)) canvas.focus({ preventScroll: true });
    update();
  }
  window.addEventListener('message', receive);
  // Use the same camera and playback state for the gallery's own shortcuts.
  canvas.addEventListener('pointerdown', () => send('v1beworld-preview-dismiss'));
  const galleryDoubleClick = canvas.ondblclick;
  canvas.ondblclick = event => {
    if (inAtlas) return galleryDoubleClick?.call(canvas,event);
    if (!firstPerson) shot(frames.indexOf('iso'));
  };
  const galleryKey = canvas.onkeydown;
  canvas.onkeydown = event => {
    if (inAtlas) return galleryKey.call(canvas,event);
    if (event.key === 'Home') {
      event.preventDefault();
      shot(frames.indexOf('iso'));
    } else if (event.key === ' ') {
      event.preventDefault();
      animate = !animate;
      setPlay(visible && animate);
      update();
    } else galleryKey.call(canvas, event);
  };
  // Keep the user's pose on manual changes, even when expanding the player.
  for (const name of ['pointerdown','wheel','keydown']) {
    canvas.addEventListener(name, e => {
      if (name === 'wheel' && !expanded && !e.ctrlKey && !e.metaKey) return;
      reveal = null;
      if (!walkMode?.player) staged = false;
    }, {capture:true, passive:true});
  }
  stage.onPreviewEscape = () => {
    if (!expanded || document.pointerLockElement || mouseLookLocked || performance.now()-mouseLookReleasedAt < 120) return false;
    const zoom = stage.querySelector('.room-plan.large:not([hidden]) .plan-zoom');
    if (zoom) { zoom.click(); return true; }
    if (inAtlas) {
      if (!adjustment.hidden) { showAdjustment(false); adjust.focus({preventScroll:true}); }
      else resume();
      return true;
    }
    if (visit) return false;
    send('v1beworld-preview-escape');
    return true;
  };
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && expanded && !event.defaultPrevented && !event.repeat) {
      if (inAtlas) {
        if (!cinema?.active && adjustment.hidden) resume();
        return;
      }
      event.preventDefault();
      send('v1beworld-preview-escape');
    }
  });
  canvas.addEventListener('wheel', e => {
    if (!expanded && !e.ctrlKey && !e.metaKey) e.stopImmediatePropagation();
  }, { capture: true, passive: true });
  const sheet = document.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = '../scene-preview.css?v=' + encodeURIComponent(params.get('v') || '7');
  sheet.onerror = () => send('v1beworld-preview-error');
  sheet.onload = () => {
    document.body.classList.add('live-preview');
    stage.before(atlasSlot);
    document.body.append(stage);
    const plan = $('planToggle');
    if (plan) stage.append(plan);
    const locale = params.get('lang');
    if (Object.hasOwn(editions, locale) && edition !== locale) showEdition(locale);
    setPlay(animate && visible);
    extraWorker = null;
    resize();
    shot(0, true);
    new ResizeObserver(() => {
      if (inAtlas || !staged || walkMode?.player || !W || !H) return;
      if (reveal) reveal = {};
      goal = compose();
      camera = { ...goal };
      redraw();
    }).observe(stage);
    let painted = shown;
    function follow(now) {
      advanceReveal(now);
      if ($('loading').dataset.messageKey === 'renderError') {
        send('v1beworld-preview-error');
        return;
      }
      if (shown !== painted) {
        painted = shown;
        if (inAtlas && visible && !cinema?.active) animate = playing;
        if (!ready && $('loading').hidden) {
          ready = true;
          send('v1beworld-preview-ready');
        }
        if (expanded && !transitionPending && $('loading').hidden) {
          const key = [season, firstPerson, visit?.layout.id, realisticStyle, index].join('/');
          if (key !== tintKey) {
            tintKey = key;
            try { tint = sampleHue(); } catch { tint = 26; }
            document.body.style.setProperty('--guide-accent','hsl(' + tint + ' 69% 75%)');
            document.body.style.setProperty('--hue','var(--guide-accent)');
          }
        }
        if (ready && visit && !expanded) send('v1beworld-preview-visit');
        if (ready && !cinema?.active) update();
      }
      requestAnimationFrame(follow);
    }
    requestAnimationFrame(follow);
  };
  document.head.append(sheet);
})();
