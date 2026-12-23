(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const launch = document.querySelector('.launch');
  const feature = $('feature'), hud = feature.querySelector('.world-hud');
  const tools = feature.querySelector('.scene-tools');
  const enter = $('enter'), touch = $('touch'), picker = $('picker');
  const entryView = 'iso';
  const byAction = action => feature.querySelector('[data-action="' + action + '"]');
  const prompt = $('prompt'), draft = $('prompt-text'), copyStatus = $('copy-status');
  const catalog = CATALOG_WORLDS;
  const byId = new Map(catalog.map(w => [w.id, w]));
  const params = new URLSearchParams(location.search);
  const siteBase = document.baseURI;
  const languageLinks = document.querySelectorAll('a[data-language-link], a[href^="worlds/"]');
  const local = location.protocol === 'file:';
  const origin = local ? '*' : location.origin;
  const coarse = matchMedia('(pointer:coarse)');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const thumbnails = $('thumbnails'), board = $('storyboard'), shotButton = $('next-shot');
  const still = (world, i = 0) => 'media/frames/' + world.id + (i ? '-second.jpg' : '-opening.jpg');
  const revision = new URL(document.currentScript.src).searchParams.get('v') || '1';
  const poster = $('scene-poster'), status = $('scene-status');
  let scene = $('feature-scene');
  let current = byId.get(params.get('world')) || byId.get(launch.dataset.start) || catalog[0];
  let ready = false, failed = false, expanded = false, interactive = false, visible = true;
  let state = {}, loading, timeout, lastFocus, message, waitingToEnter = false;
  let inAtlas = false;
  let candidate, page = 0, filtered = [], mapMode = false;
  const language = installLanguageMenu(translations, {
    walkMode: 'Walk', visitMode: 'Walk · Interiors', orbitMode: 'Free orbit', nextRoom: 'Next room',
    walkHint: 'WASD to move · Drag to look', padHint: 'Use the pad to move · Swipe to look',
    orbitHint: 'Drag to rotate · Scroll to zoom', pinchHint: 'Swipe to rotate · Pinch to zoom',
    roomHint: 'Tap the map to enlarge · Tap the route to change destination',
    previewLoading: 'Loading world…', previewUnavailable: 'Preview unavailable. Open the full world ↗',
    touchDone: 'Scroll page', interact: 'Touch to explore', walk: 'Walk', exitWalk: 'Overview',
    indoors: 'Step inside', outdoors: 'Go outside', art: 'Sketch', nextShot: 'Choose shot',
    placeTemplate: 'Use v1beworld to create a walkable offline HTML scene. Place and mood — …',
    copied: 'Copied. Paste into Codex or Claude Code.', selected: 'Text selected. Copy it manually.',
    draft: 'Use v1beworld to generate an offline HTML scene of {name} ({place}), {size} × {size} m. {detail}',
  }, syncLanguage);
  const words = () => language.words;
  const label = world => world[language.code] || world.en;
  const image = world => 'media/worlds/' + world.id + '.webp';
  const globe = createWorldGlobe(catalog, $('globe').querySelector('canvas'), $('planet'), locate);
  // Alternate regions and kinds, keeping a stable sequence through all worlds.
  const buckets = new Map();
  for (const world of catalog) {
    const key = world.region + '/' + world.kind;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(world);
  }
  const reel = [];
  for (let i = 0; reel.length < catalog.length; i++) {
    for (const group of buckets.values()) if (group[i]) reel.push(group[i]);
  }
  function adjacent(world, delta) {
    return reel[(reel.indexOf(world) + delta + reel.length) % reel.length];
  }
  function card(world, detailed) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.world = world.id;
    const {name, place} = label(world);
    button.setAttribute('aria-label', name + ' · ' + place);
    button.title = name + ' · ' + place;
    if (world === current) button.setAttribute('aria-current', 'true');
    const thumb = new Image();
    if (detailed && world.stills) {
      button.classList.add('with-still');
      thumb.src = still(world);
    } else thumb.src = image(world);
    thumb.alt = '';
    thumb.draggable = false;
    const title = document.createElement('span');
    title.textContent = name;
    button.append(thumb, title);
    if (detailed) {
      const serial = document.createElement('small');
      serial.textContent = world.id;
      button.append(serial);
    }
    return button;
  }
  // Retain overlapping thumbnails and animate from their actual on-screen
  // positions, including when a second arrow press interrupts the first.
  let railLocale;
  function syncRail() {
    const old = new Map([...thumbnails.children].map(b => [b.dataset.world, b]));
    const previous = thumbnails.querySelector('[aria-current]')?.dataset.world;
    const slide = previous && previous !== current.id && !reduce.matches;
    const origins = new Map();
    if (slide) for (const b of old.values()) {
      if (b.offsetWidth) origins.set(b, b.getBoundingClientRect().left);
    }
    const n = Math.min(5, reel.length);
    const cards = Array.from({length:n}, (_, i) => {
      const world = adjacent(current, i - Math.floor(n / 2));
      const b = railLocale === language.code && old.get(world.id) || card(world, false);
      if (world === current) b.setAttribute('aria-current','true');
      else b.removeAttribute('aria-current');
      return b;
    });
    thumbnails.replaceChildren(...cards);
    railLocale = language.code;
    if (!slide) return;
    const direction = adjacent(current, -1).id === previous || adjacent(current, -2).id === previous ? 1 : -1;
    const positions = cards.map(b => b.getBoundingClientRect());
    cards.forEach((b, i) => {
      const r = positions[i];
      if (!r.width) return;
      const oldX = origins.get(b);
      const dx = oldX == null ? direction * (origins.size && old.has(current.id) ? r.width + 12 : 24) : oldX - r.left;
      b.animate([{translate:dx+'px 0', opacity:oldX == null ? 0 : 1}, {translate:'0 0',opacity:1}],
        {duration:245, easing:'cubic-bezier(.2,.76,.24,1)'});
    });
  }
  function syncStory() {
    const text = label(current);
    $('feature-title').textContent = text.name;
    $('world-number').textContent = current.id;
    $('feature-detail').textContent = text.place;
    $('synopsis').textContent = text.description;
    $('world-name').textContent = text.name;
    scene.title = text.name + ' · ' + words().album;
    const length = Array.from(text.name).length;
    launch.dataset.length = language.code === 'en'
      ? (length > 25 ? 'long' : length > 12 ? 'medium' : 'short')
      : (length > 9 ? 'long' : length > 4 ? 'medium' : 'short');
    syncRail();
    $('globe').hidden = !current.center;
    globe.badge(current);
  }
  function urlFor(world, embed, pose = state) {
    const url = new URL('worlds/' + world.file, siteBase);
    url.searchParams.set('v', revision);
    url.searchParams.set('lang', inAtlas && state.locale ? state.locale : language.code);
    if (embed) url.searchParams.set('embed', '1');
    else {
      url.searchParams.delete('embed');
      url.searchParams.set('atlas', '1');
      if (pose.view) url.searchParams.set('view', pose.view);
      if (pose.directed) url.searchParams.set('shot',pose.index + 1);
      if (state.season) url.searchParams.set('season', state.season);
      if (pose.room) url.searchParams.set('room', pose.room);
      if (state.illustrated) url.searchParams.set('style','art');
      if (state.playing === false) url.searchParams.set('paused','1');
    }
    return url.href;
  }
  function remember() {
    const url = new URL(location.href);
    url.searchParams.set('world', current.id);
    url.searchParams.set('lang', language.code);
    try { history.replaceState(history.state, '', url); } catch { /* Local file URLs may forbid changes. */ }
  }
  function syncLanguage() {
    for (const node of document.querySelectorAll('[data-i18n="browseAllWorlds"], [data-i18n="allCollection"]')) {
      node.textContent = words()[node.dataset.i18n].replace(/\d+/, catalog.length);
    }
    for (const link of languageLinks) {
      const url = new URL(link.href);
      url.searchParams.set('lang', language.code);
      link.href = url.href;
    }
    closeBoard();
    board.replaceChildren();
    syncStory();
    controls();
    notice(message);
    if (ready) send('language', { locale: language.code });
  }
  function send(action, args = {}) {
    scene.contentWindow?.postMessage({ type: 'v1beworld-preview', action, ...args }, origin);
  }
  function notice(key) {
    message = key;
    status.hidden = !key;
    status.textContent = key ? words()[key] : '';
    if (key === 'previewUnavailable') {
      const link = document.createElement('a');
      link.href = enter.href;
      link.textContent = status.textContent;
      status.replaceChildren(link);
    }
  }
  const hints = new Set();
  let hintTimer;
  function hint(mode,feedback) {
    const node = $('explore-hint');
    if (mode && hints.has(mode)) return;
    clearTimeout(hintTimer);
    node.hidden = !mode && !feedback;
    if (node.hidden) return;
    if (mode) hints.add(mode);
    node.textContent = feedback || words()[mode];
    hintTimer = setTimeout(() => { node.hidden = true; }, 3800);
  }
  function cameraHint(walking) {
    const small = coarse.matches || innerWidth <= 760;
    hint(walking ? (small ? 'padHint' : 'walkHint') : (small ? 'pinchHint' : 'orbitHint'));
  }
  function controls() {
    enter.href = urlFor(current, false, {view: entryView});
    $('open-world').href = urlFor(current, false);
    scene.inert = !ready;
    hud.hidden = !expanded || inAtlas;
    tools.hidden = inAtlas || !ready || !state.shots;
    const lock = coarse.matches && !expanded && !interactive;
    touch.hidden = !coarse.matches || expanded;
    touch.textContent = lock ? words().interact : words().touchDone;
    touch.setAttribute('aria-pressed', String(!lock));
    const street = !!state.walking;
    $('access').textContent = !state.shots ? '' :
      state.canVisit ? words().visitMode : state.canWalk ? words().walkMode : words().orbitMode;
    const place = label(current).name;
    $('hud-number').querySelector('b').textContent = current.id;
    $('world-name').textContent = state.roomName || place;
    $('world-mode').textContent = state.room
      ? (state.roomIndex ? state.roomIndex + ' / ' + state.roomCount : place)
      : street ? words().walk : state.view === 'iso' ? state.name : words().orbitMode;
    $('film').hidden = !state.film;
    $('film').title = words().playFilm;
    if (state.film) {
      const film = new URL($('open-world').href);
      film.search = new URLSearchParams({film:'1',lang:language.code,v:revision});
      $('film').href = film;
    }
    feature.classList.toggle('walking', street);
    $('shot-index').textContent = serial(state.index || 0) + ' / ' + serial((state.shots?.length || 1) - 1);
    if (street) closeBoard();
    for (const b of board.children) b.setAttribute('aria-pressed', String(+b.dataset.index === state.index));
    $('shot-label').textContent = state.name || '';
    $('next-shot').title = words().nextShot;
    $('next-shot').setAttribute('aria-label', [state.name, words().nextShot].join(' · '));
    const change = (action, title) => {
      const b = byAction(action);
      b.hidden = !title;
      if (title) {
        b.querySelector('span').textContent = b.title = title;
        b.setAttribute('aria-label',title);
      }
    };
    change('walk', !state.room && state.canWalk && (street ? words().exitWalk : words().walk));
    change('room', state.canVisit && (state.room ? words().outdoors : words().indoors));
    change('nextRoom', state.room && state.roomCount > 1 && words().nextRoom);
    change('weather', state.weather);
    change('style', state.style && (state.style === '3D' ? words().art : '3D'));
    byAction('walk').querySelector('use').setAttribute('href',street ? '#i-cube' : '#i-walk');
    byAction('style').querySelector('use').setAttribute('href',state.style === '3D' ? '#i-wand' : '#i-cube');
    byAction('play').setAttribute('aria-pressed', String(!!state.playing));
    byAction('play').querySelector('use').setAttribute('href', state.playing ? '#i-pause' : '#i-play');
    if (expanded && Number.isFinite(state.tint)) feature.style.setProperty('--hue', state.tint);
  }
  function syncTouch() {
    controls();
    send('scroll', {lock: coarse.matches && !expanded && !interactive});
  }
  function visibility() {
    if (ready) send('visible', {on: !document.hidden && (visible || expanded) && !picker.open && !prompt.open});
  }
  const serial = i => String(i + 1).padStart(2, '0');
  function closeBoard(restore = false) {
    if (board.hidden) return;
    board.hidden = true;
    shotButton.setAttribute('aria-expanded','false');
    if (restore) shotButton.focus({preventScroll:true});
  }
  function openBoard() {
    if (!state.shots) return;
    if (!board.childElementCount) state.shots.forEach((shot, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.index = i;
      b.title = shot.name;
      b.setAttribute('aria-pressed', String(i === state.index));
      const img = new Image();
      img.alt = '';
      const number = document.createElement('b'), title = document.createElement('span');
      number.textContent = serial(i);
      title.textContent = shot.name;
      const frame = document.createElement('div');
      if (current.stills && shot.directed && i === 1) frame.className = 'postcard';
      frame.append(img);
      b.append(frame, number, title);
      b.onclick = () => { closeBoard(true); send('shot',{index:i}); };
      board.append(b);
      if (current.stills && shot.directed && i < 2) img.src = still(current, i);
      else if (shot.view === 'iso') {
        img.className = 'model';
        img.src = image(current);
      } else send('photo',{index:i});
    });
    board.hidden = false;
    shotButton.setAttribute('aria-expanded','true');
    board.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  }
  shotButton.onclick = () => board.hidden ? openBoard() : closeBoard();
  document.addEventListener('pointerdown', e => {
    if (!shotButton.contains(e.target) && !board.contains(e.target)) closeBoard();
  });
  document.addEventListener('focusin', e => {
    if (e.target !== shotButton && !board.contains(e.target)) closeBoard();
  });
  board.onkeydown = e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const n = board.childElementCount;
    board.children[(+e.target.dataset.index + (e.key === 'ArrowRight' ? 1 : -1) + n) % n].focus();
  };
  function enlarge(on, view) {
    closeBoard();
    if (on === expanded) return;
    const rect = feature.getBoundingClientRect();
    if (on) lastFocus = document.activeElement;
    else hint(null);
    expanded = on;
    document.documentElement.classList.toggle('preview-open', on);
    feature.classList.toggle('expanded', on);
    document.querySelectorAll('.masthead, .skip, .story, .explore, .collection, .guide, .footer').forEach(el => { el.inert = on; });
    hud.hidden = !on;
    if (on) {
      feature.setAttribute('role','dialog');
      feature.setAttribute('aria-modal','true');
      feature.setAttribute('aria-label', label(current).name);
    } else {
      for (const key of ['role','aria-modal','aria-label']) feature.removeAttribute(key);
    }
    if (!reduce.matches) {
      if (on) {
        const polygon = (x,y,w,h,lean,rise) => 'polygon(' +
          [ [x+lean,y], [x+w,y], [x+w,y+h-rise], [x,y+h] ].map(([a,b]) => a+'px '+b+'px').join(',') + ')';
        feature.animate([
          {clipPath:polygon(rect.left,rect.top,rect.width,rect.height,innerWidth > 700 ? rect.width*.04 : 0,9)},
          {clipPath:polygon(0,0,innerWidth,innerHeight,0,0)}
        ], {duration:355,easing:'cubic-bezier(.22,.75,.2,1)'});
      } else scene.animate([{transform:'scale(1.04)',opacity:.7},{transform:'scale(1)',opacity:1}], {duration:250});
    }
    interactive = false;
    syncTouch();
    send('expand', {on, view});
    visibility();
    if (on) {
      $('leave').focus({preventScroll:true});
      cameraHint(false);
    } else restoreFocus();
  }
  function restoreFocus() {
    const target = lastFocus?.isConnected && lastFocus !== document.body && lastFocus !== scene ? lastFocus : enter;
    target.focus({preventScroll:true});
  }
  let mounting, retiring, fade;
  function finishFade() {
    clearTimeout(fade);
    retiring?.remove();
    retiring = null;
    poster.hidden = ready;
  }
  function failure() {
    finishFade();
    clearTimeout(timeout);
    clearTimeout(loading);
    if (inAtlas) {
      // A failed renderer still has a self-contained destination.
      location.replace(urlFor(current,false));
      return;
    }
    ready = false;
    waitingToEnter = false;
    failed = true;
    enlarge(false);
    poster.hidden = false;
    feature.classList.remove('ready');
    controls();
    notice('previewUnavailable');
  }
  // Freeze the last good frame while the reel moves. Only the last selection
  // gets a new renderer. Old messages can never unlock a newer scene.
  function load(world) {
    clearTimeout(timeout);
    clearTimeout(loading);
    clearTimeout(mounting);
    if (ready) {
      send('visible', {on:false});
      finishFade();
      retiring = scene;
      retiring.removeAttribute('id');
      retiring.className = 'retiring';
      retiring.setAttribute('aria-hidden', 'true');
    }
    // A click can arrive before the first animation frame mounts this world.
    if (world !== current) waitingToEnter = false;
    current = world;
    ready = failed = interactive = false;
    state = {};
    feature.style.removeProperty('--hue');
    closeBoard();
    board.replaceChildren();
    notice(waitingToEnter ? 'previewLoading' : undefined);
    feature.classList.remove('ready');
    poster.classList.toggle('has-cover', !!world.stills);
    poster.querySelector('img').src = world.stills ? still(world) : image(world);
    poster.hidden = false;
    const next = document.createElement('iframe');
    next.id = 'feature-scene';
    next.inert = true;
    next.addEventListener('error', () => { if (next === scene) failure(); });
    if (scene !== retiring) scene.remove();
    scene = next;
    syncStory();
    controls();
    function mount() {
      next.src = urlFor(world, true);
      $('scene-status').before(next);
      loading = setTimeout(() => notice('previewLoading'), 700);
      timeout = setTimeout(failure, 20000);
    }
    if (retiring) mounting = setTimeout(mount, 115);
    else mount();
  }
  function choose(world) {
    if (!world) return;
    if (picker.open) picker.close();
    const restore = $('thumbnails').contains(document.activeElement);
    if (current !== world || failed) load(world);
    else if (ready) send('reset');
    pick();
    remember();
    if (restore) $('thumbnails').querySelector('[aria-current]').focus({preventScroll:true});
    if (launch.getBoundingClientRect().top < -50) launch.scrollIntoView({block:'start'});
  }
  window.addEventListener('message', e => {
    if (!scene.isConnected || !scene.contentWindow || e.source !== scene.contentWindow || (local ? !['null','file://'].includes(e.origin) : e.origin !== origin)) return;
    const data = e.data;
    if (data?.type === 'v1beworld-preview-error') return failure();
    if (data?.type === 'v1beworld-preview-ready') {
      clearTimeout(timeout);
      clearTimeout(loading);
      ready = true;
      failed = false;
      notice();
      feature.classList.add('ready');
      if (reduce.matches) finishFade();
      else fade = setTimeout(finishFade, 310);
      send('language', {locale:language.code});
      syncTouch();
      visibility();
      if (waitingToEnter) {
        waitingToEnter = false;
        enlarge(true, entryView);
      }
    } else if (data?.type === 'v1beworld-preview-resume' && inAtlas) {
      return resume();
    } else if (data?.type === 'v1beworld-preview-state' && ready) {
      if (inAtlas) {
        state = data;
        const url = urlFor(current,false);
        if (!local && history.state?.vwAtlas && location.href !== url) history.replaceState(history.state,'',url);
        return;
      }
      if (expanded && !state.walking && data.walking && !data.room) cameraHint(true);
      if (expanded && !state.room && data.room) hint('roomHint');
      if (expanded && state.room && !data.room) hint(null);
      if (expanded && data.weather && state.weather && data.weather !== state.weather) hint(null,data.weather);
      state = data;
    } else if (data?.type === 'v1beworld-preview-closed' && !expanded) return restoreFocus();
    else if (data?.type === 'v1beworld-preview-photo' && ready) {
      const img = board.children[data.index]?.querySelector('img');
      if (img && /^data:image\/(webp|jpeg|png);base64,/.test(data.src)) img.src = data.src;
      return;
    } else if (data?.type === 'v1beworld-preview-dismiss') return closeBoard();
    else if (data?.type === 'v1beworld-preview-escape') return enlarge(false);
    else if (data?.type === 'v1beworld-preview-visit' && ready) return enlarge(true);
    else return;
    controls();
  });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; visibility(); }).observe(feature);
  document.addEventListener('visibilitychange', visibility);
  feature.addEventListener('click', e => {
    const b = e.target.closest('[data-action]');
    if (b && ready) send(b.dataset.action);
  });
  $('leave').onclick = () => enlarge(false);
  // The address is still a standalone, reloadable export. Ordinary navigation
  // keeps this live iframe, including its walker, current pose and floor plan.
  function showAtlas(on) {
    if (on === inAtlas) return;
    inAtlas = on;
    if (!on && state.locale !== language.code) language.select(state.locale);
    hint(null);
    closeBoard();
    controls();
    send('atlas',{on});
    if (!on) $('open-world').focus({preventScroll:true});
  }
  function resume() {
    if (history.state?.vwAtlas === current.id) history.back();
    else showAtlas(false);
  }
  $('open-world').addEventListener('click',event => {
    if (!expanded || !state.inlineAtlas || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    try {
      history.pushState({vwAtlas:current.id},'',local ? location.href : urlFor(current,false));
    } catch { /* File previews without history still support the return button. */ }
    showAtlas(true);
  });
  window.addEventListener('popstate',event => {
    if (event.state?.vwAtlas) {
      if (event.state.vwAtlas !== current.id || !ready) { location.reload(); return; }
      if (!expanded) enlarge(true);
      showAtlas(true);
    } else if (inAtlas) {
      showAtlas(false);
      remember();
    }
  });
  enter.addEventListener('click', e => {
    if (failed || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    if (!ready) {
      waitingToEnter = true;
      notice('previewLoading');
      return;
    }
    enlarge(true, entryView);
  });
  touch.onclick = () => { interactive = !interactive; syncTouch(); };
  coarse.addEventListener('change', () => { interactive = false; syncTouch(); });
  document.addEventListener('keydown', e => {
    if (inAtlas) {
      if (e.key === 'Escape') resume();
      return;
    }
    if (expanded && e.key === 'Tab') {
      const items = [...feature.querySelectorAll('iframe, button, a[href]')].filter(el => !el.inert && el.offsetWidth);
      if (e.shiftKey && document.activeElement === items[0]) {
        e.preventDefault(); items.at(-1).focus();
      } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
        e.preventDefault(); items[0].focus();
      }
    }
    if (e.key === 'Escape') {
      if (!board.hidden) return closeBoard(true);
      waitingToEnter = false;
      if (expanded) enlarge(false);
    }
  });
  $('prev-world').onclick = () => choose(adjacent(current, -1));
  $('next-world').onclick = () => choose(adjacent(current, 1));
  const rail = document.querySelector('.rail');
  rail.addEventListener('keydown', e => {
    if (e.altKey || e.metaKey || e.ctrlKey || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    choose(adjacent(current, e.key === 'ArrowLeft' ? -1 : 1));
  });
  let start;
  rail.addEventListener('touchstart', e => {
    start = e.touches.length === 1 ? e.touches[0] : null;
  }, {passive:true});
  rail.addEventListener('touchend', e => {
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.clientX;
    const dy = e.changedTouches[0].clientY - start.clientY;
    start = null;
    if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    e.preventDefault();
    choose(adjacent(current, dx < 0 ? 1 : -1));
  }, {passive:false});
  for (const el of [$('thumbnails'),$('results')]) el.onclick = e => {
    const b = e.target.closest('button[data-world]');
    if (b) choose(byId.get(b.dataset.world));
  };

  function locate(world, center = true) {
    candidate = world;
    const pane = picker.querySelector('.candidate');
    pane.querySelector('img').src = image(world);
    pane.querySelector('small').textContent = 'WORLD ' + world.id;
    pane.querySelector('strong').textContent = label(world).name;
    pane.querySelector('span').textContent = label(world).place;
    globe.locate(world, center);
  }
  const perPage = () => innerWidth <= 590 ? 6 : innerWidth <= 845 ? 9 : 10;
  const normalize = s => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  function display(p) {
    const n = perPage();
    const count = Math.ceil(filtered.length / n);
    page = count ? (p + count) % count : 0;
    $('results').replaceChildren(...filtered.slice(page*n, page*n+n).map(w => card(w, true)));
    $('count').textContent = count ? (page + 1) + ' / ' + count : '0';
    $('no-match').hidden = !!count;
    picker.querySelectorAll('.pager button').forEach(b => { b.disabled = count < 2; });
  }
  function search() {
    const kind = $('category').value;
    const term = normalize($('search').value);
    const number = /^\d+$/.test(term) ? term.padStart(3, '0') : null;
    filtered = catalog.filter(w => (kind === 'all' || w.kind === kind) &&
      (number ? w.id === number : ['en','zh-Hans','zh-Hant'].some(k => normalize(w[k].name + w[k].place).includes(term))));
    display(0);
  }
  function browse(map) {
    mapMode = map;
    $('picker-title').textContent = map ? words().earth : words().album;
    picker.querySelector('.index-pane').hidden = map;
    picker.querySelector('.map-pane').hidden = !map;
    picker.classList.toggle('atlas-map', map);
    picker.showModal();
    visibility();
    if (map) locate(current);
    else if ($('search').value || $('category').value !== 'all') display(page);
    else {
      filtered = catalog;
      display(Math.floor(catalog.indexOf(current)/perPage()));
    }
  }
  picker.addEventListener('click', e => {
    const b = e.target.closest('[data-dir]');
    if (!b) return;
    const dir = Number(b.dataset.dir);
    if (mapMode) locate(adjacent(candidate, dir));
    else display(page + dir);
  });
  $('category').onchange = $('search').oninput = search;
  $('select-world').onclick = () => choose(candidate);
  $('globe').onclick = () => browse(true);
  document.querySelectorAll('[data-book]').forEach(link => link.addEventListener('click', e => {
    if (e.metaKey || e.shiftKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    browse(false);
  }));
  window.addEventListener('resize', () => {
    if (picker.open && !mapMode) display(Math.min(page, Math.max(0, Math.ceil(filtered.length/perPage())-1)));
  });
  for (const dialog of [picker,prompt]) {
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('close', visibility);
    dialog.addEventListener('click', e => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
    });
  }

  const drafts = new Map();
  let draftType = 'current';
  function key() { return (draftType === 'current' ? current.id : 'custom') + language.code; }
  function selectDraft(type) {
    draftType = type;
    for (const b of prompt.querySelectorAll('[data-draft]')) b.setAttribute('aria-pressed', String(type === b.dataset.draft));
    const text = label(current);
    const tokens = {place:text.place, name:text.name, size:current.size, detail:text.description};
    const template = draftType === 'current' ? words().draft : words().placeTemplate;
    draft.value = drafts.get(key()) ?? template.replace(/\{(\w+)\}/g, (_, k) => tokens[k]);
    copyStatus.textContent = '';
  }
  for (const b of prompt.querySelectorAll('[data-draft]')) b.onclick = () => {
    selectDraft(b.dataset.draft);
    draft.focus();
    const i = draft.value.indexOf('…');
    if (i >= 0) draft.setSelectionRange(i, i+1);
  };
  function make(e) {
    e.preventDefault();
    selectDraft('current');
    prompt.showModal();
    visibility();
  }
  $('make').onclick = $('take-prompt').onclick = make;
  prompt.querySelector('a').onclick = () => prompt.close();
  draft.oninput = () => { drafts.set(key(), draft.value); copyStatus.textContent = ''; };
  $('copy').onclick = async () => {
    let copied = false;
    try { await navigator.clipboard.writeText(draft.value); copied = true; }
    catch {
      draft.focus();
      draft.select();
      try { copied = document.execCommand('copy'); } catch { /* manual selection remains */ }
    }
    copyStatus.textContent = copied ? words().copied : words().selected;
  };

  const grid = document.querySelector('.world-grid'), random = $('surprise');
  function pick() {
    const kind = grid.dataset.filter || 'all';
    const pool = catalog.filter(w => (kind === 'all' || w.kind === kind) && w !== current);
    const world = pool[Math.floor(Math.random()*pool.length)];
    random.hidden = !world;
    if (world) {
      random.href = 'worlds/' + world.file + '?lang=' + language.code;
      random.dataset.id = world.id;
    }
  }
  $('filters').onclick = e => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    const type = grid.dataset.filter = b.dataset.filter;
    for (const btn of $('filters').children) btn.setAttribute('aria-pressed', String(btn === b));
    for (const item of grid.children) item.hidden = type !== 'all' && item.dataset.kind !== type;
    pick();
  };
  $('filters').hidden = $('models').hidden = false;
  $('models').onclick = () => $('models').setAttribute('aria-pressed', String(grid.classList.toggle('models')));
  random.onclick = e => {
    if (e.metaKey || e.shiftKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    choose(byId.get(random.dataset.id));
  };
  $('languageOptions').addEventListener('click', remember);
  pick();
  syncLanguage();
  // Let the shell paint before mounting the first renderer.
  requestAnimationFrame(() => { if (!scene.contentWindow) load(current); });
})();
