// A second presentation of the atlas. The canvas, walker, entry points and
// rendering context are shared when the visitor opens the original field guide.
harbour = (() => {
  const ui=$('harbour'), config=CITY.taiO, audio=harbourAudio();
  const copy={
    'zh-Hans': {
      island:'香港 · 大屿山', title:'大澳', atlas:'图鉴', back:'沉浸漫游', sound:'环境音', lang:'切换语言',
      expand:'切换全屏', reset:'回到新基桥', guide:'沿河导览', stop:'结束导览', walk:'走上桥', overview:'回到桥景',
      hide:'隐藏界面', show:'显示界面', move:'拖动环顾，使用 WASD 或方向键行走', touch:'按住行走，拖动环顾',
      ending:'吉庆街 · 走进棚屋', blocked:'前方无法通行，可自由探索', taking:'拖动或按方向键即可接管',
      tune:'用一句话调景', help:'离线指令可组合时段、雨量与灯光。用逗号分隔，例如「蓝调，小雨，开灯」。',
      sample:'让时间来到傍晚六点，开始下小雨，打开沿岸棚屋的灯', apply:'预览变化', undo:'撤销上次调景',
      invalid:'请检查重复或未知指令。可选晴日、黄昏、蓝调、雨夜、小雨、停雨、开灯或关灯。', close:'关闭', preview:'调景预览',
      fail:'当前浏览器无法启用此功能'
    },
    'zh-Hant': {
      island:'香港 · 大嶼山', title:'大澳', atlas:'圖鑑', back:'沉浸漫遊', sound:'環境音', lang:'切換語言',
      expand:'切換全螢幕', reset:'回到新基橋', guide:'沿河導覽', stop:'結束導覽', walk:'走上橋', overview:'回到橋景',
      hide:'隱藏介面', show:'顯示介面', move:'拖動環顧，使用 WASD 或方向鍵行走', touch:'按住行走，拖動環顧',
      ending:'吉慶街 · 走進棚屋', blocked:'前方無法通行，可自由探索', taking:'拖動或按方向鍵即可接管',
      tune:'用一句話調景', help:'離線指令可組合時段、雨量與燈光。用逗號分隔，例如「藍調，小雨，開燈」。',
      sample:'讓時間來到傍晚六點，開始下小雨，打開沿岸棚屋的燈', apply:'預覽變化', undo:'復原上次調景',
      invalid:'請檢查重複或未知指令。可選晴日、黃昏、藍調、雨夜、小雨、停雨、開燈或關燈。', close:'關閉', preview:'調景預覽',
      fail:'目前的瀏覽器無法啟用此功能'
    },
    en:{
      island:'Lantau Island · Hong Kong', title:'Tai O', atlas:'Atlas', back:'Explore', sound:'Soundscape', lang:'Language',
      expand:'Full screen', reset:'Return to Sun Ki Bridge', guide:'Guided walk', stop:'End tour', walk:'Walk', overview:'Bridge view',
      hide:'Hide controls', show:'Show controls', move:'Drag to look around · WASD or arrows to walk', touch:'Hold the arrows to walk · Drag to look around',
      ending:'Kat Hing Street · Enter the stilt house', blocked:'Path blocked. Explore freely.', taking:'Drag or use the arrows to take over',
      tune:'Set the scene', help:'Combine a time, rain and lights in an offline command. Try “twilight, drizzle, lights on”.',
      sample:'Sunset, drizzle, lights on', apply:'Preview', undo:'Undo last change',
      invalid:'Use one of each. Day, sunset, twilight or rain at night. Rain, drizzle or dry. Lights on or lights off.', close:'Close', preview:'Custom scene',
      fail:'This feature is unavailable in your browser'
    }
  };
  const paths={
    day:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
    dusk:'M2 16h20M5 20h14M6 16a6 6 0 0 1 12 0M12 3v3M3 8l2 2m16-2-2 2',
    blue:'M18 12A7 7 0 0 1 11 3 8 8 0 0 0 5 17h14M3 21h14m0-18v4m-2-2h4',
    rain:'M6 15a4 4 0 0 1 0-8 6 6 0 0 1 11 1 3.5 3.5 0 0 1 1 7H6m2 3-1 2m6-2-1 3m6-3-1 2',
    rainnight:'M19 14a7 7 0 0 1-9-11 8 8 0 0 0-5 13m4 1-1 3m5-3-1 5m5-4-1 2m2-16v5m-2.5-2.5h5',
    book:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
    play:'M6 4l13 8-13 8z', stop:'M5 5h14v14H5z', pause:'M8 5v14m8-14v14',
    steps:'M8.5 20 11 14l4 2 2 5M7 14l2-5 4-1 1 4 4 1M14.8 4a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 1 1 3.6 0',
    home:'M2 11 12 3l10 8M5 9v11h14V9m-9 11v-7h4v7',
    eye:'M2 12Q12-3 22 12 12 27 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    plus:'M4 12h16M12 4v16', minus:'M4 12h16', close:'M5 5l14 14M5 19 19 5',
    sound:'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14',
    silent:'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
    expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
    compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16 7l-3 7-6 3 3-7z',
    tune:'m3 17 12-12 4 4L7 21H3zM12 8l4 4M19 2v4m-2-2h4M6 4v5M3.5 6.5h5',
    arrow:'M20 12H4m7-7-7 7 7 7'
  };
  function button(node,icon,label,text=''){
    const key=[icon,label,text].join('/');
    if(node.dataset.key===key)return;
    node.dataset.key=key;
    node.title=label;node.setAttribute('aria-label',label);
    node.replaceChildren();
    if(icon){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      const path=document.createElementNS(svg.namespaceURI,'path');
      for(const [k,v] of Object.entries({viewBox:'0 0 24 24',stroke:'currentColor',fill:'none',
        'stroke-linecap':'round','stroke-linejoin':'round','stroke-width':1.7,'aria-hidden':true}))svg.setAttribute(k,v);
      path.setAttribute('d',paths[icon]);svg.append(path);node.append(svg);
    }
    if(text){
      const span=document.createElement('span');span.textContent=text;node.append(span);
    }
  }
  const home=entranceById.get(config.home);
  const route=[...config.route,home.door.outside];
  let tour=null, timer, lastState='', lastEdition, weather=null, previous=null;
  const sky=$('skyOptions'), skyToggle=$('skyToggle'), dialog=$('directions');
  const smallScreen=matchMedia('(max-width:940px), (max-height:560px), (pointer:coarse) and (orientation:portrait)');
  const skyOpen=()=>!skyToggle.hidden&&!sky.hidden;
  function toggleSky(open,returnFocus=false){
    sky.hidden=!skyToggle.hidden&&!open;
    skyToggle.setAttribute('aria-expanded',String(open));
    if(returnFocus)skyToggle.focus({preventScroll:true});
  }
  function fitSky(){
    const compact=smallScreen.matches&&!!walkMode.player;
    if(compact===!skyToggle.hidden)return;
    ui.classList.toggle('compact-sky',compact);
    skyToggle.hidden=!compact;
    toggleSky(false);
  }
  smallScreen.addEventListener('change',fitSky);
  skyToggle.onclick=()=>toggleSky(!skyOpen());
  function dismissSky(e){
    if(skyOpen()&&!sky.contains(e.target)&&!skyToggle.contains(e.target))toggleSky(false);
  }
  document.addEventListener('pointerdown',dismissSky,true);
  document.addEventListener('focusin',dismissSky);
  for(const s of chipSeasons){
    const b=document.createElement('button');
    b.dataset.preset=s.id;
    b.onclick=()=>{
      applyWeather(s.id,null);
      if(skyOpen())toggleSky(false,true);
    };
    sky.append(b);
  }
  function notice(message,ms=3200){
    const n=$('tourNotice');
    n.textContent=message;n.hidden=!message;
    clearTimeout(timer);
    if(message)timer=setTimeout(()=>{n.hidden=true;},ms);
  }
  function refresh(){
    const state=[edition,season,weather?.key,playing,!!tour,!!walkMode.player,!!visit,nearbyEntrance?.id,firstPersonUnavailable,audio.enabled,realisticStyle].join('/');
    if(state===lastState)return;
    lastState=state;
    const c=copy[edition];
    $('island').textContent=c.island;
    $('harbourTitle').textContent=c.title;
    $('bridgeName').textContent=labels.titles.bridge;
    $('promptLabel').textContent=c.tune;
    $('commandHelp').textContent=c.help;
    if(lastEdition!==edition){$('prompt').value=c.sample;lastEdition=edition;}
    button($('compose'),'tune',c.tune);
    button($('dismiss'),'close',c.close);
    button($('undo'),'arrow',c.undo,c.undo);
    button($('apply'),null,c.apply,c.apply);
    button($('atlasOpen'),'book',c.atlas,c.atlas);
    button($('atlasClose'),'arrow',c.back,c.back);
    button($('sound'),audio.enabled?'sound':'silent',c.sound);
    $('sound').setAttribute('aria-pressed',String(audio.enabled));
    button($('lang'),null,c.lang,({'zh-Hans':'简','zh-Hant':'繁',en:'EN'})[edition]);
    button($('expand'),'expand',c.expand);
    button($('backToBridge'),'compass',c.reset);
    button($('findRooms'),'home',labels.discover_interiors);
    button($('enlarge'),'plus',labels.zoom_in);
    button($('shrink'),'minus',labels.zoom_out);
    button($('still'),playing?'pause':'play',playing?labels.pause:labels.play);
    button($('focusMode'),'eye',c.hide);
    button($('revealHud'),'eye',c.show);
    button($('tour'),tour?'stop':'play',tour?c.stop:c.guide,tour?c.stop:c.guide);
    const walking=!!walkMode.player;
    button($('cross'),walking?'arrow':'steps',walking?c.overview:c.walk,walking?c.overview:c.walk);
    $('cross').disabled=!walking&&(firstPersonUnavailable||walkMode.unavailable);
    $('tour').hidden=!!visit||(!tour&&walking);
    $('door').hidden=!visit&&!nearbyEntrance;
    button($('door'),'home',visit?labels.exit:labels.enter,visit?labels.exit:labels.enter);
    fitSky();
    const current=weather?c.preview:conditionCopy(season).label;
    button(skyToggle,season,labels.climate+' · '+current,current);
    sky.setAttribute('aria-label',labels.climate);
    for(const option of sky.children){
      const id=option.dataset.preset, active=season===id;
      const name=active&&weather?c.preview:conditionCopy(id).label;
      button(option,id,name,name);
      option.setAttribute('aria-pressed',String(active));
    }
    ui.classList.toggle('touring',!!tour);
  }

  function applyWeather(id,override){
    weather=override;
    selectSeason(id);
    generation++;
    refresh();
  }
  // Only accept complete, unambiguous clauses. No remote services run in the page.
  function parseDirection(text){
    const fields={};
    for(const raw of text.normalize('NFKC').toLowerCase().split(/[,，。;、\n]+/)){
      const clause=raw.replace(/\s/g,'').replace(/^(让时间来到|讓時間來到|切换到|切換到)/,'');
      if(!clause)continue;
      const field=[
        [/^(day|白天|晴天|晴日)$/,'season','day'],
        [/^(sunset|dusk|黄昏|黃昏|傍晚([六6][点點])?|18:00)$/,'season','dusk'],
        [/^(twilight|蓝调|藍調|蓝调时刻|藍調時刻)$/,'season','blue'],
        [/^(rainatnight|雨夜)$/,'season','rainnight'],
        [/^(drizzle|(?:开始|開始)?下?(?:小雨|细雨|細雨))$/,'wx','drizzle'],
        [/^(rain|下雨|雨天)$/,'wx','rain'],
        [/^(dry|停雨|雨停)$/,'wx','dry'],
        [/^(lightson|(?:打开|打開|开|開|点亮|點亮)(?:沿岸)?(?:棚屋)?的?[灯燈](?:光)?)$/,'light','on'],
        [/^(lightsoff|(?:关闭|關閉|关|關)(?:沿岸)?(?:棚屋)?的?[灯燈](?:光)?)$/,'light','off']
      ].find(([pattern])=>pattern.test(clause));
      if(!field||field[1] in fields)return null;
      fields[field[1]]=field[2];
    }
    if(!Object.keys(fields).length)return null;
    if(fields.season==='day'&&fields.wx&&fields.wx!=='dry')return null;
    if(fields.season==='rainnight'&&fields.wx==='dry')return null;
    const id=fields.season || (fields.wx==='dry'?'day':fields.wx?'rain':season);
    const preset=conditionStates.get(id);
    const wx=fields.wx || (!fields.season&&weather?.wx) || preset.wx || 'dry';
    const light=fields.light || ((preset.lampsOn??preset.night)?'on':'off');
    return {id,wx,wet:wx!=='dry',key:[id,wx,light].join('|')};
  }
  $('compose').onclick=()=>{
    cancel();$('response').textContent='';$('undo').disabled=!previous;
    dialog.showModal();$('prompt').select();
  };
  $('directionForm').onsubmit=e=>{
    e.preventDefault();
    const next=parseDirection($('prompt').value);
    if(!next){$('response').textContent=copy[edition].invalid;return;}
    previous={season,weather};
    applyWeather(next.id,next);
    dialog.close();
  };
  $('undo').onclick=()=>{
    if(previous)applyWeather(previous.season,previous.weather);
    previous=null;dialog.close();
  };
  $('dismiss').onclick=()=>dialog.close();

  function cancel(){
    if(!tour)return;
    tour=null;
    notice('');
    interiorOverlay?.reset();
    refresh();redraw();
  }
  function bridgeView(){
    cancel();
    setView('bridge');
    if(smallerMotion)camera={...goal};
  }
  function beginWalk(){
    if(firstPersonUnavailable||walkMode.unavailable)return false;
    if(!walkMode.player)toggleWalk();
    if(!walkMode.player)return false;
    const [a,b]=route, dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    walkMode.relocate(a,[dx/length,dy/length]);
    setFirstPerson(true);
    camera.yaw=goal.yaw=Math.atan2(-dy,-dx)*180/Math.PI;
    camera.pitch=goal.pitch=-3;
    transitionPending=true;
    generation++;redraw();
    return true;
  }
  function guide(){
    if(tour){cancel();return;}
    if(walkMode.player)return;
    releaseMouseLook();stopDiscovery();setPlay(true);
    interiorOverlay?.reset();
    setView('free');
    const intro=smallerMotion ? [] : [
      [4.2, {...cameras.boats,yaw:148,pitch:40,zoom:2.6}],
      [4.8, {...cameras.bridge,yaw:87,pitch:30,zoom:4.6}],
      [3.8, {x:12,y:3,z:8.8,yaw:26,pitch:16,zoom:8.8}]
    ];
    tour={elapsed:0,from:{...camera},intro,next:1,walking:false};
    notice(copy[edition].taking);
    refresh();
  }
  function follow(dt){
    if(!tour||!playing||!shown)return;
    if(tour.intro.length){
      const [duration,to]=tour.intro[0];
      tour.elapsed+=dt;
      const f=Math.min(1,tour.elapsed/duration), ease=f*f*(3-2*f);
      for(const key of ['x','y','z','yaw','pitch','zoom']){
        let d=to[key]-tour.from[key];
        if(key==='yaw')d=((d+540)%360)-180;
        goal[key]=tour.from[key]+ease*d;
      }
      if(f===1){tour.intro.shift();tour.from={...goal};tour.elapsed=0;}
      return;
    }
    if(!tour.walking){
      if(!beginWalk()){cancel();notice(copy[edition].fail);return;}
      tour.walking=true;
      return;
    }
    if(!firstPerson||!walkMode.player){cancel();return;}
    if(transitionPending||!$('loading').hidden)return;
    if(tour.inside){
      if(visit?.layout.id!==home.id){cancel();return;}
      // Start at the real door. Edited furniture may block the final steps,
      // in which case stay at the last reachable point and face the net.
      const end=config.arrival;
      tour.elapsed+=dt;
      const t=smallerMotion?1:Math.min(1,tour.elapsed/2.9);
      const f=t*t*(3-2*t),from=tour.inside;
      const target=end.at.map((v,i)=>from[i]+f*(v-from[i]));
      const reachable=walkMode.followTo(...target);
      goal.yaw=end.yaw+12*(1-f);
      goal.pitch=end.pitch;
      if(t===1||!reachable){
        goal.yaw=end.yaw;
        cancel();notice(copy[edition].ending,2400);
      }
      return;
    }
    if(visit){cancel();return;}
    const point=walkMode.player.p, target=route[tour.next];
    const dx=target[0]-point[0],dy=target[1]-point[1],length=Math.hypot(dx,dy);
    const step=Math.min(1,dt*(tour.next<=2?2.45:1.85)/Math.max(length,.001));
    if(!walkMode.followTo(point[0]+dx*step,point[1]+dy*step)){
      cancel();notice(copy[edition].blocked);return;
    }
    const next=route[tour.next+1] || home.door.at;
    const look=Math.max(0,1-length/2.8);
    const angle=Math.atan2(-dy,-dx), ahead=Math.atan2(target[1]-next[1],target[0]-next[0]);
    const turn=Math.atan2(Math.sin(ahead-angle),Math.cos(ahead-angle));
    goal.yaw=(angle+turn*look*look)*180/Math.PI;
    goal.pitch=tour.next===1 ? -2 : -6;
    if(step===1 && ++tour.next===route.length){
      updateEntrance();
      if(nearbyEntrance===home)enterBuilding(home);
      if(!visit){cancel();notice(copy[edition].blocked);return;}
      tour.inside=[...walkMode.player.p];
      tour.elapsed=0;
      camera.yaw=goal.yaw=config.arrival.yaw+12;
      camera.pitch=goal.pitch=config.arrival.pitch;
    }
  }
  function mode(enabled){
    toggleSky(false);
    cancel();releaseMouseLook();
    document.body.classList.toggle('harbour-mode',enabled);
    ui.hidden=!enabled;$('atlasClose').hidden=enabled;
    if(enabled){
      window.scrollTo({top:0,behavior:'instant'});
      if(view==='cine'||view==='iso')bridgeView();
    }else{
      weather=null;
      if(!walkMode.player)setView('iso');
      syncPhotos();
    }
    resize();refresh();canvas.focus({preventScroll:true});
  }
  function clean(on){
    toggleSky(false);
    ui.classList.toggle('clean',on);
    $('revealHud').hidden=!on;
    if(on)$('revealHud').focus({preventScroll:true});
  }
  $('atlasClose').onclick=()=>mode(true);
  $('atlasOpen').onclick=()=>mode(false);
  $('backToBridge').onclick=bridgeView;
  $('findRooms').onclick=()=>revealBuildings.click();
  $('enlarge').onclick=()=>zoomBy(1.25);
  $('shrink').onclick=()=>zoomBy(.8);
  $('tour').onclick=guide;
  $('cross').onclick=()=>{
    cancel();
    if(walkMode.player)bridgeView();
    else if(beginWalk())notice(matchMedia('(any-pointer:coarse), (max-width:760px)').matches?copy[edition].touch:copy[edition].move);
    else notice(copy[edition].fail);
  };
  $('door').onclick=()=>{cancel();indoorButton.click();};
  $('focusMode').onclick=()=>clean(true);
  $('revealHud').onclick=()=>clean(false);
  $('still').onclick=()=>setPlay(!playing);
  $('lang').onclick=()=>showEdition({'zh-Hans':'zh-Hant','zh-Hant':'en',en:'zh-Hans'}[edition]);
  $('sound').onclick=async()=>{
    try {await audio.toggle();refresh();}
    catch {notice(copy[edition].fail);}
  };
  $('expand').hidden=!document.fullscreenEnabled;
  $('expand').onclick=async()=>{
    try {
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }catch {notice(copy[edition].fail);}
  };
  const cancelOnInput=e=>{
    if(ui.hidden)return;
    if(e.key==='Escape'&&skyOpen()){
      toggleSky(false,true);e.stopImmediatePropagation();return;
    }
    if(e.type==='keydown' && (dialog.open||!['Escape','Home','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD','KeyE','Equal','Minus'].includes(e.code)))return;
    if(e.key==='Escape'&&ui.classList.contains('clean')){
      clean(false);e.stopImmediatePropagation();return;
    }
    if(e.target===canvas||e.target.closest?.('#walkControls')||e.type==='keydown')cancel();
  };
  for(const event of ['pointerdown','wheel','keydown'])window.addEventListener(event,cancelOnInput,true);
  document.querySelector('.masthead-actions').prepend($('atlasClose'));
  const lang=params.get('lang');
  showEdition(Object.hasOwn(copy,lang)?lang:'zh-Hans');
  const controller={
    get immersive(){return !ui.hidden;},
    get skyOpen(){return this.immersive&&skyOpen();},
    get controlsHidden(){return this.immersive&&ui.classList.contains('clean');},
    get travelling(){return !!tour;},
    get weatherKey(){return this.immersive && weather?.key;},
    get pixelRatio(){return Math.min(phone?1.6:1.5,Math.max(1,Math.sqrt(2300000/(W*H))));},
    frame(dt){
      if(this.immersive){
        follow(dt);refresh();
        const rooms=$('findRooms');
        if(rooms.disabled!==revealBuildings.disabled)rooms.disabled=revealBuildings.disabled;
      }
      audio.update(weather||conditionStates.get(season),walkMode.player,!!visit,playing);
    }
  };
  if(params.get('atlas')!=='1'){
    mode(true);
    if(!initialView)bridgeView();
    camera={...goal};
  }else $('atlasClose').hidden=false;
  return controller;
})();
