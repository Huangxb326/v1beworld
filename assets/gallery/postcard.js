// Render from the visible frame only. The map never leaves the device.
function createPostcard(plan){
  const dialog=$('photoDialog'),card=$('photoCard'),link=$('photoDownload'),error=$('photoError');
  let resume=false,url=null,version=0;
  function release(){
    version++;
    if(url)URL.revokeObjectURL(url);
    url=null;
    link.removeAttribute('href');
  }
  function draw(){
    const w=canvas.width,h=canvas.height;
    const narrow=w/h<1.05;
    const unit=Math.min(w/1000,h/460);
    const pad=Math.round(26*unit),strip=Math.round((narrow?294:148)*unit);
    card.width=w+2*pad;
    card.height=h+pad+strip;
    const c=card.getContext('2d',{alpha:false});
    c.fillStyle='#faf5e8';
    c.fillRect(0,0,card.width,card.height);
    const bg=c.createRadialGradient(w*.49,h*.38,0,w*.49,h*.38,Math.max(w*.72,h*.8));
    bg.addColorStop(0,'#788981');
    bg.addColorStop(.65,'#293d43');
    bg.addColorStop(1,'#111c25');
    c.fillStyle=bg;
    c.fillRect(pad,pad,w,h);
    c.drawImage(canvas,pad,pad);
    c.translate(pad,pad+h);
    c.scale(unit,unit);
    const width=w/unit;
    function line(text,x,y,size,font,limit,colour,end=false){
      c.font='600 '+size+'px '+font;
      c.textAlign=end?'right':'left';
      c.fillStyle=colour;
      if(c.measureText(text).width>limit){
        size*=limit/c.measureText(text).width;
        c.font='600 '+size+'px '+font;
      }
      c.fillText(text,x,y,limit);
    }
    const condition=season?conditionCopy(season).label:'';
    const locale=[labels.region,condition].filter(Boolean).join('  ·  ');
    const serif='"Iowan Old Style", "Songti SC", "Noto Serif CJK SC", Georgia, serif';
    const mono='ui-monospace, "SF Mono", monospace';
    line(labels.name,0,narrow?79:62,narrow?68:46,serif,narrow?width:width*.59,'#162b31');
    line(locale,0,narrow?128:99,narrow?32:20,'system-ui,sans-serif',narrow?width:width*.55,'#80623b');
    const mark=new Path2D(document.querySelector('.film-wordmark path').getAttribute('d'));
    c.save();
    c.translate(narrow?0:width-194,narrow?163:32);
    c.strokeStyle='#a57a38';
    c.lineWidth=1.9;
    c.lineJoin='round';
    c.stroke(mark);
    line('VibeWorld',51,30,27,'"Avenir Next", system-ui, sans-serif',142,'#182d32');
    c.restore();
    line($('filmCoords').textContent,width,narrow?192:98,narrow?25:17,mono,width*.55,'#536567',true);
    const credits=['© OpenStreetMap contributors · ODbL · openstreetmap.org/copyright',
      plan.elevation,...(labels.credits||[]).map(item=>item.label)].filter(Boolean);
    const lines=narrow?[credits[0],credits.slice(1).join('  ·  ')]:[credits.join('  ·  ')];
    lines.forEach((text,k)=>line(text,0,narrow?234+k*33:130,narrow?22:13,'system-ui,sans-serif',width,'#65726d'));
    card.setAttribute('aria-label',[labels.name,locale].join(' · '));
  }
  function show(words){
    if(dialog.open||!shown)return;
    release();
    const token=version;
    resume=playing;
    setPlay(false);
    $('photoTitle').textContent=words.photo;
    $('photoClose').title=words.close;
    $('photoClose').setAttribute('aria-label',words.close);
    link.textContent=words.download;
    error.hidden=true;
    dialog.showModal();
    function failed(){
      error.hidden=false;
      error.textContent=words.failed;
    }
    try{
      draw();
      card.toBlob(blob=>{
        if(!dialog.open||token!==version)return;
        if(!blob){failed();return;}
        url=URL.createObjectURL(blob);
        link.download='VibeWorld – '+labels.name.replace(/[\\/:*?"<>|]/g,'-')+'.png';
        link.href=url;
      },'image/png');
    }catch(e){failed();}
  }
  $('photoClose').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{
    release();
    card.width=card.height=1;
    setPlay(resume);
    if(cinema.active)$('filmPhoto').focus({preventScroll:true});
  });
  return {show,get open(){return dialog.open;}};
}
