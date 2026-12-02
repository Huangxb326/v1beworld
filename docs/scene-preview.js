(() => {
  const controls = document.createElement('div');
  controls.className = 'preview-controls';
  const row = document.createElement('div');
  row.className = 'preview-actions';
  const room = document.createElement('button');
  room.type = 'button';
  room.className = 'preview-room';
  room.setAttribute('aria-controls', 'fig');
  row.append(styleGroup, room);
  controls.append(row, $('hint'));
  stage.after(controls);
  stage.append($('playbackSlot'));

  function syncControls() {
    room.textContent = visit ? labels.exit : labels.enter;
    room.disabled = !visit && (!roomTiles.length || walkMode.unavailable || firstPersonUnavailable);
  }

  room.addEventListener('click', () => {
    if (visit) {
      leaveBuilding();
      canvas.focus({ preventScroll: true });
    } else {
      const tile = roomTiles[0];
      if (tile) openRoomCard(tile.room, entranceById.get(tile.room.id), tile.button, false);
    }
    syncControls();
  });
  new MutationObserver(syncControls).observe(document.body, { attributeFilter: ['data-mode'] });

  const origin = location.protocol === 'file:' ? 'null' : location.origin;
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.origin !== origin || event.data?.type !== 'v1beworld-language') return;
    const { locale } = event.data;
    if (!Object.hasOwn(editions, locale) || edition === locale) return;
    showEdition(locale);
    syncControls();
  });

  const sheet = document.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = '../scene-preview.css';
  sheet.addEventListener('load', () => {
    document.body.classList.add('live-preview');
    setPlay(false);
    resize();
    camera = { ...goal };
    const previousFrame = shown;

    function announceReady() {
      if (shown <= previousFrame || !$('loading').hidden) {
        if ($('loading').dataset.messageKey !== 'renderError') requestAnimationFrame(announceReady);
        return;
      }
      window.parent.postMessage({ type: 'v1beworld-preview-ready' }, origin === 'null' ? '*' : origin);
    }

    syncControls();
    requestAnimationFrame(announceReady);
  });
  document.head.append(sheet);
})();
