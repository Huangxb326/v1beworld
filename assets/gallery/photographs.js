// One photographer per exported scene. It shares the interactive renderer's source
// and room coordinates, but owns its camera, rendering surfaces and GPU state.
function createGalleryPhotographer(getEngine, {phone = false} = {}) {
  const queue = new Map();
  const selected = new WeakMap();
  const cache = new Map();
  let meshIds;
  let worker;
  let mainRender;
  const mainContexts = new Set();
  let useWorker = typeof Worker === 'function' && typeof OffscreenCanvas === 'function';
  let running = false;
  let releaseTimer;

  // This function runs inside the photo worker alongside this scene's renderFrame.
  function photographInWorker({data: frame}) {
    try {
      const result = renderFrame(frame);
      if (!result.bitmap || result.realisticError || result.streetUnavailable) {
        result.bitmap?.close?.();
        throw new Error(result.realisticError || result.streetError || 'Missing frame');
      }
      self.postMessage({bitmap: result.bitmap}, [result.bitmap]);
    } catch (error) {
      self.postMessage({error: String(error.message || error)});
    }
  }

  function workerFrame(frame) {
    return new Promise((resolve, reject) => {
      if (!worker) {
        const source = ['self.PHONE_PROFILE=' + Boolean(phone) + ';self.PAGE_SEARCH="";\n',
          getEngine(), '\nself.onmessage=', photographInWorker.toString(), ';'];
        const url = URL.createObjectURL(new Blob(source, {type: 'text/javascript'}));
        try { worker = new Worker(url); }
        finally { URL.revokeObjectURL(url); }
      }
      const timeout = setTimeout(() => reject(new Error('Photo worker timed out')), 45000);
      worker.onmessage = ({data}) => {
        clearTimeout(timeout);
        if (data.error) reject(new Error(data.error));
        else resolve(data.bitmap);
      };
      worker.onerror = event => {
        clearTimeout(timeout);
        reject(new Error(event.message));
      };
      try { worker.postMessage(frame); }
      catch (error) { clearTimeout(timeout); reject(error); }
    });
  }

  // Browsers that only expose WebGL on the main thread can still photograph the
  // scene. The engine also uses this constructor for its 2D texture atlases.
  function mainSurface(width, height) {
    const surface = document.createElement('canvas');
    surface.width = width;
    surface.height = height;
    const getContext = surface.getContext.bind(surface);
    surface.getContext = (kind, ...options) => {
      const context = getContext(kind, ...options);
      if (kind === 'webgl2' && context) mainContexts.add(context);
      return context;
    };
    return surface;
  }

  async function render(frame) {
    if (useWorker) {
      try { return await workerFrame(frame); }
      catch {
        worker?.terminate();
        worker = null;
        useWorker = false;
      }
    }
    if (!mainRender) {
      mainRender = new Function('self', 'OffscreenCanvas', getEngine() + '\nreturn renderFrame;')(
        {PHONE_PROFILE: Boolean(phone), PAGE_SEARCH: ''}, mainSurface);
    }
    const result = mainRender(frame);
    if (result.streetUnavailable || result.realisticError || !result.bitmap) {
      result.bitmap?.close?.();
      throw new Error(result.realisticError || result.streetError || 'Missing frame');
    }
    return result.bitmap;
  }

  function release() {
    worker?.terminate();
    worker = null;
    for (const gl of mainContexts) gl.getExtension('WEBGL_lose_context')?.loseContext();
    mainContexts.clear();
    mainRender = null;
  }

  function apply(img, url) {
    if (url) img.src = url;
    else img.removeAttribute('src');
    img.dataset.photoState = url ? 'ready' : 'unavailable';
    img.style.visibility = url ? '' : 'hidden';
  }

  async function takeNext() {
    const job = queue.values().next().value;
    let url;
    try {
      const frame = job.frame();
      const bitmap = await render(frame);
      try {
        const still = document.createElement('canvas');
        still.width = bitmap.width;
        still.height = bitmap.height;
        still.getContext('2d').drawImage(bitmap, 0, 0);
        // Keep the exterior silhouette transparent over the paper background.
        url = still.toDataURL(frame.firstPerson ? 'image/jpeg' : 'image/png', .86);
      } finally { bitmap.close?.(); }
      cache.set(job.key, url);
      if (cache.size > 96) cache.delete(cache.keys().next().value);
    } catch {
      // The room link remains usable even when this browser cannot draw its still.
    }
    for (const [img, desired] of queue) {
      if (desired.key !== job.key) continue;
      apply(img, url);
      queue.delete(img);
    }
    running = false;
    schedule();
  }

  function schedule() {
    if (running) return;
    clearTimeout(releaseTimer);
    if (!queue.size) {
      releaseTimer = setTimeout(release, 8000);
      return;
    }
    running = true;
    if (typeof requestIdleCallback === 'function') requestIdleCallback(takeNext, {timeout: 180});
    else setTimeout(takeNext, 24);
  }

  function request(img, key, frame) {
    if (selected.get(img) === key) return;
    selected.set(img, key);
    if (cache.has(key)) {
      queue.delete(img);
      apply(img, cache.get(key));
      return;
    }
    img.removeAttribute('src');
    img.dataset.photoState = 'pending';
    img.style.visibility = 'hidden';
    queue.set(img, {key, frame});
    schedule();
  }

  function settings(style, season) {
    return {dpr: 1, time: 0, wobble: 0, finish: 'wash', season,
      locale: document.documentElement.lang || 'en', realistic: style === 'realistic',
      frontage: false, entrance: false, followBoat: false, pickBuildings: false};
  }

  return {
    room(img, room, style, season = 'summer') {
      const {id, at, yaw, pitch} = room;
      const key = JSON.stringify(['room', id, at, yaw, pitch, style, season]);
      request(img, key, () => {
        if (!meshIds) {
          const index = document.getElementById('interiorIndex');
          meshIds = new Map(JSON.parse(index?.textContent || '[]').map(entry => [entry.id, entry.meshId]));
        }
        const layout = JSON.parse(document.getElementById('interior-' + id).textContent);
        layout.meshId = meshIds.get(id);
        const radians = yaw * Math.PI / 180;
        const walker = {p: at, d: [-Math.cos(radians), -Math.sin(radians)],
          z: layout.floor + (layout.groundOffset || 0), walked: 0};
        return {...settings(style, season), width: 320, height: 180, camera: {yaw, pitch},
          walker, firstPerson: true, interior: layout, interiorId: id};
      });
    },
    view(img, id, camera, style, season = 'summer') {
      const pose = {...camera};
      const key = JSON.stringify(['view', id, pose, style, season]);
      request(img, key, () => ({...settings(style, season), width: 344, height: 168,
        camera: pose, firstPerson: false, walker: null}));
    }
  };
}
