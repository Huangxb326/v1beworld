// A reversible presentation of the same scene. No second renderer, clock or map.
function createCinema(plan) {
  const ui = $('cinema');
  const lens = createLens();
  const postcard = createPostcard(plan);
  const translations = {
    en: {atlas:'Atlas', cinema:'Cinema', next:'Next shot', prev:'Previous shot', tour:'Play film', stop:'End film',
      photo:'Postcard', close:'Close', download:'Save PNG', failed:'This browser could not save a PNG.',
      focus:'In focus', detail:'Detail', setting:'Surroundings', clean:'Hide controls', restore:'Show controls'},
    'zh-Hans': {atlas:'图鉴', cinema:'沉浸观景', next:'下一个镜头', prev:'上一个镜头', tour:'放映', stop:'结束放映',
      photo:'旅行明信片', close:'关闭', download:'保存 PNG', failed:'当前浏览器无法保存 PNG。',
      focus:'主景', detail:'细节', setting:'环境', clean:'隐藏界面', restore:'显示界面'},
    'zh-Hant': {atlas:'圖鑑', cinema:'沉浸觀景', next:'下一個鏡頭', prev:'上一個鏡頭', tour:'放映', stop:'結束放映',
      photo:'旅行明信片', close:'關閉', download:'儲存 PNG', failed:'目前的瀏覽器無法儲存 PNG。',
      focus:'主景', detail:'細節', setting:'環境', clean:'隱藏介面', restore:'顯示介面'}
  };
  const shots = [...plan.shots, null]; // Last stop is the entire model.
  let index = 0;
  let manual = false;
  let previous;
  let reel=null,still=null,awaiting=false;
  const tour=$('filmTour'), progress=$('filmProgress');
  let lastComparison=null;
  const open = $('filmOpen');
  const other = $('filmAtlas');
  document.querySelector('.masthead-actions').prepend(open);
  const coordinate = (n, positive, negative) => Math.abs(n).toFixed(4)+'° '+(n<0?negative:positive);
  $('filmCoords').textContent = coordinate(META.lat,'N','S')+'   ·   '+coordinate(META.lon,'E','W');
  const weather = $('filmWeather');
  for (const state of conditionStates.values()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.onclick = () => {
      if(season===state.id)return;
      end(false);
      cut();
      selectSeason(state.id);
    };
    button.dataset.condition = state.id;
    weather.append(button);
  }
  weather.hidden = conditionStates.size < 2;

  function name(id, text) {
    const button = $(id);
    button.title = text;
    button.setAttribute('aria-label', text);
  }
  function sync() {
    const words = translations[edition];
    const shot = shots[index];
    ui.setAttribute('aria-label', words.cinema);
    $('filmRegion').textContent = labels.region;
    $('filmRegion').hidden = !labels.region;
    $('filmName').textContent = labels.name;
    $('filmName').classList.toggle('long-title', [...labels.name].length > (edition==='en'?18:8));
    const step=reel?.step??-1;
    const cue=reel?.sequence[step];
    ui.classList.toggle('projecting',!!cue);
    ui.classList.toggle('local-view',!!cue&&step>0);
    ui.classList.toggle('title-view',cue?.kind==='overview');
    stage.classList.toggle('title-view',cue?.kind==='overview');
    $('filmStory').textContent=labels.description||'';
    $('filmNumber').textContent = String(cue?step+1:index+1).padStart(2,'0')+' / '+
      String(cue?reel.sequence.length:shots.length).padStart(2,'0');
    $('filmSubject').textContent = manual ? labels.free : !shot ? labels.overview :
      shot.view ? viewNames[shot.view] : index===0 ? words.focus :
      shot.role==='setting' ? words.setting : words.detail;
    if(cue?.kind==='reprise')$('filmSubject').textContent=conditionCopy(cue.season).label;
    $('filmLang').textContent = {'zh-Hans':'简','zh-Hant':'繁',en:'EN'}[edition];
    name('filmLang',labels.language+' · '+$('languageCurrent').textContent);
    for (const id of ['Prev','Next','Clean','Restore','Atlas']) name('film'+id,words[id.toLowerCase()]);
    name('filmPhoto',words.photo);
    name('filmTour',reel?words.stop:words.tour);
    tour.lastElementChild.textContent=reel?words.stop:words.tour;
    tour.setAttribute('aria-pressed',String(!!reel));
    progress.hidden=!reel;
    name('filmTime',playing?labels.pause:labels.play);
    $('filmTime').setAttribute('aria-pressed',String(!playing));
    $('filmTime').querySelector('path').setAttribute('d',playing?'M8 5v14m8-14v14':'M7 4l12 8-12 8Z');
    other.querySelector('span').textContent = words.atlas;
    name('filmOpen',words.cinema);
    open.querySelector('span').textContent = words.cinema;
    weather.setAttribute('aria-label', labels.climate);
    for (const button of weather.children) {
      const id = button.dataset.condition;
      button.textContent = conditionCopy(id).label;
      button.setAttribute('aria-pressed',String(season===id));
      if(season===id&&weather.scrollWidth>weather.clientWidth){
        const box=button.getBoundingClientRect(),row=weather.getBoundingClientRect();
        if(box.right>row.right||box.left<row.left)weather.scrollLeft+=box.left-row.left-5;
      }
    }
  }
  function fitted(shot) {
    if (!shot) return {...cameras.iso, zoom:cameras.iso.zoom*.91};
    const ratio = W/H || 1;
    const stops = [.5,1,1.6,2.2];
    const i = ratio < 1 ? 0 : ratio < 1.6 ? 1 : 2;
    const t = Math.max(0,Math.min(1,(ratio-stops[i])/(stops[i+1]-stops[i])));
    const zoom = shot.crops[i]*(1-t)+shot.crops[i+1]*t;
    const pose={...shot.camera, zoom:zoom * Math.max(1,.96/ratio,ratio/2.2)};
    if(shot.portrait&&ratio<1){
      ['x','y','z'].forEach((key,j)=>{pose[key]+=(1-t)*(shot.portrait[j]-pose[key]);});
    }
    return pose;
  }
  // A cut keeps the previous frame only until the new worker generation
  // arrives. No interpolation across cliffs, walls or unrelated coordinates.
  function clearStill(){
    still?.remove();
    still=null;
  }
  function cut(){
    clearStill();
    if(!awaiting && !smallerMotion && shown && !ui.hidden){
      still=document.createElement('canvas');
      still.width=canvas.width;still.height=canvas.height;
      still.className='film-still';
      still.setAttribute('aria-hidden','true');
      still.getContext('2d').drawImage(canvas,0,0);
      canvas.after(still);
    }
    awaiting=true;
    $('filmPhoto').disabled=true;
  }
  function painted(){
    if(ui.hidden||!awaiting)return;
    awaiting=false;
    $('filmPhoto').disabled=false;
    if(!still)return;
    const image=still;
    const reprise=reel?.sequence[reel.step]?.kind==='reprise';
    const fade=image.animate([{opacity:1},{opacity:0}],{duration:reprise?1150:reel?520:360,easing:'ease-in-out',fill:'forwards'});
    fade.onfinish=()=>{if(image===still)clearStill();};
  }
  function select(next, snap=false) {
    end(false);
    if(!snap)cut();else clearStill();
    index = (next+shots.length)%shots.length;
    manual = false;
    goal = fitted(shots[index]);
    camera = {...goal};
    generation++;
    sync();
    redraw();
  }
  // Derive the programme from the shot list without changing manual order.
  function begin(){
    const sequence=filmProgram(plan.shots,season,chipSeasons,fitted);
    lastComparison=null;
    reel={sequence,from:{index,manual,season,ordinary,playing,camera:{...camera}},
      total:sequence.reduce((n,s)=>n+s.seconds,0),elapsed:0,step:-1,local:0};
    progress.replaceChildren(...sequence.map(e=>{
      const cell=document.createElement('span');
      cell.style.flexGrow=e.seconds;
      cell.appendChild(document.createElement('i'));
      return cell;
    }));
    setPlay(true);
    project(0);
  }
  function end(restore,fade=true){
    if(!reel)return;
    const from=reel.from;
    reel=null;
    if(restore){
      if(fade)cut();
      index=from.index;manual=from.manual;
      if(season!==from.season)selectSeason(from.season);
      ordinary=from.ordinary;
      goal=manual?from.camera:fitted(shots[index]);
      camera={...goal};generation++;
      setPlay(from.playing);
    }else{
      goal={...camera};
      sync();
    }
    redraw();
  }
  function reference(){
    const f=presentedFrame;
    if(!f||f.generation!==generation||f.width!==W||f.height!==H||f.season!==season)return;
    reel.match={pose:{...f.camera},time:f.time,width:W,height:H,pixels:sampleFilm(canvas)};
  }
  // Evaluate the candidate before display() clears the previous canvas. This
  // prevents a rejected alternate from flashing even during reduced motion.
  function accept(source,request){
    if(!awaiting||!reel||reel.sequence[reel.step]?.kind!=='reprise')return true;
    const ref=reel.match;
    if(!ref||ref.width!==W||ref.height!==H||request.time!==ref.time||
        Object.keys(ref.pose).some(k=>ref.pose[k]!==request.camera[k])){
      lastComparison={keep:false,reason:'unmatched'};
    }else{
      lastComparison=compareFilm(ref.pixels,sampleFilm(source));
    }
    if(lastComparison.keep)return true;
    end(true);
    return false;
  }
  function project(step){
    const entry=reel.sequence[step];
    if(step!==reel.step){
      if(reel.step>=0&&index===0&&reel.sequence.at(-1).kind==='reprise')reference();
      if(entry.kind==='reprise'&&!reel.match){lastComparison={keep:false,reason:'unmatched'};end(true);return;}
      cut();
      reel.step=step;
      index=entry.shot;
      manual=false;
      if(entry.season!==season)selectSeason(entry.season);
      generation++;
      sync();
      redraw();
    }
    const base=fitted(shots[index]);
    const progressInShot=reel.local/entry.seconds;
    let pose=base;
    if(entry.kind==='reprise'){
      const ref=reel.match;
      if(ref.width===W&&ref.height===H){
        const t=smallerMotion?0:Math.min(1,Math.max(0,(progressInShot-.22)/.71));
        const ease=t*t*(3-2*t);
        // A matched dissolve, then return gently toward the framed still.
        pose={...ref.pose};
        if(ease)for(const k of Object.keys(pose))pose[k]+=(base[k]-pose[k])*ease;
      }
    }else if(!smallerMotion){
      pose=cameraMove(base,shots[index],W,H,progressInShot);
    }
    if(entry.kind==='overview'&&!document.body.classList.contains('film-clean')){
      pose=titleView(pose,W,H,atlas.projectedExtents);
    }
    goal=pose;
    camera={...goal};
    for(let i=0;i<progress.children.length;i++){
      const portion=i<step?1:i===step?progressInShot:0;
      progress.children[i].firstChild.style.transform='scaleX('+portion+')';
    }
  }
  function frame(dt){
    if(!reel||!playing||awaiting||postcard.open)return;
    reel.local+=dt;
    const seconds=reel.sequence[reel.step].seconds;
    if(reel.local<seconds){project(reel.step);return;}
    if(reel.step+1===reel.sequence.length){end(true);return;}
    reel.elapsed+=seconds;
    // Each shot begins with a settled frame regardless of worker latency.
    reel.local=0;
    project(reel.step+1);
  }
  function clean(on) {
    document.body.classList.toggle('film-clean',on);
    if(reel){project(reel.step);redraw();}
    $('filmRestore').hidden = !on;
    (on ? $('filmRestore') : $('filmClean')).focus({preventScroll:true});
  }
  function enter(initial=false) {
    if (!ui.hidden || walkMode?.player) return;
    stopDiscovery();
    previous = {view, goal:{...goal}, highlightedBuilding, focusedLegend};
    view='free';
    highlightedBuilding=null;
    focusedLegend=null;
    ui.hidden=false;
    awaiting=true;
    $('filmPhoto').disabled=true;
    document.body.classList.add('in-cinema');
    interiorOverlay?.reset();
    resize();
    select(index,true);
    if(!initial)canvas.focus({preventScroll:true});
  }
  function leave() {
    if (ui.hidden) return;
    end(true,false);
    clearStill();
    ui.hidden=true;
    document.body.classList.remove('in-cinema','film-clean');
    $('filmRestore').hidden = true;
    ({view, goal, highlightedBuilding, focusedLegend}=previous);
    resize();
    if(view==='iso')goal={...cameras.iso};
    camera={...goal};
    markViews();
    markFocus();
    updateEntrance();
    syncPhotos();
    open.focus({preventScroll:true});
  }
  open.onclick = () => enter();
  other.onclick = leave;
  tour.onclick = () => reel ? end(true) : begin();
  $('filmPhoto').onclick = () => postcard.show(translations[edition]);
  $('filmTime').onclick = () => setPlay(!playing);
  $('filmClean').onclick = () => clean(true);
  $('filmRestore').onclick = () => clean(false);
  $('filmNext').onclick = () => select(index+1);
  $('filmPrev').onclick = () => select(index-1);
  $('filmLang').onclick = () => showEdition({en:'zh-Hans','zh-Hans':'zh-Hant','zh-Hant':'en'}[edition]);
  addEventListener('keydown',event=>{
    if (ui.hidden || postcard.open || event.key!=='Escape') return;
    event.stopImmediatePropagation();
    if (!$('filmRestore').hidden) clean(false);
    else if(reel)end(true);
    else leave();
  },true);
  return {
    get active(){return !ui.hidden;},
    get pixelRatio(){return ui.hidden ? undefined : Math.min(phone?1.6:2, Math.max(1,Math.sqrt(2400000/(W*H))));},
    get index(){return index;},
    get maxZoom(){return Math.max(...plan.shots.flatMap(s=>s.crops))*Math.max(2,2*H/W,W/H);},
    present(img,request){
      if(ui.hidden || !(landscapeMode||realisticStyle))return img;
      const distance=request.camera.zoom/(cameras.iso.zoom||1);
      const focus=manual?null:shots[index]?.focus;
      return lens(img,Math.min(1,Math.max(0,(distance-1.05)*.68)),conditionStates.get(request.season),
        focus,request);
    },
    get touring(){return !!reel;},
    get cue(){
      if(!reel)return null;
      return {...reel.sequence[reel.step],step:reel.step,count:reel.sequence.length,
        position:reel.local,elapsed:reel.elapsed+reel.local,total:reel.total};
    },
    get comparison(){return lastComparison&&{...lastComparison};},
    get filmTime(){
      if(reel?.sequence[reel.step]?.kind==='reprise')return reel.match.time+reel.local;
      return time;
    },
    accept,
    resize(){
      if(ui.hidden||!W||!H)return;
      clearStill();
      if(reel)project(reel.step);
      else if(!manual){goal=fitted(shots[index]);camera={...goal};}
    },
    takeOver(){
      if(ui.hidden||manual)return;
      end(false);
      clearStill();
      manual=true;
      sync();
    },
    start(){
      const lang=params.get('lang');
      if(Object.hasOwn(translations,lang))showEdition(lang);
      open.hidden = params.get('embed')==='1';
      sync();
      const shot=Number(params.get('shot'));
      if (Number.isInteger(shot) && shot>=1 && shot<=shots.length) index=shot-1;
      const film=params.get('film')==='1';
      if(!open.hidden && !requestedRoom && params.get('atlas')!=='1' && !initialView &&
          (film || plan.start==='cinema' || params.has('shot'))){
        enter(true);
        if(film&&!ui.hidden)begin();
      }
    },
    fitted, lens, select, leave, sync, frame, painted
  };
}
cinema = createCinema(read('directorData'));
cinema.start();
