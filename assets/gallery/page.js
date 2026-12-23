const $ = id => document.getElementById(id);
const read = id => JSON.parse($(id).textContent);
const CITY = read('cityData');
const META = read('sceneMeta');
const atlas = read('projectionData');
let labels = L();
const landscapeMode = Boolean($('nature'));
let panEnabled = false;
const sceneData = $('sceneData');
const canvas = $('fig');
const stage = $('stage');
let harbour = null;
let cinema = null;

const phoneProfile = () => innerWidth <= 760 || (matchMedia('(pointer:coarse)').matches && Math.min(window.screen.width, window.screen.height) <= 760);
let phone = phoneProfile();
const smallerMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(location.search);

const SEASONS = CITY.seasons || [];
const OCCASIONS = CITY.occasions || [];
const conditionStates = new Map([...SEASONS, ...OCCASIONS].map(state => [state.id, state]));
function conditionCopy(id) {
  const state = conditionStates.get(id);
  return {...state?.note, label: state?.label || id, ...labels.conditions?.[id]};
}

const chipSeasons = SEASONS.filter(state => !state.sub);
const subSeason = SEASONS.find(state => state.sub);
const months = CITY.months || [];
const initialSeason = params.get('season');
const month = Number(new Intl.DateTimeFormat('en', {timeZone: CITY.timezone, month: 'numeric'}).format(new Date()));
const defaultSeason = atlas.season || CITY.defaultSeason || months[month - 1] || chipSeasons[0]?.id;
let season = [...SEASONS, ...OCCASIONS].some(state => state.id === initialSeason) ? initialSeason : defaultSeason;
let ordinary = SEASONS.some(state => state.id === season) ? season : chipSeasons[0]?.id;
let playing = !smallerMotion && !CITY.overviewOnly;
let time = 0, movie = 0, view = 'iso';
const wobble = 0, finish = 'wash';

const size = Math.round(META.size);
const autoZoom = +(302 / (size * 1.62)).toFixed(3);
const openingCamera = {yaw: -35, pitch: 33, zoom: autoZoom, x: 0, y: 0, z: 4, ...CITY.cameras?.iso, ...atlas.opening};
function fittedOverview(width, height) {
  const opening = openingCamera;
  if (!width || !height || !atlas.projectedExtents?.every(n => Number.isFinite(n) && n > 0)) return {zoom: opening.zoom, pitch: opening.pitch};
  const [projectedWidth, openingHeight] = atlas.projectedExtents;
  let pitch = opening.pitch;
  let projectedHeight = openingHeight;
  if (atlas.portraitPitch) {
    // Allow an authored view to gently tilt the whole model in narrow frames.
    const t = Math.max(0, Math.min(1, (1.6 - width / height) / .6));
    pitch += (atlas.portraitPitch - pitch) * t * t * (3 - 2 * t);
    const radians = Math.PI / 180;
    const relief = (openingHeight - projectedWidth * Math.sin(opening.pitch * radians)) /
      Math.cos(opening.pitch * radians);
    projectedHeight = projectedWidth * Math.sin(pitch * radians) + relief * Math.cos(pitch * radians);
  }
  const pixelsPerUnit = Math.min(width / 302, height / 202);
  const fit = Math.min(.91 * width / projectedWidth, .89 * height / projectedHeight);
  return {zoom: fit / pixelsPerUnit, pitch};
}
const openingFrame = fittedOverview(stage.clientWidth, stage.clientHeight);
const iso = {...openingCamera, ...openingFrame};
const maxZoom = iso.zoom * (CITY.maxZoom || (landscapeMode ? 40 : 10));
const minZoom = Math.min(iso.zoom * .55, CITY.cameras?.rimReveal ? (CITY.cameras.bird?.zoom || iso.zoom) * .75 : Infinity);
const cameras = {iso: {...iso, ...openingFrame}, bird: {yaw: iso.yaw - 5, pitch: 72, zoom: iso.zoom * .95, x: 0, y: 0, z: iso.z, ...CITY.cameras?.bird}};
const viewBuildings = {};
const frameList = [['iso', labels.overview]];
const viewTiles = [];
const legendItems = (CITY.legend || []).slice(0, 4);
const legendTiles = [];
let focusedLegend = null;
let photographs;
let lastPhotoKey = '';
function syncPhotos() {
  if (!photographs || harbour?.immersive || cinema?.active) return;
  const style = realisticStyle ? 'realistic' : 'illustration';
  const key = JSON.stringify([style, season, edition]);
  if (lastPhotoKey === key) return;
  lastPhotoKey = key;
  for (const {room, image} of roomTiles) photographs.room(image, room, style, season);
  for (const {id, image} of viewTiles) {
    const shot = CITY.views?.find(view => view.id === id);
    photographs.view(image, id, cameras[id], style, shot?.season || season);
  }
}
for (const shot of CITY.views || []) {
  cameras[shot.id] = {...iso, ...shot.camera};
  if (shot.building) viewBuildings[shot.id] = shot.building;
  frameList.push([shot.id, labels.titles?.[shot.id] || shot.label || shot.id]);
}
const viewNames = Object.fromEntries([...frameList, ['bird', labels.bird], ['cine', labels.orbit], ['free', labels.free]]);

for (const state of chipSeasons) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet';
  button.dataset.s = state.id;
  button.textContent = conditionCopy(state.id).label;
  $('chips').append(button);
}
$('event').replaceChildren(new Option(labels.ordinary, ''), ...OCCASIONS.map(event => new Option(conditionCopy(event.id).label, event.id)));
$('eventWrap').hidden = !OCCASIONS.length;
if (subSeason) $('snow').textContent = conditionCopy(subSeason.id).label;

const adjust = $('adjust');
const adjustment = $('adjustment');
function showAdjustment(open) {
  adjustment.hidden = !open;
  adjust.setAttribute('aria-expanded', String(open));
}
adjust.addEventListener('click', () => showAdjustment(adjustment.hidden));
adjustment.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  event.stopPropagation();
  showAdjustment(false);
  adjust.focus();
});

function addGlyph(button, symbol, caption) {
  const glyph = document.createElement('i');
  glyph.className = `glyph ${symbol}`;
  glyph.setAttribute('aria-hidden', 'true');
  button.replaceChildren(glyph, document.createTextNode(caption));
}

let lastMeasure = 0;
function updateMeasure(pixelsPerTwentyMetres) {
  if (!(pixelsPerTwentyMetres > 0)) return;
  lastMeasure = pixelsPerTwentyMetres;
  const target = Math.min(90, stage.clientWidth * .22) * 20 / pixelsPerTwentyMetres;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const units = target / magnitude;
  const metres = (units >= 5 ? 5 : units >= 2 ? 2 : 1) * magnitude;
  $('scaleLabel').textContent = metres >= 1000 ? `${metres / 1000} ${labels.kilometreUnit}` : `${Number(metres.toPrecision(4))} ${labels.metreUnit}`;
  $('scaleLine').style.width = `${metres * pixelsPerTwentyMetres / 20}px`;
}

let camera={...cameras.iso},goal={...cameras.iso},highlightedBuilding=null,revision=0,walkReturn=null;
let firstPerson=false,followPitch=38,firstPersonUnavailable=false;
const INDOOR_MOUSE_LOOK_SCALE=1.2;
let mouseLookLocked=false,mouseLookDenied=false,mouseLookDragged=false,mouseLookReleasedAt=-Infinity;
let mouseLookRequestVisit=null;
const firstPersonButton=$('firstPersonToggle');
const interiorEntries=$('interiorIndex')?JSON.parse($('interiorIndex').textContent):[];
const hasInteriors=interiorEntries.length>0;
const roomDesigns = $('roomDesignData') ? read('roomDesignData') : {};
// Both the photo worker and the live walker receive a private copy of the same design.
function visitLayout(id, meshId) {
  const layout = read('interior-' + id);
  layout.meshId = meshId;
  return applyRoomDesign(layout,roomDesigns[id]);
}
const interiorOverlay=$('buildingOverview')?buildingOverview(interiorEntries,stage,canvas):null;
const indoorButton=hasInteriors?document.createElement('button'):null;
let visit=null,nearbyEntrance=null,transitionPending=false;
if(indoorButton){
  indoorButton.type='button';indoorButton.className='quiet indoor-action';indoorButton.hidden=true;
  indoorButton.onclick=()=>{
    if(visit)leaveBuilding();
    else{
      const entry=nearbyEntrance||overviewEntrance();
      if(entry)enterBuilding(entry);
    }
  };
  $('movement').prepend(indoorButton);
}
const walkMode=sceneData && !CITY.overviewOnly && typeof createCityWalk === 'function' && createCityWalk(sceneData,$('walkToggle'),$('walkControls'),toggleWalk,escapeWalk,
  hasInteriors?interactWithEntrance:null);
const canSelectBuilding=()=>Boolean(!cinema?.active&&hasInteriors&&interiorOverlay&&walkMode&&!walkMode.unavailable&&!walkMode.player&&!firstPersonUnavailable);
const entranceById=new Map(interiorEntries.map(entry=>[entry.id,entry]));
const roomWords=$('roomLabels')?read('roomLabels'):{};
const roomGuide=walkMode&&hasInteriors&&typeof createRoomGuide==='function'
  ? createRoomGuide(stage,$('movement'),walkMode) : null;
const requestedRoom=entranceById.get(params.get('room')||new URLSearchParams(location.hash.slice(1)).get('room'));
const overviewEntrance=()=>canSelectBuilding()?entranceById.get(highlightedBuilding):null;
const canShowBuildingOutline=()=>Boolean(interiorOverlay&&!walkMode?.player&&!harbour?.travelling&&(canSelectBuilding()||highlightedBuilding));
const interiorDiscovery = $('interiorDiscovery');
const revealBuildings = $('revealBuildings');
const revealState = $('revealState');
const discoveryMotion = matchMedia('(prefers-reduced-motion: reduce)');
let discoveryTimer = null;
let discoveryAnimation = null;

function stopDiscovery() {
  if (discoveryTimer === null) return;
  clearTimeout(discoveryTimer);
  discoveryTimer = null;
  discoveryAnimation?.cancel();
  discoveryAnimation = null;
  interiorOverlay.setDiscoveryVisible(false);
  interiorOverlay.discoveryCanvas.style.removeProperty('opacity');
  revealBuildings.setAttribute('aria-pressed', 'false');
  revealState.textContent = '';
}

function syncDiscovery() {
  interiorDiscovery.hidden = !interiorOverlay || !canSelectBuilding() || walkMode.unavailable || Boolean(visit);
  revealBuildings.disabled = interiorDiscovery.hidden || interiorOverlay.key == null;
  if (interiorDiscovery.hidden) stopDiscovery();
  else if (discoveryTimer !== null && revealState.textContent !== labels.discovery_active) {
    revealState.textContent = labels.discovery_active;
  }
}

function bringDiscoveryIntoView() {
  if (!matchMedia('(max-width: 760px)').matches) return;
  const bounds = stage.getBoundingClientRect();
  const height = document.documentElement.clientHeight;
  const visible = Math.min(bounds.bottom, height) - Math.max(bounds.top, 0);
  if (visible < Math.min(height, bounds.height) * .6) {
    stage.scrollIntoView({block: 'center', behavior: 'instant'});
  }
}

revealBuildings.addEventListener('click', () => {
  if (discoveryTimer !== null) {
    stopDiscovery();
    return;
  }
  if (interiorDiscovery.hidden || revealBuildings.disabled || !canSelectBuilding()) return;
  bringDiscoveryIntoView();
  interiorOverlay.setDiscoveryVisible(true);
  const mask = interiorOverlay.discoveryCanvas;
  const duration = 1200;
  const iterations = 3;
  const steady = discoveryMotion.matches || typeof mask.animate !== 'function';
  if (steady) {
    mask.style.opacity = '1';
  } else {
    discoveryAnimation = mask.animate([
      {opacity: 0, offset: 0, easing: 'ease-in-out'},
      {opacity: 1, offset: .38},
      {opacity: 1, offset: .55, easing: 'ease-in-out'},
      {opacity: 0, offset: .94},
      {opacity: 0, offset: 1}
    ], {duration, iterations, fill: 'both'});
  }
  revealBuildings.setAttribute('aria-pressed', 'true');
  revealState.textContent = labels.discovery_active;
  discoveryTimer = setTimeout(stopDiscovery, steady ? 3000 : duration * iterations);
});

discoveryMotion.addEventListener('change', stopDiscovery);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopDiscovery(); });

const realisticKit=$('realisticOverview');
const styleGroup = $('renderStyle');
const styleSection = styleGroup.closest('.medium') || styleGroup;
const styleChoices = Array.from(styleGroup.querySelectorAll('button[data-style]'));
let realisticAvailable = Boolean(realisticKit);
let realisticStyle = realisticAvailable && CITY.renderStyle !== 'illustration';

const roomGallery = $('roomGallery');
const roomCards = $('roomCards');
let hoveredRoom = null;
let focusedRoom = null;
let roomReturnFocus = null;

function updateRoomOutline() {
  // A keyboard user can focus a card while the mouse is still over the scene.
  if (hoveredRoom || focusedRoom) interiorOverlay?.clear();
  markFocus();
}

function openRoomCard(room, entry, button, keyboard) {
  if (roomGallery.hidden || !canSelectBuilding() || walkMode.unavailable) return;
  enterBuilding(entry);
  if (visit?.layout.id !== entry.id) return;
  // Use the same interior navigation, camera and eye height as the photo.
  if (room.at?.length === 2 && [...room.at, room.yaw, room.pitch].every(Number.isFinite)) {
    const radians = room.yaw * Math.PI / 180;
    walkMode.relocate(room.at, [-Math.cos(radians), -Math.sin(radians)], visit.layout);
    camera.yaw = goal.yaw = room.yaw;
    camera.pitch = goal.pitch = room.pitch;
    redraw();
  }
  roomReturnFocus = keyboard ? button : null;
  if (phone) stage.scrollIntoView({block: 'nearest', behavior: 'instant'});
}

const roomTiles = [];
const roomPictures = read($('roomTourData') && params.get('rooms') !== 'original' ? 'roomTourData' : 'roomGalleryData');
for (const room of roomPictures) {
  const entry = entranceById.get(room.id);
  if (!entry) continue;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'room-card';
  button.dataset.roomId = entry.id;
  const image = new Image();
  image.alt = '';
  image.draggable = false;
  const caption = document.createElement('span');
  caption.className = 'room-caption';
  button.append(image, caption);
  button.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    hoveredRoom = entry;
    updateRoomOutline();
  });
  button.addEventListener('pointerleave', () => {
    if (hoveredRoom !== entry) return;
    hoveredRoom = null;
    updateRoomOutline();
  });
  button.addEventListener('focus', () => {
    hoveredRoom = null;
    focusedRoom = entry;
    updateRoomOutline();
  });
  button.addEventListener('blur', () => {
    focusedRoom = null;
    updateRoomOutline();
  });
  button.addEventListener('click', event => openRoomCard(room, entry, button, event.detail === 0));
  roomTiles.push({room, button, image, caption});
  roomCards.append(button);
}

const roomCategories = new Map();
let roomGalleryLabels;
function syncRoomGallery() {
  roomGallery.hidden = !roomTiles.length || !canSelectBuilding() || walkMode.unavailable || Boolean(visit);
  if (roomGallery.hidden) {
    hoveredRoom = focusedRoom = null;
    if (firstPersonUnavailable) roomReturnFocus = null;
    return;
  }
  if (roomGalleryLabels !== labels) {
    for (const {room, button, caption} of roomTiles) {
      const type = roomName(room);
      const name = labels.galleryNames?.[room.id] || type;
      caption.textContent = name;
      const description = name.toLowerCase().includes(type.toLowerCase()) ? name : name + ' · ' + type;
      button.setAttribute('aria-label', labels.enter + ' · ' + description);
    }
    roomGalleryLabels = labels;
  }
  if (roomReturnFocus) {
    roomReturnFocus.focus({preventScroll: true});
    roomReturnFocus = null;
  }
}

function markRenderStyle() {
  syncRoomGallery();
  syncPhotos();
  document.body.classList.toggle('realistic-stage', realisticStyle && !firstPerson);
  if (walkMode) $('walkToggle').disabled = walkMode.unavailable;
  styleSection.hidden = landscapeMode || Boolean(CITY.overviewOnly) || (firstPerson && !visit);
  for (const button of styleChoices) {
    const realistic = button.dataset.style === 'realistic';
    button.setAttribute('aria-pressed', String(realistic === realisticStyle));
    button.disabled = realistic && !realisticAvailable;
    if (button.disabled) button.title = labels.styleError;
    else button.removeAttribute('title');
  }
}

for (const button of styleChoices) {
  button.addEventListener('click', () => {
    const requested = button.dataset.style === 'realistic';
    if (styleSection.hidden || button.disabled || requested === realisticStyle) return;
    stopDiscovery();
    realisticStyle = requested;
    interiorOverlay?.reset();
    updateEntrance();
    updateWalkHint();
    sceneStatus('loading');
    $('loading').hidden = false;
    generation++;
    redraw();
  });
}
markRenderStyle();

if(walkMode)firstPersonButton.onclick=()=>setFirstPerson(!firstPerson);
function redraw(){revision++}
function markFocus() {
  for (const [index, tile] of legendTiles.entries()) {
    tile.setAttribute('aria-pressed', String(!walkMode?.player && focusedLegend === index));
  }
  interiorOverlay?.highlight(walkMode?.player ? null : (hoveredRoom?.meshId ?? focusedRoom?.meshId ?? highlightedBuilding));
}
function roomName(entry) {
  let types = roomCategories.get(entry.id);
  if (!types) {
    const layout = entry.use || entry.purpose ? entry : read('interior-' + entry.id);
    types = [layout.use, layout.purpose];
    roomCategories.set(entry.id, types);
  }
  const use = roomDesigns[entry.id]?.use;
  return labels.roomTypes[types[0]] || roomWords[edition]?.[use] ||
    labels.roomTypes[types[1]] || labels.roomTypes.generic;
}

function insideCaption(layout) {
  const scope = layout.tall ? ` · ${layout.partial ? labels.partial : labels.full}` : '';
  return `${labels.inside} · ${roomName(layout)} · ${labels.inferred}${scope}`;
}

function sceneStatus(key) {
  const loading = $('loading');
  loading.dataset.messageKey = key;
  loading.textContent = labels[key];
  if (key === 'renderError') loading.hidden = false;
}

function updateWalkHint() {
  syncDiscovery();
  const walking = Boolean(walkMode?.player);
  const entry = overviewEntrance();
  if (walking && document.body.dataset.mode === 'atlas') showAdjustment(false);
  document.body.dataset.mode = visit ? 'inside' : walking ? 'walking' : 'atlas';
  roomGuide?.sync(visit?.layout,roomWords[edition]);
  const walk = $('walkToggle');
  const caption = walkMode?.unavailable ? labels.walkUnavailable : walking ? labels.overviewBack : labels.walk;
  if (walkMode && walk.dataset.caption !== caption) {
    addGlyph(walk, 'footstep', caption);
    walk.dataset.caption = caption;
  }
  if (walking) interiorOverlay?.reset();
  markRenderStyle();
  const walkHint = visit && mouseLookLocked ? labels.indoorMouseLocked : phone ? labels.walkMobile :
    visit && !mouseLookDenied && canvas.requestPointerLock ? labels.indoorMouseReady : labels.walkHint;
  const mapHint=visit&&roomGuide ? ' · '+roomWords[edition][phone?'tapHint':'mapHint'] : '';
  $('hint').textContent = walking ? walkHint+mapHint :
    entry ? `${labels.enter} · ${roomName(entry)}` : phone ? labels.mobileHint : labels.overviewHint;
  canvas.setAttribute('aria-label', visit ? `${labels.inside} · ${roomName(visit.layout)}` :
    walking ? `${labels.feet} · ${labels.name}` : labels.scene);
  if (landscapeMode) {
    $('pan').hidden = false;
    $('pan').setAttribute('aria-pressed', String(panEnabled));
    $('hint').textContent = panEnabled ? labels.panHint : phone ? labels.landscapeMobileHint : labels.landscapeHint;
  }
  canvas.setAttribute('aria-describedby', 'hint');
}
function releaseMouseLook(){
  if(document.pointerLockElement===canvas)document.exitPointerLock();
}
function escapeWalk(){
  if(harbour?.controlsHidden||harbour?.skyOpen)return;
  if(!firstPerson){leaveWalk();return}
  if(document.pointerLockElement===canvas){releaseMouseLook();return}
  // The browser can release the mouse before the same Escape reaches the page.
  if(mouseLookLocked)return;
  if(performance.now()-mouseLookReleasedAt<120){
    mouseLookReleasedAt=-Infinity;
    return;
  }
  if(visit){leaveBuilding();return}
  setFirstPerson(false);
}
function updateEntrance(){
  if(!indoorButton)return;
  const player=walkMode?.player;
  let next=null,distance=1.5;
  if(player&&!visit&&!firstPersonUnavailable){
    for(const candidate of interiorEntries){
      const [x,y]=candidate.door.outside;
      const [nx,ny]=candidate.door.normal,[dx,dy]=candidate.door.at;
      if((player.p[0]-dx)*nx+(player.p[1]-dy)*ny<.14)continue;
      const d=Math.hypot(player.p[0]-x,player.p[1]-y);
      if(d<distance){next=candidate;distance=d}
    }
  }
  const entry=next||overviewEntrance();
  const caption=visit?labels.exit:entry?labels.enter:'';
  const label=visit?`${labels.exit} · ${roomName(visit.layout)}`:entry?`${labels.enter} · ${roomName(entry)}`:'';
  if(next===nearbyEntrance&&(indoorButton.getAttribute('aria-label')||'')===label)return;
  nearbyEntrance=next;
  indoorButton.hidden=!caption;
  indoorButton.textContent=caption;
  if(label)indoorButton.setAttribute('aria-label',label);
  else indoorButton.removeAttribute('aria-label');
  updateWalkHint();
}
function interactWithEntrance(){
  if(visit){
    const [x,y]=visit.layout.door.inside,[px,py]=walkMode.player.p;
    if(Math.hypot(x-px,y-py)<1.5)leaveBuilding();
  }else if(nearbyEntrance)enterBuilding(nearbyEntrance);
}
function enterBuilding(entry){
  if(visit||firstPersonUnavailable)return;
  const fromStreet=Boolean(walkMode.player),restore={fromStreet,firstPerson,
    yaw:goal.yaw,pitch:goal.pitch,d:walkMode.player?.d};
  if(!fromStreet)toggleWalk();
  if(!walkMode.player)return;
  const layout=visitLayout(entry.id,entry.meshId);
  visit={layout,restore};
  releaseMouseLook();
  mouseLookDenied=false;
  const heading=layout.door.heading||layout.door.normal.map(n=>-n);
  walkMode.relocate(layout.door.inside,heading,layout);
  setFirstPerson(true);
  goal.yaw=camera.yaw=Math.atan2(-heading[1],-heading[0])*180/Math.PI;
  goal.pitch=camera.pitch=-7;
  firstPersonButton.hidden=true;
  $('walkToggle').hidden=true;
  $('viewName').textContent=insideCaption(layout);
  transitionPending=true;
  updateEntrance();generation++;redraw();
}
function leaveBuilding(){
  if(!visit)return;
  const {layout,restore}=visit;
  visit=null;
  releaseMouseLook();
  transitionPending=true;
  $('walkToggle').hidden=false;
  if(!restore.fromStreet){
    nearbyEntrance=null;
    leaveWalk();
    updateEntrance();
    return;
  }
  walkMode.relocate(layout.door.outside,restore.d);
  setFirstPerson(restore.firstPerson);
  firstPersonButton.hidden=false;
  goal.yaw=camera.yaw=restore.yaw;
  goal.pitch=camera.pitch=restore.pitch;
  $('viewName').textContent=firstPerson?labels.street:labels.feet;
  updateEntrance();generation++;redraw();
}
function setFirstPerson(enabled){
  if(!walkMode?.player||enabled===firstPerson||(enabled&&firstPersonUnavailable))return;
  firstPerson=enabled;
  if(enabled){
    followPitch=goal.pitch;
    mouseLookDenied=false;
    mouseLookReleasedAt=-Infinity;
  }else releaseMouseLook();
  camera.pitch=goal.pitch=enabled?-4:followPitch;
  stage.classList.toggle('first-person',enabled);
  firstPersonButton.setAttribute('aria-pressed',String(enabled));
  $('viewName').textContent=enabled?labels.street:labels.feet;
  sceneStatus('loading');
  $('loading').hidden=!enabled;
  updateWalkHint();generation++;redraw();
  canvas.focus({preventScroll:true});
}
function leaveWalk(){
  if(visit)leaveBuilding();
  if(!walkMode?.player)return;
  setFirstPerson(false);
  walkMode.exit();
  firstPersonButton.hidden=true;
  goal=walkReturn.view === 'iso' ? {...cameras.iso} : walkReturn.camera;
  $('viewName').textContent=viewNames[walkReturn.view];
  walkReturn=null;
  nearbyEntrance=null;
  updateEntrance();
  updateWalkHint();markFocus();markViews();generation++;redraw();
}
function toggleWalk(){
  if(walkMode.player){leaveWalk();return}
  if(!walkMode.enter(camera)){updateWalkHint();return}
  firstPersonButton.hidden=false;
  walkReturn={camera:{...goal},view};
  const [dx,dy]=walkMode.player.d,yaw=Math.atan2(-dy,-dx)*180/Math.PI;
  goal={...camera,yaw,pitch:38,zoom:iso.zoom*8,z:walkMode.player.z+2.6};
  $('viewName').textContent=labels.feet;
  updateEntrance();
  updateWalkHint();markFocus();markViews();generation++;redraw();
  canvas.focus({preventScroll:true});
}
function setView(name,building=viewBuildings[name]){
  if(cinema?.active && name!=='free')cinema.leave();
  stopDiscovery();
  leaveWalk();
  focusedLegend = null;
  const previousBuilding=highlightedBuilding;
  highlightedBuilding=building??null;
  view=name;markFocus();markViews();
  if(highlightedBuilding!==previousBuilding){
    updateEntrance();
    updateWalkHint();
  }
  if(cameras[name])goal={...cameras[name]};
  const preset=CITY.views?.find(v=>v.id===name);
  if(preset?.season&&season!==preset.season)selectSeason(preset.season);
  if(name==='cine'){movie=0;setPlay(true)}
  $('viewName').textContent=viewNames[name] || labels.free;
  redraw();
}
function freeView(){stopDiscovery();cinema?.takeOver();if(!walkMode?.player && view!=='free')setView('free',highlightedBuilding)}
function panFrom(c,from,to,zoom){
  const rect=canvas.getBoundingClientRect(),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
  const k=Math.sqrt(1.5)*Math.min(rect.width/302,rect.height/202);
  const r=((from.x-cx)/c.zoom-(to.x-cx)/zoom)/k;
  const u=((to.y-cy)/zoom-(from.y-cy)/c.zoom)/k;
  const a=c.yaw*Math.PI/180,b=Math.max(6,Math.min(78,c.pitch))*Math.PI/180;
  return {...c,zoom,x:c.x-r*Math.sin(a)-u*Math.sin(b)*Math.cos(a),
    y:c.y+r*Math.cos(a)-u*Math.sin(b)*Math.sin(a),z:c.z+u*Math.cos(b)};
}
function zoomFloor(){return walkMode?.player ? iso.zoom*4 : minZoom}
function zoomCeiling(){return cinema?.active?Math.max(maxZoom,cinema.maxZoom):maxZoom}
function zoomBy(factor){if(firstPerson)return;freeView();goal.zoom=Math.max(zoomFloor(),Math.min(zoomCeiling(),goal.zoom*factor));redraw()}
function setPlay(on) {
  playing = on;
  const button = $('play');
  button.dataset.playing = String(on);
  button.title = on ? labels.pause : labels.play;
  button.setAttribute('aria-label', button.title);
  cinema?.sync();
  redraw();
}
$('play').onclick = () => setPlay(!playing);
$('zIn').onclick = () => zoomBy(1.25);
$('zOut').onclick = () => zoomBy(.8);

function buildViews() {
  for (const [id, title] of frameList) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'frame-card';
    button.dataset.camera = id;
    const image = new Image();
    image.alt = '';
    image.draggable = false;
    viewTiles.push({id, image});
    const label = document.createElement('span');
    label.textContent = title;
    button.append(image, label);
    $('views').append(button);
  }
  document.querySelectorAll('[data-camera]').forEach(button => {
    button.onclick = () => setView(button.dataset.camera);
  });
}

function markViews() {
  document.querySelectorAll('[data-camera]').forEach(button => {
    button.setAttribute('aria-pressed', String(!walkMode?.player && button.dataset.camera === view));
  });
  const frames = $('views');
  const active = frames.querySelector('[aria-pressed=true]');
  if (!active) return;
  const left = active.offsetLeft - 3;
  const right = active.offsetLeft + active.offsetWidth + 3;
  if (left < frames.scrollLeft) frames.scrollLeft = left;
  else if (right > frames.scrollLeft + frames.clientWidth) frames.scrollLeft = right - frames.clientWidth;
}
buildViews();
for (const [index, item] of legendItems.entries()) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'map-place';
  button.dataset.f = 'f' + index;
  button.append(document.createElement('strong'), document.createElement('small'));
  button.onclick = () => {
    if (focusedLegend === index) { setView('iso'); return; }
    setView('free', item.building);
    focusedLegend = index;
    goal = {...iso, ...item.camera};
    $('viewName').textContent = button.firstElementChild.textContent;
    markFocus();
    redraw();
  };
  legendTiles.push(button);
  $('mapKeyItems').append(button);
}
$('mapLegend').hidden = !legendTiles.length;

function selectSeason(id) {
  if (!chipSeasons.length) return;
  if (!conditionStates.has(id)) id = chipSeasons[0].id;
  if (SEASONS.some(state => state.id === id)) ordinary = id;
  if (id !== season) { if(!cinema?.active)time = 0; generation++; }
  season = id;
  const base = subSeason && id === subSeason.id ? subSeason.sub : id;
  document.querySelectorAll('[data-s]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.s === base));
  });
  $('event').value = OCCASIONS.some(event => event.id === id) ? id : '';
  if (subSeason) {
    $('snow').hidden = base !== subSeason.sub;
    $('snow').setAttribute('aria-pressed', String(id === subSeason.id));
  }
  const note = conditionCopy(id);
  const details = $('conditionNote');
  details.textContent = note.text || '';
  if (note.source && note.url) {
    const source = document.createElement('a');
    source.href = note.url;
    source.target = '_blank';
    source.rel = 'noopener';
    source.textContent = note.source;
    details.append(' ', source);
  }
  syncPhotos();
  cinema?.sync();
  redraw();
}
$('chips').onclick = event => {
  const button = event.target.closest('[data-s]');
  if (button) selectSeason(button.dataset.s);
};
$('event').onchange = () => selectSeason($('event').value || ordinary);
if (subSeason) $('snow').onclick = () => selectSeason(season === subSeason.id ? subSeason.sub : subSeason.id);

const touches=new Map();let baseline=null,rightPan=null;
const canPanOverview=()=>!firstPerson&&!walkMode?.player&&document.pointerLockElement!==canvas;
function endRightPan(pointerId){
  if(rightPan?.id!==pointerId)return;
  rightPan=null;
  canvas.classList.remove('panning');
  if(canvas.hasPointerCapture(pointerId))canvas.releasePointerCapture(pointerId);
}
canvas.addEventListener('contextmenu',e=>{if(e.button===2&&canPanOverview())e.preventDefault()});
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==2||e.pointerType!=='mouse'||rightPan||touches.size||!canPanOverview())return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  canvas.focus({preventScroll:true});
  rightPan={id:e.pointerId,point:{x:e.clientX,y:e.clientY},moving:false};
  interiorOverlay?.clear();
});
canvas.addEventListener('pointermove',e=>{
  if(rightPan?.id!==e.pointerId)return;
  if(!canPanOverview()||!(e.buttons&2)){endRightPan(e.pointerId);return}
  const point={x:e.clientX,y:e.clientY};
  if(!rightPan.moving&&Math.hypot(point.x-rightPan.point.x,point.y-rightPan.point.y)<=2)return;
  const reference=rightPan.moving?goal:camera;
  freeView();
  goal=panFrom(reference,rightPan.point,point,reference.zoom);
  camera={...goal};
  rightPan.point=point;rightPan.moving=true;mouseLookDragged=true;
  canvas.classList.add('panning');
  redraw();
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>endRightPan(e.pointerId));
addEventListener('blur',()=>{if(rightPan)endRightPan(rightPan.id)});
function resetTouch(){const p=[...touches.values()];baseline=p.length?{x:p[0].x,y:p[0].y,yaw:goal.yaw,pitch:goal.pitch,zoom:goal.zoom,dist:p[1]?Math.max(1,Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y)):0}:null}
canvas.onpointerdown=e=>{
  if(e.button!==0||rightPan||document.pointerLockElement===canvas)return;
  mouseLookDragged=false;
  interiorOverlay?.clear();
  canvas.setPointerCapture(e.pointerId);touches.set(e.pointerId,{x:e.clientX,y:e.clientY});resetTouch();
};
canvas.onpointermove=e=>{
  if(document.pointerLockElement===canvas)return;
  if(!touches.has(e.pointerId))return;touches.set(e.pointerId,{x:e.clientX,y:e.clientY});const p=[...touches.values()],b=baseline;
  if(p.length===2&&!firstPerson){freeView();goal.zoom=Math.max(zoomFloor(),Math.min(zoomCeiling(),b.zoom*Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y)/b.dist))}
  else if(p.length===1 && Math.hypot(p[0].x-b.x,p[0].y-b.y)>2){
    mouseLookDragged=true;
    freeView();
    const lookScale=visit&&e.pointerType==='mouse' ? INDOOR_MOUSE_LOOK_SCALE : 1;
    // A single comfortable swipe turns around a corner on a narrow viewport.
    // Mouse drag, mouse lock, vertical aim and outdoor controls keep their gains.
    const turn=visit&&e.pointerType==='touch' ? Math.min(.48,Math.max(.18,135/Math.max(1,W))) :
      visit ? .135*lookScale : firstPerson ? .24 : .36;
    goal.yaw=b.yaw-(p[0].x-b.x)*turn;
    const dy=p[0].y-b.y;
    goal.pitch=firstPerson ? Math.max(-65,Math.min(65,b.pitch-dy*(visit ? .105 : .2)*lookScale)) : Math.max(12,Math.min(74,b.pitch+dy*.22));
  }
  redraw();
};
canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>{touches.delete(e.pointerId);resetTouch()};
canvas.addEventListener('wheel',e=>{e.preventDefault();zoomBy(Math.exp(-Math.max(-120,Math.min(120,e.deltaY*(e.deltaMode===1?16:1)))*.0018))},{passive:false});
for(const evt of ['gesturestart','gesturechange'])canvas.addEventListener(evt,e=>e.preventDefault(),{passive:false});
canvas.ondblclick=()=>{if(cinema?.active)cinema.select(0);else if(!firstPerson)setView('iso')};
if(hasInteriors&&interiorOverlay){
  function updateBuildingHover(e){
    if(!canSelectBuilding()||rightPan||touches.size||e.pointerType==='touch')return;
    if(document.elementFromPoint(e.clientX,e.clientY)!==canvas){
      interiorOverlay.clear();
      return;
    }
    const bounds=canvas.getBoundingClientRect();
    interiorOverlay.point(e.clientX-bounds.left,e.clientY-bounds.top);
  }
  for(const type of ['pointerenter','pointermove','pointerup'])canvas.addEventListener(type,updateBuildingHover);
  canvas.addEventListener('pointerleave',interiorOverlay.clear);
}
if(walkMode){
  function mouseLookFailed(){
    if(!firstPerson||document.pointerLockElement===canvas)return;
    mouseLookDenied=true;
    updateWalkHint();
  }
  canvas.addEventListener('click',async e=>{
    if(mouseLookDragged||!e.detail)return;
    if(!firstPerson){
      if(!canSelectBuilding())return;
      const bounds=canvas.getBoundingClientRect();
      const entry=interiorOverlay.entryAt(e.clientX-bounds.left,e.clientY-bounds.top);
      if(entry)enterBuilding(entry);
      return;
    }
    if(transitionPending||!canvas.requestPointerLock||document.pointerLockElement||
        (e.pointerType&&e.pointerType!=='mouse'))return;
    mouseLookRequestVisit=visit;
    canvas.focus({preventScroll:true});
    try{await canvas.requestPointerLock()}catch{mouseLookFailed()}
  });
  document.addEventListener('pointerlockerror',mouseLookFailed);
  document.addEventListener('pointerlockchange',()=>{
    const locked=document.pointerLockElement===canvas;
    if(locked&&(!firstPerson||mouseLookRequestVisit!==visit)){releaseMouseLook();return}
    if(locked){
      mouseLookDenied=false;
      touches.clear();
      resetTouch();
    }else if(mouseLookLocked)mouseLookReleasedAt=performance.now();
    mouseLookLocked=locked;
    if(firstPerson)updateWalkHint();
  });
  canvas.addEventListener('mousemove',e=>{
    if(!firstPerson||document.pointerLockElement!==canvas||(!e.movementX&&!e.movementY))return;
    goal.yaw-=e.movementX*(visit ? .092*INDOOR_MOUSE_LOOK_SCALE : .16);
    goal.pitch=Math.max(-65,Math.min(65,goal.pitch-e.movementY*(visit ? .082*INDOOR_MOUSE_LOOK_SCALE : .16)));
    redraw();
  });
}
if (landscapeMode) {
  $('pan').onclick = () => { panEnabled = !panEnabled; updateWalkHint(); };
  function pointerPair() {
    const [first, second] = touches.values();
    if (!first) return null;
    return second ? {x: (first.x + second.x) / 2, y: (first.y + second.y) / 2,
      dist: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y))} : {...first, dist: 0};
  }

  function rebase(viewCamera) {
    const point = pointerPair();
    baseline = point ? {point, camera: {...viewCamera}} : null;
  }

  canvas.onpointerdown = event => {
    if (event.button !== 0 || rightPan || touches.size >= 2) return;
    canvas.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, {x: event.clientX, y: event.clientY});
    rebase(touches.size === 1 ? camera : goal);
  };
  canvas.onpointermove = event => {
    if (!touches.has(event.pointerId) || !baseline) return;
    touches.set(event.pointerId, {x: event.clientX, y: event.clientY});
    const point = pointerPair(), start = baseline.point, from = baseline.camera;
    const dx = point.x - start.x, dy = point.y - start.y;
    if (!point.dist && Math.hypot(dx, dy) < 2) return;
    freeView();
    if (point.dist || panEnabled || event.shiftKey) {
      const zoom = point.dist ? Math.max(minZoom, Math.min(zoomCeiling(), from.zoom * point.dist / start.dist)) : from.zoom;
      goal = panFrom(from, start, point, zoom);
    } else {
      goal = {...from, yaw: from.yaw - dx * .36, pitch: Math.max(12, Math.min(74, from.pitch + dy * .22))};
    }
    redraw();
  };
  canvas.onlostpointercapture = canvas.onpointerup = canvas.onpointercancel = event => {
    if (touches.delete(event.pointerId)) rebase(goal);
  };
}
canvas.onkeydown=e=>{const key=e.key;if(!['+','=','-','Home',' ','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(key))return;e.preventDefault();
  if(key==='Home'){if(cinema?.active)cinema.select(0);else setView('iso')}else if(key===' ')setPlay(!playing);else if(['+','=','-'].includes(key))zoomBy(key==='-'?.8:1.25);
  else if (landscapeMode && (panEnabled || e.shiftKey)) {
    freeView();
    const point = {x: key === 'ArrowLeft' ? 48 : key === 'ArrowRight' ? -48 : 0,
      y: key === 'ArrowUp' ? 48 : key === 'ArrowDown' ? -48 : 0};
    goal = panFrom(goal, {x: 0, y: 0}, point, goal.zoom);
    redraw();
  }
  else{freeView();goal.yaw+=key==='ArrowRight'?-10:key==='ArrowLeft'?10:0;goal.pitch=Math.max(12,Math.min(74,goal.pitch+(key==='ArrowDown'?5:key==='ArrowUp'?-5:0)));redraw()}
};
/* At most two frames are in flight. A stale season or resized bitmap is discarded immediately. */
const engine=(landscapeMode?['projection','models','data','nature','painter']:
  ['projection','models','streetFigures','data','landmarks','city','foliage','painter','firstPerson','roomFittings','interiorRendering','reflections','realisticOverview','cityTerrain'].filter(id=>id==='data'||$(id))).map(id=>
  id==='data'&&sceneData ? 'const SCENE='+sceneData.textContent+';\nconst CITY='+$('cityData').textContent+';' : $(id).textContent).join('\n');
function profileConfig(){return 'self.PHONE_PROFILE='+phone+';self.PAGE_SEARCH="";\n'}
let extraWorker=null,workers=[],generation=0,seq=0,shown=0,lastKey='',lastRequest=-Infinity,lastTime=0,mainRenderer=null,attemptedFallback=false;
const screen=canvas.getContext('2d',{alpha:true});
// The current controls may already describe a newer request. Keep the pose
// actually on screen for captures and for the offline frame inspector.
let presentedFrame=null;
function display(frame,g,request){
  if(frame.seq<=shown || g!==generation){frame.bitmap?.close?.();return}
  if(frame.streetUnavailable){
    if(frame.streetError)console.warn('Street view:',frame.streetError);
    firstPersonUnavailable=true;
    firstPersonButton.disabled=true;
    firstPersonButton.title=labels.firstPersonError;
    if(visit)leaveBuilding();
    setFirstPerson(false);
    return;
  }
  if(frame.realisticError&&realisticStyle){
    console.warn('Realistic 3D:',frame.realisticError);
    realisticStyle=false;
    realisticAvailable = false;
    updateEntrance();updateWalkHint();
    generation++;redraw();
  }
  if(frame.boatCamera&&view===CITY.followView){camera={...frame.boatCamera};goal={...camera}}
  const img=frame.bitmap;
  const source=cinema?.present(img,request)||img;
  if(cinema&&!cinema.accept(source,request)){img.close?.();return;}
  shown=frame.seq;if(extraWorker)extraWorker();
  if(canvas.width!==img.width||canvas.height!==img.height){canvas.width=img.width;canvas.height=img.height}
  screen.clearRect(0,0,canvas.width,canvas.height);screen.drawImage(source,0,0);img.close?.();
  presentedFrame={seq:frame.seq,generation:g,width:request.width,height:request.height,
    dpr:request.dpr,season:request.season,time:request.time,camera:frame.boatCamera||request.camera,film:request.cinema};
  cinema?.painted();
  if(visit&&request.walker)roomGuide?.draw(request.walker.p,request.camera.yaw);
  if(transitionPending){
    transitionPending=false;
    if(!smallerMotion)canvas.animate([{opacity:.24},{opacity:1}],{duration:190});
  }
  if(canShowBuildingOutline()) {
    if(!interiorOverlay.update(frame.picking))redraw();
    if(revealBuildings.disabled)syncDiscovery();
  }
  $('loading').hidden = true;
  updateMeasure(frame.scale);
  if (!photographs) {
    photographs = createGalleryPhotographer(() => engine, {phone});
    syncPhotos();
  }

}
function fallback(reason){
  for(const slot of workers)slot.worker.terminate();workers=[];
  if(attemptedFallback)return;attemptedFallback=true;if(reason)console.warn(reason);
  try{
    const Surface=window.OffscreenCanvas||function(w,h){
      return Object.assign(document.createElement('canvas'),{width:w,height:h});
    };
    mainRenderer=new Function('OffscreenCanvas',profileConfig()+engine+'\nreturn renderFrame;')(Surface);
    lastKey='';redraw()
  }catch(e){sceneStatus('renderError');console.error(reason,e)}
}
function startWorkers(){
  extraWorker=null;
  if(typeof Worker!=='function'||typeof OffscreenCanvas!=='function'){fallback();return}
  const workerCode=profileConfig()+engine+'\nlet currentInterior=null;self.onmessage=({data:m})=>{try{'
    +'if(m.interior||!m.interiorId)currentInterior=m.interior||null;m.interior=currentInterior;'
    +'const r=renderFrame(m);postMessage({...r,seq:m.seq,generation:m.generation},r.bitmap?[r.bitmap]:[])}'
    +'catch(error){postMessage({error:String(error.stack||error)})}};postMessage({ready:true});';
  try{
    const url=URL.createObjectURL(new Blob([workerCode],{type:'text/javascript'})),pool=workers;
    const make=()=>{const worker=new Worker(url),slot={worker,busy:true};pool.push(slot);
      worker.onmessage=({data:d})=>{
        if(d.error){fallback(d.error);return}
        slot.busy=false;
        const request=slot.request;
        slot.request=null;
        if(!d.ready)display(d,d.generation,request);
      };
      worker.onerror=e=>fallback(e.message);
    };
    const single = CITY.taiO || realisticStyle || landscapeMode;
    make();if(!single)make();
    // more drawing threads on bigger machines: a turning camera redraws everything, and frames are independent, so threads add up.
    // 6 cores: 3 threads, 8: 4, 10 or more: 5. They start one at a time, 1.5 s apart, after the first picture is up.
    const cores=navigator.hardwareConcurrency||2;let extra=phone||single?0:cores>=10?3:cores>=8?2:cores>=6?1:0,starting=false;
    if(extra)extraWorker=()=>{if(starting||workers!==pool)return;starting=true;
      setTimeout(()=>{
        if(workers!==pool){URL.revokeObjectURL(url);return}
        make();extra--;starting=false;
        if(extra<=0){extraWorker=null;URL.revokeObjectURL(url)}
      },1500)};
    else URL.revokeObjectURL(url);
  }catch(e){fallback(e)}
}
startWorkers();
let W=0,H=0;
function resize(){
  W=stage.clientWidth;H=stage.clientHeight;generation++;
  if (W && H) {
    const {zoom, pitch} = fittedOverview(W, H);
    if (cameras.iso.zoom !== zoom || cameras.iso.pitch !== pitch) {
      cameras.iso.zoom = zoom;
      cameras.iso.pitch = pitch;
      if (view === 'iso' && !walkMode?.player && !visit) {
        goal.zoom = zoom;
        camera.zoom = zoom;
        goal.pitch = pitch;
        camera.pitch = pitch;
      }
    }
  }
  interiorOverlay?.reset();
  const next=phoneProfile();
  if(phone!==next){phone=next;for(const slot of workers)slot.worker.terminate();workers=[];mainRenderer=null;attemptedFallback=false;lastKey='';if(!cinema?.active)time=0;
    updateWalkHint();startWorkers()}
  cinema?.resize();
  updateWalkHint();
  redraw();
}
new ResizeObserver(resize).observe(stage);resize();
function tick(now){
  requestAnimationFrame(tick);
  const dt=Math.max(0,Math.min(.1,(now-(lastTime||now))/1000));lastTime=now;
  if(document.hidden || !W || !H)return;
  harbour?.frame(dt);
  cinema?.frame(dt);
  let walker=walkMode?.player;
  if(playing){time+=dt;if(view==='cine'&&!walker)movie+=dt}
  if(walker){
    if(!visit||!transitionPending)walkMode.step(dt,camera.yaw);
    walker=walkMode.player;
    updateEntrance();
    const yaw=goal.yaw*Math.PI/180;
    goal.x=walker.p[0]-3*Math.cos(yaw);
    goal.y=walker.p[1]-3*Math.sin(yaw);
    if(CITY.terrainPreview)goal.z=walker.z+2.6;
  }
  else if(view==='cine'){
    const end=CITY.cameras?.rimReveal;
    if(end){
      const progress=smallerMotion?1:Math.min(1,movie/12),ease=progress*progress*(3-2*progress);
      goal=Object.fromEntries(Object.entries(iso).map(([key,start])=>[key,start+((end[key]??start)-start)*ease]));
    }else{
      const k=(1-Math.cos(movie*.095))*.5;
      goal={yaw:iso.yaw+38*k,pitch:iso.pitch-9*k,zoom:iso.zoom*(1+.44*k),x:iso.x,y:iso.y,z:iso.z}
    }
  }
  const turnRate=visit?(mouseLookLocked?32:touches.size?25:17):(touches.size?19:6.5);
  const smooth=smallerMotion?1:1-Math.exp(-dt*turnRate);
  for(const k of Object.keys(camera)){let delta=goal[k]-camera[k];if(k==='yaw')delta=((delta+180)%360+360)%360-180;
    camera[k]=Math.abs(delta)<.001 ? goal[k] : camera[k]+delta*smooth;}
  $('zoom').textContent=Math.round(camera.zoom/cameras.iso.zoom*100)+'%';$('zIn').disabled=goal.zoom>=maxZoom;$('zOut').disabled=goal.zoom<=zoomFloor();
  const interval=1000/(phone?20:30);if(now-lastRequest<interval-.3)return;
  const key=[revision,playing?time:0,walker?.walked,...Object.values(camera).map(v=>v.toFixed(4))].join('|');
  if(key===lastKey)return;
  const slot=firstPerson||transitionPending||realisticStyle ? (workers[0]?.busy ? null : workers[0]) : workers.find(s=>!s.busy);
  if(!slot&&!mainRenderer)return;
  lastRequest=now-lastRequest>=2*interval?now:lastRequest+interval;lastKey=key;
  const m={locale:document.documentElement.lang,width:W,height:H,dpr:Math.min(devicePixelRatio||1,harbour?.pixelRatio ?? cinema?.pixelRatio ?? (phone?1.6:2)),camera:{...camera},frontage:false,entrance:false,time:cinema?.filmTime??time,wobble,finish,season:harbour?.weatherKey || season,seq:++seq,generation,walker,firstPerson,interiorId:visit?.layout.id,
    cinema:Boolean(cinema?.active),followBoat:Boolean(CITY.followView&&view===CITY.followView),realistic:realisticStyle,
    pickBuildings:canShowBuildingOutline(),pickKey:interiorOverlay?.key};
  if(slot){
    if(slot.interiorId!==m.interiorId)m.interior=visit?.layout;
    slot.interiorId=m.interiorId;
    slot.busy=true;slot.request=m;slot.worker.postMessage(m);
  }else{
    try{const r=mainRenderer({...m,interior:visit?.layout});display({...r,seq:m.seq},generation,m)}
    catch(e){console.error(e);mainRenderer=null;sceneStatus('renderError')}
  }
}
function syncLiveLanguage() {
  labels = L();
  for (const shot of CITY.views || []) viewNames[shot.id] = labels.titles?.[shot.id] || shot.label || shot.id;
  Object.assign(viewNames, {iso: labels.overview, bird: labels.bird, cine: labels.orbit, free: labels.free});
  for (const frame of frameList) frame[1] = viewNames[frame[0]];
  for (const button of $('views').querySelectorAll('[data-camera]')) {
    button.lastElementChild.textContent = viewNames[button.dataset.camera];
  }
  for (const button of $('chips').querySelectorAll('[data-s]')) {
    button.textContent = conditionCopy(button.dataset.s).label;
  }
  for (const option of $('event').options) {
    option.textContent = option.value ? conditionCopy(option.value).label : labels.ordinary;
  }
  if (subSeason) $('snow').textContent = conditionCopy(subSeason.id).label;
  $('mapKeyTitle').textContent = labels.mapKey;
  $('pan').textContent = labels.pan;
  for (const [index, item] of legendItems.entries()) {
    const copy = labels.legend?.[index] || item;
    const button = legendTiles[index];
    button.firstElementChild.textContent = copy.name || item.name;
    button.lastElementChild.textContent = [item.count, copy.source].filter(v => v != null && v !== '').join(' · ');
  }
  selectSeason(season);
  setPlay(playing);
  updateMeasure(lastMeasure);
  firstPersonButton.textContent = labels.street;
  if (firstPersonUnavailable) firstPersonButton.title = labels.firstPersonError;
  $('viewName').textContent = visit ? insideCaption(visit.layout) : walkMode?.player
    ? (firstPerson ? labels.street : labels.feet) : focusedLegend === null ? viewNames[view] : legendTiles[focusedLegend].firstElementChild.textContent;
  sceneStatus($('loading').dataset.messageKey || 'loading');
  updateEntrance();
  updateWalkHint();
}

selectSeason(season);setPlay(playing);
const initialView=params.get('view');
setView(initialView && initialView!=='free' && Object.hasOwn(viewNames, initialView) ? initialView : 'iso');
camera={...goal};
requestAnimationFrame(tick);
showEdition(Object.hasOwn(editions,params.get('lang'))?params.get('lang'):'en');
// Let the rest of the offline runtime initialise before taking the ordinary
// building entry path. No location or pose from the URL is trusted.
if(requestedRoom)queueMicrotask(()=>{
  if(!canSelectBuilding())return;
  const tile=roomTiles.find(t=>t.room.id===requestedRoom.id);
  if(tile)openRoomCard(tile.room,requestedRoom,tile.button,false);
  else enterBuilding(requestedRoom);
});
