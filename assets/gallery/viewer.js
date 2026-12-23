// Mount the same controls in a single-file export and in a catalogue copy.
// Keep the gallery's actual buttons, image queue, renderer and keyboard handlers.
(() => {
  const site = document.currentScript.hasAttribute('data-site');
  const embedded = window.parent !== window && new URLSearchParams(location.search).get('embed') === '1';
  if (embedded) document.documentElement.dataset.viewer = 'ready';
  document.addEventListener(embedded ? 'vw-open-atlas' : 'DOMContentLoaded', () => {
    if (!document.getElementById('stage') || typeof viewTiles === 'undefined') return;
    const body = document.body;
    const find = sel => document.querySelector(sel);
    const make = (tag, name, parent) => {
      const node = document.createElement(tag);
      node.className = name;
      if (parent) parent.append(node);
      return node;
    };
    const icon = (path) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 24 24');
      svg.setAttribute('class','vw-icon');
      svg.setAttribute('aria-hidden','true');
      const line = document.createElementNS(svg.namespaceURI,'path');
      line.setAttribute('d',path);
      svg.append(line);
      return svg;
    };
    const strings = {
      en:['Home','Views','Interiors','Entrances','Previous','Next','Scene notes'],
      'zh-Hans':['返回主页','镜位','室内','可入建筑','上一组','下一组','场景手记'],
      'zh-Hant':['返回主頁','鏡位','室內','可入建築','上一組','下一組','場景手記']
    };
    const gallery = find('.atlas'), mast = find('.masthead');
    const number = location.pathname.match(/(?:_|\/)(\d{3,})\.html$/i)?.[1];
    body.classList.add('world-ui');
    find('meta[name="theme-color"]').content = '#fff8ee';
    const brand = find('.brand');
    // Keep the film's vector mark in the DOM. The postcard painter traces its path.
    find('.film-wordmark')?.prepend(brand.querySelector('img').cloneNode());
    const home = site ? make('a','world-home') : null;
    if (home) {
      brand.before(home);
      home.append(icon('M20 12H4m7-7-7 7 7 7'),brand);
      if (embedded) home.addEventListener('click',event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        document.dispatchEvent(new Event('vw-resume'));
      });
    }
    const title = find('.place-title');
    title.setAttribute('role','presentation');
    mast.insertBefore(title,find('.masthead-actions'));
    const badge = make('span','world-no');
    badge.textContent = number ? 'WORLD ' + number : 'WORLD';
    title.prepend(badge);
    const roomBadge = make('span','world-room',title);
    const note = make('aside','world-note');
    note.append(find('.geography'),title.querySelector('p'));

    // Keep player controls next to the canvas at every breakpoint.
    const tools = find('.console');
    stage.append(tools);
    const movement = $('movement');
    movement.prepend($('pan'));
    movement.after($('hint'));
    adjustment.prepend(styleSection);
    adjust.after(adjustment);
    adjust.setAttribute('aria-labelledby','worldAdjustLabel');
    adjust.querySelector('span').id = 'worldAdjustLabel';
    adjust.querySelector('.horizon').replaceWith(icon('M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0'));
    const entryLabel = $('revealBuildings').querySelector('span');
    entryLabel.removeAttribute('data-i18n');
    const adjustEscape = event => {
      if (event.key !== 'Escape' || adjustment.hidden) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      showAdjustment(false);
      adjust.focus({preventScroll:true});
    };
    document.addEventListener('pointerdown', event => {
      if (!adjustment.hidden && !adjustment.contains(event.target) && !adjust.contains(event.target)) showAdjustment(false);
    });
    window.addEventListener('keydown',adjustEscape,true);
    tools.addEventListener('focusout', event => {
      if (event.relatedTarget && !tools.contains(event.relatedTarget)) showAdjustment(false);
    });
    const deck = make('div','world-deck',gallery);
    const switcher = make('div','deck-switch',deck);
    const strip = make('div','deck-strip',deck);
    const sequence = find('.sequence');
    strip.append(sequence);
    // Keep the original gallery's hidden flag as the engine's entry guard.
    // Reuse its buttons in a separate lane that also works while walking.
    const roomsPane = make('div','room-lane',strip);
    roomsPane.append(roomGallery,roomCards);
    roomCards.setAttribute('role','group');
    roomCards.setAttribute('aria-labelledby','roomGalleryTitle');
    let returnToStreet = false;
    roomCards.addEventListener('click',event => {
      returnToStreet = false;
      const tile = event.target.closest('button[data-room-id]');
      if (!tile || !walkMode?.player) return;
      if (tile.dataset.roomId === visit?.layout.id) {
        event.stopPropagation();
        canvas.focus({preventScroll:true});
        return;
      }
      // Return through the normal navigation path before opening the new room.
      returnToStreet = visit ? visit.restore.fromStreet : true;
      leaveWalk();
    },true);
    roomCards.addEventListener('click',() => {
      if (!returnToStreet || !visit) return;
      const d = visit.layout.door.normal;
      visit.restore = {fromStreet:true,firstPerson:true,d,
        yaw:Math.atan2(-d[1],-d[0])*180/Math.PI,pitch:-4};
    });
    deck.append(note);
    // Match the preview's order, including shots without a named city camera.
    const shots = cinema?.fitted && $('directorData') ? read('directorData').shots : [];
    const directed = [];
    const views = $('views');
    const overview = views.firstElementChild;
    shots.forEach((shot,i) => {
      let button = Array.from(views.children).find(b => b.dataset.camera === shot.view);
      if (!button) {
        const id = 'director-' + (i+1);
        button = make('button','frame-card');
        button.type = 'button';
        button.dataset.camera = id;
        const image = new Image();
        image.alt = '';
        button.append(image);
        make('span','',button);
        cameras[id] = cinema.fitted(shot);
        viewTiles.push({id,image});
      }
      const id = button.dataset.camera;
      button.onclick = () => { setView(id); goal = cinema.fitted(shot); };
      button.dataset.shot = i;
      views.insertBefore(button,overview);
      directed.push({id,label:button.lastElementChild,i});
    });
    // The two camera shortcuts also get real images from this world's renderer.
    for (const button of sequence.querySelectorAll('.camera-shortcuts button')) {
      const key = button.dataset.camera;
      const image = new Image();
      image.alt = '';
      image.draggable = false;
      button.className = 'frame-card';
      button.removeAttribute('data-i18n');
      button.replaceChildren(image);
      make('span','',button).textContent = viewNames[key];
      if (key === 'cine') button.prepend(icon('M5 7c-6 3-4 9 5 10 10 1 16-6 8-10M6 3l-1 4 4 2m2 0 5 3-5 3Z'));
      viewTiles.push({id:key === 'cine' ? 'iso' : key,image});
      $('views').append(button);
    }
    lastPhotoKey = '';
    syncPhotos();
    const groups = [sequence,roomsPane];
    const lanes = [$('views'),roomCards];
    const tabs = groups.map((group,i) => {
      const tab = make('button','deck-tab',switcher);
      tab.type = 'button';
      tab.setAttribute('aria-controls',lanes[i].id);
      tab.append(icon(i ? 'M4 21V3h13v18M2 21h20M13 12v1' :
        'M2 7h5l2-3h6l2 3h5v13H2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0'));
      make('span','',tab);
      make('small','',tab).textContent = lanes[i].childElementCount;
      tab.onclick = () => {
        choose(i);
        if (phone) strip.scrollIntoView({block:'nearest',behavior:smallerMotion?'instant':'smooth'});
      };
      return tab;
    });
    let selected = 0;
    const arrows = [-1,1].map(direction => {
      const arrow = make('button','deck-arrow',strip);
      arrow.type = 'button';
      arrow.append(icon(direction < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'));
      arrow.onclick = () => {
        const lane = lanes[selected];
        lane.scrollBy({left:direction*lane.clientWidth*.8,behavior:smallerMotion?'instant':'smooth'});
      };
      return arrow;
    });
    function updateArrows() {
      const lane = lanes[selected];
      arrows[0].hidden = lane.scrollLeft <= 3;
      arrows[1].hidden = lane.scrollWidth - lane.clientWidth - lane.scrollLeft <= 3;
    }
    function choose(index) {
      selected = index;
      groups.forEach((group,i) => {
        group.classList.toggle('deck-inactive',i !== index);
        tabs[i].setAttribute('aria-pressed',String(i === index));
      });
      if (!index) markViews();
      updateArrows();
    }
    let lastMode, lastRoom;
    function availability() {
      if (!body.classList.contains('world-ui') || cinema?.active) return;
      const room = visit?.layout.id;
      const changed = lastMode !== body.dataset.mode || lastRoom !== room;
      tabs[1].hidden = !roomTiles.length || !interiorOverlay || walkMode?.unavailable || firstPersonUnavailable;
      roomBadge.hidden = !visit;
      if (visit) roomBadge.textContent = roomName(visit.layout);
      for (const {button} of roomTiles) button.setAttribute('aria-pressed', String(button.dataset.roomId === room));
      if (changed || tabs[1].hidden) choose(tabs[1].hidden ? 0 : room ? 1 : selected);
      if (changed && room && selected === 1) {
        const active = roomCards.querySelector('[aria-pressed=true]');
        if (active) roomCards.scrollLeft = active.offsetLeft - 2;
      }
      if (phone && changed) window.scrollTo({top:0,behavior:'instant'});
      lastMode = body.dataset.mode;
      lastRoom = room;
    }
    const mode = new MutationObserver(availability);
    mode.observe(body,{attributes:true,attributeFilter:['data-mode','class']});
    mode.observe(roomGallery,{attributes:true,attributeFilter:['hidden']});
    document.addEventListener('vw-open-atlas',availability);
    const layout = new ResizeObserver(updateArrows);
    for (const lane of lanes) {
      layout.observe(lane);
      lane.addEventListener('scroll',updateArrows,{passive:true});
    }
    const notes = make('details','world-notes');
    const archive = $('making-of');
    archive.before(notes);
    const summary = make('summary','band',notes);
    notes.append(archive);
    // Keep the archive, credit links and its fragment URL reachable.
    const revealNotes = () => {
      if (location.hash === '#making-of') {
        notes.open = true;
        archive.scrollIntoView();
      }
    };
    addEventListener('hashchange',revealNotes);
    function localize() {
      const [homeText,views,rooms,entry,prev,next,info] = strings[edition] || strings.en;
      const back = embedded ? ({en:'Back to explore','zh-Hans':'返回漫游','zh-Hant':'返回漫遊'})[edition] : homeText;
      for (const {id,label,i} of directed) {
        const names = {en:['Main view','Surroundings','Detail'],'zh-Hans':['主景','周边','特写'],'zh-Hant':['主景','周邊','特寫']};
        const name = labels.titles?.[id];
        label.textContent = viewNames[id] = name && !/^(视角|視角|View)\s*\d+$/i.test(name)
          ? name : names[edition][i === 0 ? 0 : shots[i].role === 'setting' ? 1 : 2];
      }
      if (overview && landscapeMode) overview.lastElementChild.textContent = ({en:'Overview','zh-Hans':'全景','zh-Hant':'全景'})[edition];
      if (roomGallery.hidden && walkMode?.player) {
        for (const {room,button,caption} of roomTiles) {
          caption.textContent = labels.galleryNames?.[room.id] || roomName(room);
          button.setAttribute('aria-label',labels.enter + ' · ' + caption.textContent);
        }
      }
      if (visit) roomBadge.textContent = roomName(visit.layout);
      if (home) {
        const link = new URL('../index.html',location.href);
        if (number) link.searchParams.set('world',number);
        link.searchParams.set('lang',edition);
        home.href = link.href;
        home.setAttribute('aria-label',back + ' · VibeWorld');
        home.title = back;
      }
      tabs[0].querySelector('span').textContent = views;
      tabs[1].querySelector('span').textContent = rooms;
      arrows[0].setAttribute('aria-label',prev);
      arrows[1].setAttribute('aria-label',next);
      entryLabel.textContent = entry;
      $('revealBuildings').setAttribute('aria-label',labels.discover_interiors);
      $('revealBuildings').title = labels.interior_instruction;
      adjust.title = labels.adjust;
      summary.textContent = info;
      $('placeName').title = labels.name;
    }
    new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    localize();
    if (!embedded && params.get('atlas') === '1') {
      const shot = Number(params.get('shot'));
      const cue = Number.isInteger(shot) && shots[shot-1];
      if (cue && !requestedRoom) {
        resize();
        const id = cue.view && cameras[cue.view] ? cue.view : 'director-' + shot;
        setView(id,null);
        goal = cinema.fitted(cue);
        camera = {...goal};
      }
      if (conditionStates.has(params.get('season'))) selectSeason(params.get('season'));
      if (params.get('style') === 'art' && realisticStyle) styleChoices.find(b => b.dataset.style === 'illustration')?.click();
      if (params.get('paused') === '1') setPlay(false);
    }
    availability();
    revealNotes();
  },{once:true});
})();
