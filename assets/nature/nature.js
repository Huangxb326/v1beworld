/* Pocket City engine for natural places: real terrain drawn as one continuous shaded surface.
   SCENE  from terrain.py: a grid of heights, how much sun each point loses to higher ground, land cover, water (how far
          each point is from the shore, and the exact water shape in the cells the shoreline crosses), lines, plants, points
   CITY   the researched look: rock and ground colours by elevation, water, plants, seasons, labels
   Runs inside the render workers with the shared kit (projection, models, painter).

   How a frame is drawn: every cell of the grid is one small four-sided face with one flat colour, worked out once per
   season from its slope (flat ground or rock face), its height (rock beds), the sun and the cast shade. Faces are drawn
   from the far side of the plot to the near side, so nearer ground covers what is behind it; faces turned away from the
   viewer are skipped. Runs of faces with the same colour go to the canvas as one shape. Then the cut sides of the block,
   lines, plants, buildings and labels, each hidden where nearer high ground stands in front (hidden()). */
const PERSON_HEIGHT=1.72;
const M=SCENE.meta,BASE_CORNERS=SCENE.corners,NORTH=M.north,HALF=M.half,TR=CITY.terrain||{};
const HYDRO=M.hydrology, DROPS=HYDRO?.drops||[];
const RILLS=!!(HYDRO&&SCENE.lines?.stream?.length);
const GN=M.grid,GD=M.cell,VX=TR.exaggerate||1,ZMAX=(M.high-M.low)*VX,SLAB=Math.max(4,HALF*(TR.slab??.075));
let FIG_W=540,FIG_H=675,WOBBLE=0,UPX=1,pictureBook=true,washEnabled=true;
const rnd=s=>{const v=Math.sin(s*127.1+311.7)*43758.5453;return v-Math.floor(v)};
const PLANT_INK='#231e17',lineOf=(c,plant)=>mix(c,'#51465a',plant?.38:.53);

/* ---------- the grids ---------- */
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const ZH=(()=>{const u=new Uint16Array(bytes(SCENE.height).buffer),z=new Float32Array(u.length);for(let i=0;i<u.length;i++)z[i]=u[i]*.1*VX;return z})();   // metres above the lowest point
const RICE_CROP=SCENE.rice?bytes(SCENE.rice.crop):null;
const SHADE=bytes(SCENE.shadow),COVER=bytes(SCENE.cover),WD=bytes(SCENE.wd),LD=bytes(SCENE.ld),WFRAC=bytes(SCENE.wfrac);
const vAt=(x,y)=>{const i=Math.round((x+HALF)/GD),j=Math.round((y+HALF)/GD);return i<0||j<0||i>=GN||j>=GN?-1:j*GN+i};
// The drawn surface is finer than the samples: F faces across each sample cell, on a smooth curve through the real
// heights (Catmull-Rom). Nothing is added, the facets are only smaller. Open water stays dead level.
const F=Math.max(1,Math.min(3,TR.subdivide||2)),FN=(GN-1)*F+1,FD=GD/F;
const ZF=(()=>{
  const cr=(a,b,c,d,t)=>.5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t*t*t),cl=k=>k<0?0:k>GN-1?GN-1:k;
  const rows=new Float32Array(GN*FN),out=new Float32Array(FN*FN);
  for(let j=0;j<GN;j++)for(let fi=0;fi<FN;fi++){const i=Math.min(GN-2,(fi/F)|0),t=fi/F-i,o=j*GN;rows[j*FN+fi]=cr(ZH[o+cl(i-1)],ZH[o+i],ZH[o+i+1],ZH[o+cl(i+2)],t)}
  for(let fj=0;fj<FN;fj++){const j=Math.min(GN-2,(fj/F)|0),t=fj/F-j;for(let fi=0;fi<FN;fi++)out[fj*FN+fi]=Math.max(0,cr(rows[cl(j-1)*FN+fi],rows[j*FN+fi],rows[(j+1)*FN+fi],rows[cl(j+2)*FN+fi],t))}
  for(let cj=0;cj<GN-1;cj++)for(let ci=0;ci<GN-1;ci++)if(WFRAC[cj*(GN-1)+ci]===255){const a=cj*GN+ci,z=Math.min(ZH[a],ZH[a+1],ZH[a+GN],ZH[a+GN+1]);
    if(HYDRO&&Math.max(ZH[a],ZH[a+1],ZH[a+GN],ZH[a+GN+1])-z>.15)continue;
    for(let v=0;v<=F;v++)for(let u=0;u<=F;u++)out[(cj*F+v)*FN+ci*F+u]=z}
  return out})();
function heightAt(x,y){                                                       // the ground under any point
  const fx=Math.max(0,Math.min(FN-1.001,(x+HALF)/FD)),fy=Math.max(0,Math.min(FN-1.001,(y+HALF)/FD)),i=fx|0,j=fy|0,u=fx-i,v=fy-j,a=j*FN+i;
  return (ZF[a]*(1-u)+ZF[a+1]*u)*(1-v)+(ZF[a+FN]*(1-u)+ZF[a+FN+1]*u)*v;
}
// a value of one of the sample grids at any point between the samples (u, v in sample cells)
const bil=(A,u,v)=>{const i=Math.min(GN-2,u|0),j=Math.min(GN-2,v|0),s=u-i,t=v-j,a=j*GN+i;return (A[a]*(1-s)+A[a+1]*s)*(1-t)+(A[a+GN]*(1-s)+A[a+GN+1]*s)*t};
// how steep the ground is around each sample, from a gently smoothed copy of the heights: one face out of line does not
// flip a patch of cliff to "ground" colour
const SLOPE=(()=>{const b=new Float32Array(GN*GN),o=new Float32Array(GN*GN),cl=k=>k<0?0:k>GN-1?GN-1:k;
  for(let j=0;j<GN;j++)for(let i=0;i<GN;i++){let t=0;for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++)t+=ZH[cl(j+dj)*GN+cl(i+di)]*(di&&dj?1:di||dj?2:4);b[j*GN+i]=t/16}
  for(let j=0;j<GN;j++)for(let i=0;i<GN;i++)o[j*GN+i]=Math.hypot(b[j*GN+cl(i+1)]-b[j*GN+cl(i-1)],b[cl(j+1)*GN+i]-b[cl(j-1)*GN+i])/(2*GD);
  return o})();
const groundZ=heightAt;
// how much of something standing at (x, y, zb) is hidden by nearer, higher ground: the height above its foot of the
// lowest point the viewer can still see
let VUX=0,VUY=0,VTAN=1;
function hidden(x,y,zb){
  let h=0;const far=(ZMAX+(roofSurfaces.length?24:0)-zb)/VTAN;
  for(let s=GD*1.3;s<far;s+=GD){const v=vAt(x+VUX*s,y+VUY*s);if(v<0)break;const t=(buildingOcclusion?Math.max(ZH[v],roofsAtGround[v]):ZH[v])-zb-s*VTAN;if(t>h)h=t}
  return h;
}

let buildingOcclusion=false;
const roofsAtGround=new Float32Array(GN*GN);
// Some landscape packs contain the actual hand-built mesh in life.faces
// without a matching survey roof. The painter must still depth-clip tree crowns.
// Include elevated broad faces only, never ground decals, thin poles or walls.
function canopyRoofs(){
  if(SCENE.architecture?.length || !SCENE.life?.faces || !(SCENE.trees?.length||SCENE.buildings?.length))return SCENE.architecture||[];
  const triangles=[];
  for(const [,points] of SCENE.life.faces){
    const a=points[0];
    for(let k=1;k<points.length-1;k++){
      const b=points[k],c=points[k+1];
      const twiceArea=Math.abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]));
      if(twiceArea<1)continue;
      const height=(a[2]+b[2]+c[2])/3;
      if(height>heightAt((a[0]+b[0]+c[0])/3,(a[1]+b[1]+c[1])/3)+1.6)triangles.push([1,...a,...b,...c]);
    }
  }
  return triangles;
}
const roofSurfaces=canopyRoofs();
for(const [roof,ax,ay,az,bx,by,bz,cx,cy,cz] of roofSurfaces){
  if(!roof)continue;
  const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);if(Math.abs(det)<.001)continue;
  const cell=x=>(x+HALF)/GD;
  const x0=Math.max(0,Math.ceil(cell(Math.min(ax,bx,cx)))),x1=Math.min(GN-1,Math.floor(cell(Math.max(ax,bx,cx))));
  const y0=Math.max(0,Math.ceil(cell(Math.min(ay,by,cy)))),y1=Math.min(GN-1,Math.floor(cell(Math.max(ay,by,cy))));
  for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
    const x=i*GD-HALF-cx,y=j*GD-HALF-cy,a=((by-cy)*x+(cx-bx)*y)/det,b=((cy-ay)*x+(ax-cx)*y)/det;
    if(a>=0&&b>=0&&a+b<=1){const v=j*GN+i;roofsAtGround[v]=Math.max(roofsAtGround[v],a*az+b*bz+(1-a-b)*cz)}
  }
}
/* ---------- colours: numbers while they are mixed, a hex string only when they reach the canvas ---------- */
const hx=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
const mx=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const u8=v=>v<0?0:v>255?255:Math.round(v),pack=c=>u8(c[0])<<16|u8(c[1])<<8|u8(c[2]);
const CSS=new Map(),css=n=>{let s=CSS.get(n);if(!s){s='#'+(n+0x1000000).toString(16).slice(1);CSS.set(n,s)}return s};
const spread=cols=>cols.map((c,i)=>[M.low+(M.high-M.low)*i/(cols.length-1),hx(c)]);   // a plain list of colours runs from the lowest ground to the highest
const stopsOf=(v,fallback)=>!v?spread(fallback):typeof v[0]==='string'?spread(v):v.map(([e,c])=>[e,hx(c)]).sort((a,b)=>a[0]-b[0]);
function ramp(stops,e){
  if(e<=stops[0][0])return stops[0][1];
  for(let i=1;i<stops.length;i++)if(e<=stops[i][0]){const a=stops[i-1],b=stops[i];return mx(a[1],b[1],(e-a[0])/(b[0]-a[0]))}
  return stops[stops.length-1][1];
}
const ROCK=stopsOf(TR.rock||TR.walls,['#8a4a3a','#b25f3f','#cc7a4c','#dd9461','#e8ae7e']);
const GROUND=TR.ground||TR.tops?stopsOf(TR.ground||TR.tops):null;
const PALN={water:'#3f8f93',shallow:'#8fc3a6',deep:'#1f4f63',sand:'#ead7a6',scrub:'#9aa66a',grass:'#a9c97c',wood:'#6f9f58',scree:'#b9b2a6',rock:'#c9c1b4',glacier:'#eef4f6',
  wetland:'#9fbf8a',snow:'#f6f8fb',path:'#fff3d6',road:'#b9aeb2',paper:'#f6f3e9',label:'#2f3b36',shadow:'#3a2a52',light:'#fff1d8',...(CITY.palette||{})};
const CLASS=M.classes||[],TINT={wood:.85,scrub:.5,grass:.7,scree:.8,rock:.6,sand:.85,wetland:.6,glacier:1};
const BED=TR.bed||14,BAND=TR.banding??.14,STREAK=TR.streak??.16,STEEP=TR.steep||[.36,.9],DEPTH=TR.depth??.66;
// rock at a given height: the colour of that elevation, a little lighter or darker bed by bed
function rockAt(e){const c=ramp(ROCK,e),b=rnd(Math.floor(e/BED)*7.31+2.2)-.5;return mx(c,b>0?[255,236,214]:[66,40,46],Math.abs(b)*2*BAND)}
const groundAt=e=>GROUND?ramp(GROUND,e):mx(ramp(ROCK,e),hx(TR.groundTint||'#f6e6c8'),TR.groundMix??.5);

// A seamless sheet of small gouache marks. Both renderers lay the sheet in metres.
const LAWN_SPAN=12;
function paintTurf(){
  const size=512,tile=new OffscreenCanvas(size,size),g=tile.getContext('2d');
  let seed=9837;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  function stamp(x,y,draw){
    // Repeat marks that cross the tile edge, including its corners.
    const xs=[0],ys=[0];
    if(x<24)xs.push(size);if(x>size-24)xs.push(-size);
    if(y<24)ys.push(size);if(y>size-24)ys.push(-size);
    for(const ox of xs)for(const oy of ys){g.save();g.translate(x+ox,y+oy);draw();g.restore()}
  }
  for(let group=0;group<123;group++){
    const cx=random()*size,cy=random()*size,heading=random()*Math.PI*2;
    // Build each clump around a broken, low patch of undersward.
    const width=7+random()*12;
    stamp(cx,cy,()=>{
      g.rotate(heading);g.fillStyle='rgba(91,124,58,.21)';g.beginPath();
      g.moveTo(-width,-1);g.quadraticCurveTo(-width*.55,-5,-width*.25,-3);
      g.quadraticCurveTo(width*.25,-7,width*.56,-3);g.lineTo(width,-2);
      g.quadraticCurveTo(width*.65,2,1,3);g.quadraticCurveTo(-width*.65,5,-width,-1);g.fill();
    });
    const count=2+Math.floor(random()*7);
    for(let i=0;i<count;i++){
      const x=(cx+(random()-.5)*42+size)%size,y=(cy+(random()-.5)*34+size)%size;
      const angle=heading+(random()-.5)*1.3,length=4+random()*6.5;
      const tuft=i===0||random()<.18;
      const pigment=random()<.62?'rgba(56,103,49,.69)':'rgba(222,231,147,.82)';
      stamp(x,y,()=>{
        g.rotate(angle);g.fillStyle=pigment;
        for(let b=0;b<(tuft?3:1);b++){
          g.save();g.rotate((b-1)*.56);const h=length*(b===1?1:.72);
          g.beginPath();g.moveTo(0,0);g.quadraticCurveTo(-2.2,-h*.36,-1.1,-h);
          g.quadraticCurveTo(1.4,-h*.52,0,0);g.fill();g.restore()
        }
      });
    }
  }
  if(SCENE.railway){
    // Loose drifts of willow and maple litter beneath the autumn canopy.
    for(let patch=0;patch<29;patch++){
      const cx=random()*size,cy=random()*size,colour=['#a85d34','#bc8145','#d5aa59','#896848'][patch%4];
      for(let j=0;j<16;j++){
        const x=(cx+(random()-.5)*78+size)%size,y=(cy+(random()-.5)*59+size)%size;
        const angle=random()*6.28,length=3.2+random()*4.5;
        stamp(x,y,()=>{
          g.rotate(angle);g.fillStyle=colour;g.beginPath();g.moveTo(-length*.50,0);
          g.quadraticCurveTo(-length*.11,-length*.54,length*.57,0);
          g.quadraticCurveTo(length*.07,length*.32,-length*.50,0);g.fill();
        });
      }
    }
  }
  return tile;
}
const turfTile=TR.turf?paintTurf():null;

/* ---------- seasons ---------- */
const SEASONS=(CITY.seasons||[{id:'summer',label:'Summer'}]).concat((CITY.occasions||[]).map(o=>({...o,special:true})));
let SEASON={};const LOOKS=new Map();
// falls colours as settings only when a page sets them (palette fallsBody, fallsWhite, churn, or a season's falls); otherwise the shader keeps its constants
// A steep DEM step across two pools does not by itself establish a flow.
const FLOWING=!!(SCENE.spillways?.length||DROPS.length||TR.foamReach>0||TR.fallsDrop>0||TR.fallsPalette||
  (TR.fallsAt>0&&TR.fallsAt<2)||(HYDRO?['river','flow']:['river','stream','flow']).some(k=>SCENE.lines?.[k]?.length));
const FALLS_TINT=!!(CITY.palette&&(CITY.palette.fallsBody||CITY.palette.fallsWhite||CITY.palette.churn))||SEASONS.some(s=>s.falls);
function setGroundColours(){LOOKS.clear()}
function setSeason(id){
  const st=SEASONS.find(s=>s.id===id)||SEASONS[0];
  SEASON={...st};SEASON_ID=st.id;LOOKS.clear();
  // Some editions specify the colour of the key and fill instead of weights.
  for(const [field,role] of [['warm','lightColour'],['cool','shadowColour']]){
    if(/^#[0-9a-f]{6}$/i.test(st[field]))SEASON[role]=st[role]||st[field];
    SEASON[field]=Number.isFinite(+st[field])?+st[field]:0;
  }
  if(SEASON.night)SEASON.warm=Math.max(SEASON.warm,.66);
}
// light on a face: 1 = flat ground in full sun; the colour goes toward the light colour above that and toward shade below it
function lit(c,k,S){
  const sh=hx(S.shadowColour||PALN.shadow),q=Math.round(Math.max(0,Math.min(1.5,k))*14)/14;
  let o=q>=1?mx(c,hx(S.lightColour||PALN.light),Math.min(.3,(q-1)*.55)):mx(c,sh,(1-q)*(S.depth??DEPTH));
  if(S.warm){o=mx(o,q>.6?[255,150,82]:[92,56,108],S.warm*(q>.6?.22:.2))}
  if(S.cool)o=mx(o,[112,128,176],S.cool*.2);
  return o;
}
// the colour of every face at one level of detail (step = how many fine cells one face spans), for the current season
function look(step){
  let L=LOOKS.get(step);if(L)return L;
  const S=SEASON,Q=Math.ceil((FN-1)/step),col=new Uint32Array(Q*Q),snowAt=S.snow===true?-1e9:S.snowline??TR.snowline??1e9,cast=S.shade??TR.castShade??.85;
  const snow=hx(PALN.snow),shallow=hx(S.ice?'#eaf1f3':PALN.shallow),deep=hx(S.ice?'#d3e2e8':S.water||PALN.deep),mid=hx(S.ice?'#e0ebee':S.water||PALN.water),deepAt=TR.deepAt||30;
  const rip=TR.riparian,ripC=rip&&hx(rip.colour||'#8fa862'),ripR=rip&&(rip.reach||34),sl=Math.hypot(SUN[0],SUN[1])||1,sux=SUN[0]/sl,suy=SUN[1]/sl;
  for(let qj=0;qj<Q;qj++){const j0=qj*step,j1=Math.min(j0+step,FN-1);
    for(let qi=0;qi<Q;qi++){const i0=qi*step,i1=Math.min(i0+step,FN-1),a=j0*FN+i0,b=j0*FN+i1,c=j1*FN+i1,d=j1*FN+i0;
      const u=Math.min(GN-1.001,(i0+i1)/2/F),v=Math.min(GN-1.001,(j0+j1)/2/F),ci=u|0,cj=v|0,vb=Math.round(v)*GN+Math.round(u),wf=WFRAC[cj*(GN-1)+ci];
      const sh=bil(SHADE,u,v)/255*cast;
      if(wf===255||(step>F&&wf>=128)){                                       // open water: pale in the shallows, dark in the deep
        const t=Math.min(1,Math.max(0,bil(WD,u,v)/8-1.1)*GD/deepAt);col[qj*Q+qi]=pack(lit(t<.28?mx(shallow,mid,t/.28):mx(mid,deep,(t-.28)/.72),1-sh*.55,S));continue}
      const z00=ZF[a],z10=ZF[b],z11=ZF[c],z01=ZF[d],w=(i1-i0)*FD,h=(j1-j0)*FD;
      let nx=h*(z01-z10-z11+z00),ny=-w*(z11-z00+z01-z10),nz=2*w*h;const nl=Math.hypot(nx,ny,nz);nx/=nl;ny/=nl;nz/=nl;
      const g=bil(SLOPE,u,v),steep=Math.max(0,Math.min(1,(g-STEEP[0])/(STEEP[1]-STEEP[0]))),st=steep*steep*(3-2*steep),e=M.low+(z00+z10+z11+z01)/4/VX;
      let top=groundAt(e),rock=rockAt(e);
      const cls=CLASS[COVER[vb]];if(cls&&PALN[cls])top=mx(top,hx(PALN[cls]),TINT[cls]||.6);
      if(turfTile&&top[1]>top[2]+12){
        const x=u*GD,y=v*GD,wash=.5+.25*Math.sin(x*.42+Math.sin(y*.21))+.25*Math.cos(y*.32+x*.12);
        top=mx(top,[top[0]*.71,top[1]*.88,top[2]*.67],.25+.65*wash);
      }
      if(rip){const dist=bil(LD,u,v)/4*GD;if(dist<ripR)top=mx(top,ripC,(rip.mix??.6)*(1-dist/ripR))}   // green along the banks
      if(st>0&&STREAK){const tl=Math.hypot(nx,ny)||1,x=-HALF+u*GD,y=-HALF+v*GD,r=rnd(Math.floor((x*-ny+y*nx)/tl/(TR.streakWidth||9))*3.17+1.3);
        if(r>.55)rock=mx(rock,[58,36,44],(r-.55)/.45*STREAK)}               // dark streaks down the cliff faces
      if(TR.snowFaces){
        const frost=Math.max(0,Math.min(1,(e-snowAt+145)/290))*Math.max(0,Math.min(1,(nz-.34)/.35));
        top=mx(top,snow,frost);rock=mx(rock,snow,frost);
      }else if(e>=snowAt){top=snow;rock=mx(rock,snow,.4)}
      let base=mx(top,rock,st);
      if(RICE_CROP){
        const crop=bil(RICE_CROP,u,v)/255;
        const rice=S.id==='gold'?[237,187,58]:S.id==='water'?[131,179,169]:[123,170,59];
        base=mx(nz<.85?[111,112,68]:[157,174,84],rice,crop);
      }
      if(S.wet)base=mx(base,[86,92,124],.2);
      // light: the sun where it reaches, the open sky everywhere, and a little bounced back onto faces turned from the sun
      const direct=Math.max(0,nx*SUN[0]+ny*SUN[1]+nz*SUN[2])/SUN[2]*(1-sh),k=direct*.72+.28*(.45+.55*nz)+.17*Math.max(0,-(nx*sux+ny*suy))*(1-Math.min(1,direct));
      col[qj*Q+qi]=pack(lit(base,k,S));
    }}
  // the shoreline cells' own water shapes take the shallow colour, shaded like the cell
  L={Q,col,shore:pack(lit(shallow,1,S)),shoreDark:pack(lit(shallow,1-cast*.55,S))};LOOKS.set(step,L);return L;
}
// Bedding lines: on steep rock, the level where one bed meets the next is a line across the face (a contour at that
// height). Each is stored once per level of detail as [x0, y0, x1, y1, z, and the face's normal]; a frame only projects
// them, drops those on faces turned away and those hidden behind nearer ground, and strokes the rest in one go.
const BEDS=new Map();
function beds(step){
  let B=BEDS.get(step);if(B)return B;
  const out=[],Q=Math.ceil((FN-1)/step),g0=STEEP[0]+.3*(STEEP[1]-STEEP[0]);
  for(let qj=0;qj<Q;qj++){const j0=qj*step,j1=Math.min(j0+step,FN-1);
    for(let qi=0;qi<Q;qi++){const i0=qi*step,i1=Math.min(i0+step,FN-1),u=Math.min(GN-1.001,(i0+i1)/2/F),v=Math.min(GN-1.001,(j0+j1)/2/F);
      if(bil(SLOPE,u,v)<g0||WFRAC[(v|0)*(GN-1)+(u|0)]===255)continue;
      const P4=[[i0,j0],[i1,j0],[i1,j1],[i0,j1]].map(([i,j])=>[-HALF+i*FD,-HALF+j*FD,ZF[j*FN+i]]);
      const zs=P4.map(p=>p[2]),lo=Math.min(...zs),hi=Math.max(...zs),w=(i1-i0)*FD,h=(j1-j0)*FD;
      let nx=h*(zs[3]-zs[1]-zs[2]+zs[0]),ny=-w*(zs[2]-zs[0]+zs[3]-zs[1]),nz=2*w*h;const nl=Math.hypot(nx,ny,nz);nx/=nl;ny/=nl;nz/=nl;
      for(let k=Math.ceil((M.low+lo/VX)/BED);k<=Math.floor((M.low+hi/VX)/BED);k++){if(rnd(k*5.7+1.9)<.3)continue;   // some neighbouring beds read as one
        const zb=(k*BED-M.low)*VX,c=[];
        for(let e=0;e<4&&c.length<2;e++){const a=P4[e],b=P4[(e+1)%4];if((a[2]-zb)*(b[2]-zb)<0){const t=(zb-a[2])/(b[2]-a[2]);c.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])}}
        if(c.length===2)out.push(c[0][0],c[0][1],c[1][0],c[1][1],zb,nx,ny,nz)}
    }}
  B=Float32Array.from(out);BEDS.set(step,B);return B;
}
const PIECES=new Map();
for(const [cell,xy] of SCENE.shore||[]){const cj=Math.floor(cell/(GN-1)),ci=cell%(GN-1),a=cj*GN+ci;
  const z=Math.min(ZH[a],ZH[a+1],ZH[a+GN],ZH[a+GN+1]),o={z,xy:Float32Array.from(xy),dark:(SHADE[a]+SHADE[a+1]+SHADE[a+GN]+SHADE[a+GN+1])>510};
  const l=PIECES.get(cell);if(l)l.push(o);else PIECES.set(cell,[o])}

/* ---------- lines, plants, buildings, named points ---------- */
const LINES=[];
for(const cls of ['wash','stream','river','road','path','lift'])for(const pts of (SCENE.lines||{})[cls]||[]){
  const xs=[],ys=[],zs=[];                                                    // a sample every cell or so, lying on the ground
  for(let i=0;i<pts.length-1;i++){const [x0,y0]=pts[i],[x1,y1]=pts[i+1],n=Math.max(1,Math.ceil(Math.hypot(x1-x0,y1-y0)/(GD*.8)));
    for(let k=i?1:0;k<=n;k++){const x=x0+(x1-x0)*k/n,y=y0+(y1-y0)*k/n;xs.push(x);ys.push(y);zs.push(heightAt(x,y)+.4)}}
  LINES.push({cls,x:Float32Array.from(xs),y:Float32Array.from(ys),z:Float32Array.from(zs)})}
const PLANTS=CITY.plants||{};
const KIND={shrub:{h:1.6,r:1.5,cols:['#8c9a56','#7b8a4c','#9aa65f'],form:'dot'},wood:{h:14,r:3.6,cols:['#6f9a55','#5f8a4c','#7ea85f'],form:'round'},
  conifer:{h:18,r:3.2,cols:['#4f7a52','#456f4b','#5a8659'],form:'cone'}};
for(const [k,v] of Object.entries(PLANTS))KIND[k]={...(KIND[v.like||k]||KIND.wood),...v};
for(const k of Object.keys(KIND))KIND[k]={...KIND[k],name:k};
const TREES=(SCENE.trees||[]).filter((t,i)=>!PHONE||i%2===0).map(([x,y,kind,s],i)=>{const K=KIND[kind]||KIND.wood;
  return {x,y,z:heightAt(x,y),K,h:K.h*s,r:K.r*(.8+.2*s),c:K.cols[i%K.cols.length],i}});
/* ---------- trees and bushes, as in the Pocket City streets ---------- */
// The wood of a tree is the kit's forked skeleton (models.js makeTree). Its crown is the kit's scalloped leaf sprays
// (foliage.js makeSprays, copied below; thinned like the city's woods). Each spray is lit by its facing: four tones, a fine
// outline, a few leaf flicks. Bushes are small clumps of the same sprays on a low dome.
const softC=c=>({l:c,m:mix(c,'#887997',.18),d:mix(c,'#705f81',.33)}),dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const TREE_COLS=TR.treeColours||['#78a275','#9eb57c','#b3b777','#8eae76'];
TREES.forEach(t=>{if(t.K.form!=='round')return;t.style=t.K.style||3;t.base=t.z;const L=t.K.leaf||TREE_COLS;t.m=softC(L[t.i%L.length]);t.m2=softC(L[(t.i*7+3)%L.length])});
// Project the drawn crown centres along the same sunlight used to shade the terrain.
const canopyShade=(TREES.length||SCENE.life?.faces?.length||SCENE.margins?.rock?.length)&&typeof OffscreenCanvas!=='undefined'?(()=>{
  const size=PHONE?768:1536,canvas=new OffscreenCanvas(size,size),g=canvas.getContext('2d'),scale=size/(2*HALF);
  g.fillStyle='#fff';g.fillRect(0,0,size,size);
  g.setTransform(scale,0,0,scale,size/2,size/2);
  const dx=-SUN[0]/Math.max(.2,SUN[2]),dy=-SUN[1]/Math.max(.2,SUN[2]);
  // Bake shadows from the exported faces into the ground texture once. Use
  // the local slope to keep the footprint on the bank or hillside below.
  const ground=(x,y)=>heightAt(Math.max(-HALF,Math.min(HALF,x)),Math.max(-HALF,Math.min(HALF,y)));
  g.fillStyle='#505050';
  for(const [,polygon] of SCENE.life?.faces||[]){
    let tallest=0;
    g.beginPath();
    for(const [x,y,z] of polygon){
      const h=Math.max(0,z-ground(x,y));
      tallest=Math.max(tallest,h);
      const drop=Math.max(0,Math.min(h*1.55,z-ground(x+dx*h,y+dy*h)));
      g.lineTo(x+dx*drop,y+dy*drop);
    }
    if(tallest>.18&&tallest<HALF*.35){g.closePath();g.fill()}
  }
  for(const [x,y,r] of SCENE.margins?.rock||[]){
    const h=r*(.46+.52*rnd(x*.934+y*1.783+.25));
    const drop=Math.min(1.5*h,Math.max(0.,ground(x,y)+h-ground(x+dx*h,y+dy*h)));
    g.beginPath();g.fillStyle='#757575';
    g.ellipse(x+dx*drop*.72,y+dy*drop*.72,r*.92+drop*.17,r*.76,Math.atan2(dy,dx),0,2*Math.PI);
    g.fill();
  }
  for(const tree of TREES){
    const h=tree.h*.67;
    const drop=Math.max(0,Math.min(tree.h*1.4,tree.z+h-heightAt(tree.x+dx*h,tree.y+dy*h)));
    const x=tree.x+dx*drop,y=tree.y+dy*drop;
    const r=tree.K.form==='round'?tree.h*(TREE_FORM[tree.style]?.w||.3):tree.r||tree.h*.24;
    for(let k=0;k<6;k++){
      const angle=k*2.4+tree.i,span=r*(.49+.16*rnd(tree.i+k));
      g.fillStyle=k===0?'#aaa':'#909090';g.beginPath();
      g.ellipse(x+Math.cos(angle)*r*.43,y+Math.sin(angle)*r*.42,span*1.16,span,angle,0,2*Math.PI);g.fill();
    }
  }
  return canvas;
})():null;
const SPRAY_ALL=PHONE?24:43,SPRAY_N=Math.max(9,Math.min(SPRAY_ALL,Math.round(SPRAY_ALL*Math.min(1,110/Math.max(1,TREES.filter(t=>t.K.form==='round').length))))),SPRAY_K=Math.sqrt(SPRAY_ALL/SPRAY_N)*.97;
function sprayShape(seed,lobes){const outline=new Path2D(),accent=new Path2D(),points=[];
  for(let k=0;k<lobes*2;k++){const a=k*Math.PI/lobes,b=k%2?(.74+.14*rnd(seed+k*97)):(.98+.13*rnd(seed+k));points.push([Math.cos(a)*b,Math.sin(a)*b])}
  const last=points.at(-1),first=points[0];outline.moveTo((last[0]+first[0])/2,(last[1]+first[1])/2);
  for(let k=0;k<points.length;k++){const u=points[k],v=points[(k+1)%points.length];outline.quadraticCurveTo(...u,(u[0]+v[0])/2,(u[1]+v[1])/2)}
  outline.closePath();
  for(let j=0;j<(PHONE?2:4);j++){const x=(rnd(seed+j*7)-.5)*1.2,y=(rnd(seed+j*21)-.5)*1.05,dx=(j%2?1:-1)*.22;
    accent.moveTo(x,y);accent.quadraticCurveTo(x+dx*.18,y-.19,x+dx,y-.18);accent.quadraticCurveTo(x+dx*.87,y-.01,x,y);accent.closePath()}
  return {outline,accent,points}}
function natSprays(tr){                                            // kit foliage.js makeSprays (tr.base = the ground under the tree)
  const fm=TREE_FORM[tr.style]||TREE_FORM[3],H=tr.h,count=SPRAY_ALL,sprays=[];
  const seed=tr.i*172.3+4.2, width=H*fm.w;
  for(let sample=0;sample<SPRAY_N;sample++){
    const i=Math.floor(sample*(count/SPRAY_N));
    const v=(i+.5)/count*2-1,a=i*2.39996323+rnd(seed)*6.28+(rnd(seed+i*9)-.5)*.33;
    const n=norm([Math.cos(a)*Math.sqrt(1-v*v),Math.sin(a)*Math.sqrt(1-v*v),v]);
    const girth=width*(.80+.11*rnd(seed+i*13))*(1+(fm.vase||0)*(v-.1));
    const c=[tr.x+n[0]*girth+width*.07*v,tr.y+n[1]*girth,tr.base+H*(.672+.248*v)];
    const r=width*(PHONE?.39:.295)*(.88+.21*rnd(seed+i+.7)),ry=H*(PHONE?.111:.087)*(.92+.14*rnd(seed+i+.5));
    const sh=sprayShape(seed+i,tr.style===3?7:tr.style===4?11:9);
    sprays.push({c,n,r:r*SPRAY_K,ry:ry*SPRAY_K,outline:sh.outline,accent:sh.accent,tilt:(rnd(seed+i*4)-.5)*.57,j:rnd(seed+i*23.2),k:rnd(seed+i*18.1)});
  }
  return sprays;
}
const BUSH_SHAPES=Array.from({length:8},(_,k)=>sprayShape(k*31.7+3.3,9).outline);   // unit spray outlines for the batched bushes
/* ---------- who stands where: bushes keep off trails, and hand-built things in front of a person hide it ---------- */
// distance from a point to the nearest mapped path and road centreline (metres; 1e9 when none is near)
function pathNear(){const cell=8,G=new Map(),add=(k,pts)=>{for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];
    for(let gx=Math.floor(Math.min(a[0],b[0])/cell)-1;gx<=Math.floor(Math.max(a[0],b[0])/cell)+1;gx++)for(let gy=Math.floor(Math.min(a[1],b[1])/cell)-1;gy<=Math.floor(Math.max(a[1],b[1])/cell)+1;gy++){
      const key=gx*100003+gy;let l=G.get(key);if(!l)G.set(key,l=[]);l.push([k,a,b])}}};
  for(const q of SCENE.lines?.path||[])add(0,q);for(const q of SCENE.lines?.road||[])add(1,q);
  return (x,y)=>{const out=[1e9,1e9],l=G.get(Math.floor(x/cell)*100003+Math.floor(y/cell));
    if(l)for(const [k,a,b] of l){const ex=b[0]-a[0],ey=b[1]-a[1],L=ex*ex+ey*ey||1e-9,t=Math.max(0,Math.min(1,((x-a[0])*ex+(y-a[1])*ey)/L)),d=Math.hypot(x-a[0]-t*ex,y-a[1]-t*ey);if(d<out[k])out[k]=d}
    return out}}
// the faces of add-ons and surveyed buildings, on a 4 m grid, for hiding the part of a person behind them
const OCC=(()=>{const F=[];
  const addFace=p=>{if(p.length<3)return;let nx=0,ny=0,nz=0;
    for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];nx+=(a[1]-b[1])*(a[2]+b[2]);ny+=(a[2]-b[2])*(a[0]+b[0]);nz+=(a[0]-b[0])*(a[1]+b[1])}
    const nl=Math.hypot(nx,ny,nz);if(nl<1e-9)return;const n=[nx/nl,ny/nl,nz/nl],m=n.map(Math.abs),ax=m[0]>m[1]?(m[0]>m[2]?0:2):(m[1]>m[2]?1:2);
    let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9,z1=-1e9;for(const q of p){x0=Math.min(x0,q[0]);x1=Math.max(x1,q[0]);y0=Math.min(y0,q[1]);y1=Math.max(y1,q[1]);z1=Math.max(z1,q[2])}
    F.push({p,n,c:n[0]*p[0][0]+n[1]*p[0][1]+n[2]*p[0][2],ax,x0,x1,y0,y1,z1,seen:0})};
  for(const [,p] of SCENE.life?.faces||[])addFace(p);
  if(!SCENE.life)for(const [,...v] of (SCENE.facades?SCENE.facades.roofs.concat(SCENE.facades.walls):SCENE.architecture)||[])if(v.length>=9)addFace([[v[0],v[1],v[2]],[v[3],v[4],v[5]],[v[6],v[7],v[8]]]);
  if(!F.length)return null;
  const cell=4,G=new Map();
  F.forEach((f,i)=>{for(let gx=Math.floor(f.x0/cell);gx<=Math.floor(f.x1/cell);gx++)for(let gy=Math.floor(f.y0/cell);gy<=Math.floor(f.y1/cell);gy++){const key=gx*100003+gy;let l=G.get(key);if(!l)G.set(key,l=[]);l.push(i)}});
  return {F,G,cell,stamp:0}})();
function inFace(q,f){const a=f.ax===0?1:0,b=f.ax===2?1:2,p=f.p;let inside=false;
  for(let i=0,j=p.length-1;i<p.length;j=i++){const yi=p[i][b],yj=p[j][b];if((yi>q[b])!==(yj>q[b])&&q[a]<(p[j][a]-p[i][a])*(q[b]-yi)/(yj-yi)+p[i][a])inside=!inside}
  return inside}
// the faces in front of a person standing at (x, y, z), h tall. spine and legs are points on the body (legs: the thighs,
// knees, shins and feet of a seated person). A face is in front of a point when the point lies on the far side of its
// plane and the face covers it on screen (the sight line toward the viewer meets the face). Each face found says which
// part it hides: the legs layer is cut by the whole outline; the upper body only up to the height where the spine comes
// out on the near side of the plane, so a far-side diner shows above the table top and their legs under it go.
function occluders(x,y,z,h,spine,legs){if(!OCC)return null;const {F,G,cell}=OCC,st=++OCC.stamp,out=[],R=10,V=CAM_V;
  let zmin=z;for(const q of legs)zmin=Math.min(zmin,q[2]);
  const front=(f,nv,sg,pts)=>{const n=f.n;for(const q of pts){const dq=n[0]*q[0]+n[1]*q[1]+n[2]*q[2]-f.c;if(dq*sg>-.02)continue;const t=-dq/nv;
    if(inFace([q[0]+t*V[0],q[1]+t*V[1],q[2]+t*V[2]],f))return true}return false};
  for(let gx=Math.floor((x-R)/cell);gx<=Math.floor((x+R)/cell);gx++)for(let gy=Math.floor((y-R)/cell);gy<=Math.floor((y+R)/cell);gy++){const l=G.get(gx*100003+gy);if(!l)continue;
    for(const i of l){const f=F[i];if(f.seen===st)continue;f.seen=st;if(f.z1<zmin+.05)continue;
      const n=f.n,nv=n[0]*V[0]+n[1]*V[1]+n[2]*V[2];if(Math.abs(nv)<1e-6)continue;const sg=nv>0?1:-1;
      const upper=front(f,nv,sg,spine),lower=legs.length>0&&front(f,nv,sg,legs);if(!upper&&!lower)continue;
      const d0=(n[0]*x+n[1]*y+n[2]*z-f.c)*sg+.03,k=n[2]*sg;let s0=0,s1=h;
      if(Math.abs(k)<1e-6){if(d0>=0)s1=-1}else if(k>0)s1=Math.min(h,-d0/k);else s0=Math.max(0,-d0/k);
      if(s1-s0<.02){s0=0;s1=h}
      out.push({f,s0,s1,full:s0<=0&&s1>=h,upper,lower})}}
  return out}
// points on a person's body for occluders(): the spine, and for a seated figure (hip at z+.08, see person()) the thighs,
// knees, shins and feet reaching forward along face
function bodyPoints(x,y,z,h,face,seated){const L=Math.hypot(face?.[0]??1,face?.[1]??0)||1,dx=(face?.[0]??1)/L,dy=(face?.[1]??0)/L,spine=[],legs=[];
  const at=(o,f,r,hz)=>o.push([x+dx*f-dy*r,y+dy*f+dx*r,z+hz]);
  if(seated){for(const hz of [.1,.3,.55,.8])at(spine,.03,0,hz);for(const r of [-.11,.11]){at(legs,.19,r,.05);at(legs,.38,r,.02);at(legs,.375,r,-.18);at(legs,.37,r,-.37)}}
  else for(const s of [.03,.2,.4,.6,.8,.95])at(spine,0,0,s*h);
  return {spine,legs}}
// paths and roads as a distance field (metres to the nearest centreline, per texel): the shader draws a crisp edge at
// any zoom, where a stroked raster went soft and stepped in a close view
const ROUTE_DMAX=Math.max(2,(TR.pathWidth||0)/2)+1;
function pathDistanceField(res,scale){const D=new Float32Array(res*res*2).fill(ROUTE_DMAX),dm=ROUTE_DMAX;
  for(const [k,kind] of [[0,'path'],[1,'road']])for(const pts of SCENE.lines?.[kind]||[])for(let i=1;i<pts.length;i++){
    const A=pts[i-1],B=pts[i],len=Math.hypot(B[0]-A[0],B[1]-A[1]),n=Math.max(1,Math.ceil(len/2));
    for(let j=0;j<n;j++){const a=[A[0]+(B[0]-A[0])*j/n,A[1]+(B[1]-A[1])*j/n],b=[A[0]+(B[0]-A[0])*(j+1)/n,A[1]+(B[1]-A[1])*(j+1)/n];
      const ex=b[0]-a[0],ey=b[1]-a[1],L=ex*ex+ey*ey||1e-9;
      const x0=Math.max(0,Math.floor((Math.min(a[0],b[0])-dm)*scale+res/2)),x1=Math.min(res-1,Math.ceil((Math.max(a[0],b[0])+dm)*scale+res/2));
      const y0=Math.max(0,Math.floor((Math.min(a[1],b[1])-dm)*scale+res/2)),y1=Math.min(res-1,Math.ceil((Math.max(a[1],b[1])+dm)*scale+res/2));
      for(let ty=y0;ty<=y1;ty++){const wy=(ty+.5-res/2)/scale;for(let tx=x0;tx<=x1;tx++){const wx=(tx+.5-res/2)/scale;
        const t=Math.max(0,Math.min(1,((wx-a[0])*ex+(wy-a[1])*ey)/L)),d=Math.hypot(wx-a[0]-t*ex,wy-a[1]-t*ey),o=(ty*res+tx)*2+k;if(d<D[o])D[o]=d}}}}
  const out=new Uint8Array(res*res*2);   // R: path, G: road (an RG8 texture)
  for(let i=0;i<res*res*2;i++)out[i]=Math.round(Math.min(1,D[i]/dm)*255);
  return out}
// Narrow streams are pigments on the depth-tested terrain. Store distance
// to the centre and direction, in map space, once per plot. This also stops
// water from floating above a ravine when the camera is tilted.
function streamField(res){
  const scale=res/(2*HALF),out=new Uint8Array(res*res*4);
  const range=Math.max(2.6,1.75/scale);
  for(const points of SCENE.lines.stream)for(let i=1;i<points.length;i++){
    const [x,y]=points[i-1],[u,v]=points[i],dx=u-x,dy=v-y;
    const len=Math.hypot(dx,dy);if(len<.001)continue;
    const n=Math.max(1,Math.ceil(len/Math.max(4.,range*2)));
    for(let j=0;j<n;j++){
      const a=x+j*dx/n,b=y+j*dy/n;
      const x0=Math.max(0,Math.floor((Math.min(a,a+dx/n)+HALF-range)*scale));
      const y0=Math.max(0,Math.floor((Math.min(b,b+dy/n)+HALF-range)*scale));
      const x1=Math.min(res-1,Math.ceil((Math.max(a,a+dx/n)+HALF+range)*scale));
      const y1=Math.min(res-1,Math.ceil((Math.max(b,b+dy/n)+HALF+range)*scale));
      for(let row=y0;row<=y1;row++)for(let col=x0;col<=x1;col++){
        const px=(col+.5)/scale-HALF-x,py=(row+.5)/scale-HALF-y;
        const t=Math.min(1,Math.max(0,(px*dx+py*dy)/(len*len)));
        const value=Math.round(255*(1-Math.hypot(px-t*dx,py-t*dy)/range));
        const o=(row*res+col)*4;
        if(value>out[o]){
          out[o]=value;out[o+1]=Math.round(127.5*(1+dx/len));out[o+2]=Math.round(127.5*(1+dy/len));
          out[o+3]=Math.round(255*Math.min(1,.42+Math.min(i-1+t,points.length-i-t)*len/6));
        }
      }
    }
  }
  return {pixels:out,range};
}
let OFF_PERSON=null,PERSON_PART=0;   // PERSON_PART: 0 the whole figure, 1 only a seated figure's legs, 2 all but the legs
const BUILDINGS=(SCENE.buildings||[]).map(r=>{let x=0,y=0;for(const p of r){x+=p[0];y+=p[1]}x/=r.length;y/=r.length;
  return {ring:r,x,y,z:Math.min(...r.map(p=>heightAt(p[0],p[1]))),h:CITY.buildingHeight||4}
}).filter(building=>{
  // Suppress a generic roof where a detailed structure already occupies
  // the footprint. Keep other nearby buildings as context.
  if(!SCENE.life?.faces?.length||SCENE.architecture?.length)return true;
  const {ring,x,y,z}=building;
  const samples=[[x,y],...ring.map(([a,b])=>[(x+a)*.5,(y+b)*.5])];
  return !samples.some(([a,b])=>roofsAtGround[vAt(a,b)]>z+1);
});
const LABELS=CITY.labels||{},SHOWN=new Set(LABELS.kinds||['peak','viewpoint','hut','waterfall','place','arch']);
const POINTS=(SCENE.points||[]).filter(p=>SHOWN.has(p.kind)&&!(LABELS.hide||[]).includes(p.name)&&!(p.id&&(LABELS.hide||[]).includes('node/'+p.id))&&(p.name||!LABELS.named))
  .map(p=>({...p,text:(p.id&&(LABELS.rename||{})['node/'+p.id])??(LABELS.rename||{})[p.name]??p.name})).concat((LABELS.extra||[]).map(p=>({...p,text:p.name}))).map(p=>({...p,z:heightAt(p.x,p.y)}));
const RIPPLES=[];
{ const want=WD.some(v=>v>0)?(PHONE?260:620):0;
  for(let i=0;i<60000&&RIPPLES.length<want;i++){const x=(rnd(i*2.41+.33)-.5)*2*HALF,y=(rnd(i*4.71+1.5)-.5)*2*HALF,v=vAt(x,y);
    if(v>=0&&WD[v]>=14)RIPPLES.push({x,y,z:ZH[v],len:HALF*(.004+rnd(i+6)*.011),ph:rnd(i+.21)*6.28,k:rnd(74+i)})} }

/* ---------- clouds ---------- */
// Cache a small painting for each cloud. The density field joins the rising heads and
// evaporating margins into a single mass. Its texture travels with it across the plot.
const cloudPaintings=new Map();
function cloudPainting(index,light,shade){
  const key=[index,light,shade].join('|');
  if(cloudPaintings.has(key))return cloudPaintings.get(key);
  const w=256,h=112,cv=new OffscreenCanvas(w,h),g=cv.getContext('2d');
  const im=g.createImageData(w,h),pixels=im.data,bright=hx(light),dark=hx(shade);
  const seed=index*107+.7,noiseGrid=Float32Array.from({length:4096},(_,i)=>rnd(seed+i*2.371));
  function noise(x,y){
    const ix=Math.floor(x),iy=Math.floor(y);
    let a=x-ix,b=y-iy;a*=a*(3-2*a);b*=b*(3-2*b);
    const at=(dx,dy)=>noiseGrid[((iy+dy)&63)*64+((ix+dx)&63)];
    return (at(0,0)*(1-a)+at(1,0)*a)*(1-b)+(at(0,1)*(1-a)+at(1,1)*a)*b;
  }
  const heads=[],peak=(rnd(seed+1)-.5)*.7;
  for(let i=0;i<9;i++){
    const x=(i-4)*.19,volume=Math.exp(-4.2*(x-peak)**2);
    heads.push([x,.66-.21*volume+.065*(rnd(seed+i*3.1)-.5),
      .14+.15*rnd(seed+i*4.1)+.11*volume,.062+.11*volume+.10*rnd(seed+i*1.7)]);
  }
  const clamp=x=>Math.max(0,Math.min(1,x));
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=(i+.5)/w*2.8-1.4,y=(j+.5)/h;
    const grain=noise(x*32+16,y*35+4),wash=noise(x*6+8,y*7);
    const xx=x+.10*(wash-.5)+.035*(grain-.5),yy=y+.12*(noise(x*9+3,y*9)-.5)+.034*(grain-.5);
    let density=-5,lightFace=0;
    for(const [cx,cy,rx,ry] of heads){
      const dx=(xx-cx)/rx,dy=(yy-cy)/ry,d=1-dx*dx-dy*dy;
      if(d>density){density=d;lightFace=clamp(.52-.34*dy-.16*dx);}
    }
    const alpha=clamp((density+.34+(.6*wash-.3))/.88);
    if(alpha<=0)continue;
    const tone=clamp(.18+.70*lightFace+.24*(wash-.5)+.20*(.56-y));
    const off=(j*w+i)*4;
    for(let c=0;c<3;c++)pixels[off+c]=dark[c]+(bright[c]-dark[c])*tone;
    pixels[off+3]=Math.round(255*alpha*alpha*(3-2*alpha)*(.83+.15*lightFace));
  }
  g.putImageData(im,0,0);cloudPaintings.set(key,cv);return cv;
}
function cloudsAt(t){const C=SEASON.clouds??CITY.clouds;if(!C)return [];const n=Math.max(1,Math.round((C.count||4)*(PHONE?.7:1))),out=[],span=HALF*3,w=C.wind||[1,.4],wl=Math.hypot(w[0],w[1])||1,ux=w[0]/wl,uy=w[1]/wl,sp=C.speed??6;
  for(let i=0;i<n;i++){const r=(C.size||70)*(.45+1.05*rnd(i*3.1+.4)),s=((rnd(i*1.7+.2)*span+t*sp*(.8+.4*rnd(i+.9)))%span)-span/2,o=(rnd(i*5.3+.7)-.5)*HALF*1.7;
    out.push({x:ux*s-uy*o,y:uy*s+ux*o,z:ZMAX+(C.height??45)*(.45+1.1*rnd(i+2.2))+30*rnd(i+5.7),r,i,ux,uy,w:r*(C.width??.13),a:Math.max(0,Math.min(1,(span/2-Math.abs(s))/(HALF*.3)))})}
  return out}
/* ---------- the ground on the graphics card ---------- */
// One mesh for the whole plot, coloured pixel by pixel like an inked illustration: a few flat bands of light, rock beds
// with their lines, streaks and cracks, a crisp shoreline with a pale rim, stipple on open ground. A second pass inks
// every place where nearer ground stands in front of farther ground (a jump in depth), the block's edges and its outline.
// Where WebGL2 is missing (or self.NATURE_GL === false) the canvas faces below draw the ground instead.
function placeVisitors(zg,SDF){
  // Visitors (CITY.visitors): a crowd along the rim at each viewpoint (standing, sitting at the edge, taking photos,
  // strolling), a railing at the main one, walkers on the trails near the viewpoints, rafts and kayaks going downstream
  // on the river's centreline, tents at camps. All placed once; a frame only moves them by the clock.
  const VIS={people:[],walkers:[],boats:[],tents:[],rail:null,pad:null},VC=CITY.visitors;
  if(VC){const U=x=>Math.min(GN-1.001,Math.max(0,(x+HALF)/GD)),slp=(x,y)=>bil(SLOPE,U(x),U(y)),sdf=(x,y)=>bil(SDF,U(x),U(y));
    const RK=STEEP[0]+.5*(STEEP[1]-STEEP[0]),flat=(x,y)=>Math.abs(x)<HALF-2&&Math.abs(y)<HALF-2&&slp(x,y)<RK*.85&&sdf(x,y)<-3;
    const drop=(x,y)=>{let best=null,bd=99;for(let k=0;k<16;k++){const a=k*Math.PI/8,cx=Math.cos(a),cy=Math.sin(a);for(const d of [2,4,6,9,12,16])if(slp(x+cx*d,y+cy*d)>RK){if(d<bd){bd=d;best=[cx,cy,d]}break}}return best};
    const SH=['#e4572e','#f3a712','#2e86ab','#f7f3ea','#a23b72','#3bb273','#ef8354','#1f2041','#e9c46a','#5fa8d3','#d62828','#ffffff'],TRS=['#3d405b','#2b2d42','#8d6e63','#e0d6c3','#4a6fa5','#6b705c'],
      SK=['#f1c27d','#e0ac69','#c68642','#8d5524','#ffdbac'],HAT=['#f5f0e1','#d8b26e','#2e86ab','#e4572e'];
    const dress=k=>({c:SH[Math.floor(rnd(k)*SH.length)],t:TRS[Math.floor(rnd(k+.3)*TRS.length)],s:SK[Math.floor(rnd(k+.6)*SK.length)],hat:rnd(k+.9)<.35?HAT[Math.floor(rnd(k+1.2)*HAT.length)]:null,h:PERSON_HEIGHT});
    const VPS=(SCENE.points||[]).filter(q=>q.kind==='viewpoint'),VV=VC.viewpoints||{},cut=PHONE?.55:1;
    VPS.forEach((q,qi)=>{const cfg=VV[q.name]||VV['*'];if(!cfg)return;const n=Math.round((cfg.crowd||20)*cut),reach=cfg.reach||80;let placed=0;
      for(let t=0;t<n*30&&placed<n;t++){const k=qi*977+t*1.618,a=rnd(k)*6.283,dd=reach*Math.pow(rnd(k+.5),1.4),x=q.x+Math.cos(a)*dd,y=q.y+Math.sin(a)*dd;if(slp(x,y)>=RK*.85)continue;
        if(!flat(x,y))continue;const dr=drop(x,y);if(!(dr?rnd(k+.7)<(dr[2]<=6?.95:.45):rnd(k+.7)<.04))continue;
        const g=1+Math.floor(rnd(k+1.1)**1.6*4);
        for(let m=0;m<g&&placed<n;m++){const px=x+(m?(rnd(k+m*3.1)-.5)*2.4:0),py=y+(m?(rnd(k+m*5.7)-.5)*2.4:0);if(!flat(px,py))continue;
          const d2=drop(px,py),r=rnd(k+m*7.3),kind=d2&&d2[2]<=4&&r<.25?'sit':d2&&d2[2]<=9&&r<.6?'photo':(!d2||d2[2]>9)&&r<.55?'stroll':'stand';
          const face=d2?[d2[0],d2[1]]:[Math.cos(a),Math.sin(a)],o={x:px,y:py,z:zg(px,py),kind,face,ph:rnd(k+m)*6.283,...dress(k+m*11.3)};
          if(kind==='stroll'){const b=rnd(k+m*2.2)*6.283,L=5+10*rnd(k+m*4.4);o.x1=px+Math.cos(b)*L;o.y1=py+Math.sin(b)*L;if(!flat(o.x1,o.y1))o.kind='stand';o.v=.9+.4*rnd(k+m)}
          VIS.people.push(o);placed++}}
      if(cfg.rail&&!VIS.rail){const pts=[];let ox=q.x,oy=q.y,od=1e9;   // the railing: along the very edge, either side of the standing ground nearest the viewpoint
        for(let gy=-40;gy<=40;gy+=2)for(let gx=-40;gx<=40;gx+=2){const x=q.x+gx,y=q.y+gy,d=gx*gx+gy*gy;if(d<od&&flat(x,y)){od=d;ox=x;oy=y}}
        for(let gy=-cfg.rail;gy<=cfg.rail;gy+=1.5)for(let gx=-cfg.rail;gx<=cfg.rail;gx+=1.5){const x=ox+gx,y=oy+gy;if(gx*gx+gy*gy>cfg.rail*cfg.rail||!flat(x,y))continue;const dr=drop(x,y);if(dr&&dr[2]<=4)pts.push([x,y,dr[0],dr[1]])}
        if(pts.length>6){let mx=0,my=0;for(const p of pts){mx+=p[2];my+=p[3]}const ml=Math.hypot(mx,my)||1;mx/=ml;my/=ml;const tx=-my,ty=mx;
          pts.sort((a,b)=>(a[0]*tx+a[1]*ty)-(b[0]*tx+b[1]*ty));const line=[];
          for(let i=0;i<pts.length;i++){let sx=0,sy=0,c=0;for(let j=Math.max(0,i-3);j<=Math.min(pts.length-1,i+3);j++){sx+=pts[j][0];sy+=pts[j][1];c++}line.push([sx/c,sy/c])}
          const R=[line[0]];for(const p of line){const l=R[R.length-1];if(Math.hypot(p[0]-l[0],p[1]-l[1])>=2.2)R.push(p)}
          VIS.inland=(x,y,margin=.95)=>{
            const along=x*tx+y*ty,first=R[0],last=R.at(-1);
            if(along<first[0]*tx+first[1]*ty-5||along>last[0]*tx+last[1]*ty+5)return [x,y];
            let i=1;while(i<R.length-1 && R[i][0]*tx+R[i][1]*ty<along)i++;
            const a=R[i-1],b=R[i],vx=b[0]-a[0],vy=b[1]-a[1];
            const u=Math.max(0,Math.min(1,(along-a[0]*tx-a[1]*ty)/(vx*tx+vy*ty||1)));
            const distance=(x-a[0]-u*vx)*mx+(y-a[1]-u*vy)*my;
            const correction=Math.max(0,distance+margin);
            return [x-mx*correction,y-my*correction];
          };
          VIS.rail=R.map(p=>[p[0],p[1],zg(p[0],p[1])]);VIS.pad=R.map(p=>[p[0]-mx*.6,p[1]-my*.6]).concat(R.slice().reverse().map(p=>[p[0]-mx*5,p[1]-my*5])).map(p=>[p[0],p[1],zg(p[0],p[1])])}}});
    if(VIS.inland){
      // Spread the crowd over the apron instead of pinning every displaced visitor to the rail.
      VIS.people.forEach((o,i)=>{
        const margin=1+3.1*rnd(i+3.8);[o.x,o.y]=VIS.inland(o.x,o.y,margin);
        o.z=zg(o.x,o.y);if(o.kind==='sit')o.kind='stand';
        if(o.kind==='stroll')[o.x1,o.y1]=VIS.inland(o.x1,o.y1,margin);
      });
    }
    if(SCENE.life){
      SCENE.life.guests.forEach(([x,y,z,kind,fx,fy],i)=>{
        VIS.people.push({...dress(i*3.27+1),x,y,z,fixedZ:true,kind,face:[fx,fy],ph:i,terrace:CITY.life==='hut'});
      });
      const buildings=(SCENE.laneObstacles||[]).map(ring=>({ring,
        xmin:Math.min(...ring.map(p=>p[0])),xmax:Math.max(...ring.map(p=>p[0])),
        ymin:Math.min(...ring.map(p=>p[1])),ymax:Math.max(...ring.map(p=>p[1]))}));
      function nearHouse(x,y){
        return buildings.some(({ring,xmin,xmax,ymin,ymax})=>{
          if(x<xmin-.85||x>xmax+.85||y<ymin-.85||y>ymax+.85)return false;
          let inside=false;
          for(let i=1;i<ring.length;i++){
            const [ax,ay]=ring[i-1],[bx,by]=ring[i],dx=bx-ax,dy=by-ay;
            const u=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
            if(Math.hypot(x-ax-u*dx,y-ay-u*dy)<.85)return true;
            if((ay>y)!==(by>y)&&x<ax+(y-ay)*dx/dy)inside=!inside;
          }
          return inside;
        });
      }
      for(const [li,l] of LINES.entries()){
        if(l.cls!=='path'||l.x.length<2)continue;
        const cum=[0];
        for(let i=1;i<l.x.length;i++)cum.push(cum[i-1]+Math.hypot(l.x[i]-l.x[i-1],l.y[i]-l.y[i-1]));
        const total=cum.at(-1);
        if(total<20)continue;
        if(CITY.life==='hut'&&l.x.some((x,i)=>{
          const u=.755*x+.656*l.y[i],v=-.656*x+.755*l.y[i];
          return u>-19&&u<10&&v>-16&&v<-7;
        }))continue;
        // A mapped path can run across a cliff on a real stair or boardwalk that
        // is absent from the height model. Route ordinary walkers only where the
        // rendered ground supports their full stride, including their lane offset.
        const routeAt=(distance,i)=>{
          const u=(distance-cum[i-1])/(cum[i]-cum[i-1]||1);
          return [l.x[i-1]+(l.x[i]-l.x[i-1])*u,l.y[i-1]+(l.y[i]-l.y[i-1])*u];
        };
        function supported(x,y){
          const z=zg(x,y);
          if(nearHouse(x,y)||sdf(x,y)>-.95||Math.max(Math.abs(x),Math.abs(y))>HALF-1.2)return false;
          for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[.71,.71],[-.71,.71],[.71,-.71],[-.71,-.71]]){
            if(Math.abs(zg(x+dx*1.12,y+dy*1.12)-z)>(CITY.life==='furong'?.235:.35))return false;
          }
          return true;
        }
        let segment=1,begin=null;
        const countSamples=Math.ceil(total/.48);
        for(let j=0;j<=countSamples+1;j++){
          const distance=Math.min(total,total*j/countSamples);
          while(segment<cum.length-1&&cum[segment]<distance)segment++;
          const [x,y]=routeAt(distance,segment);
          const good=j<=countSamples&&supported(x,y);
          if(good&&begin===null)begin=distance;
          if(good||begin===null)continue;
          const start=begin+.9,length=distance-start-1.45;
          begin=null;
          if(length<7)continue;
          const count=CITY.life==='tea'?Math.floor(length/60):Math.ceil(length/(PHONE?17:11));
          for(let i=0;i<count;i++){
            const seed=li*109+i*7+Math.floor(start);
            VIS.walkers.push({...dress(seed+.24),l,cum,s0:start,len:length,u:(i+.45)/count+(li%2),
              side:(i%2?-.22:.22),v:.76+.19*rnd(seed+.22),ph:rnd(seed+.41)*6.28,
              winterQuiet:i%4!==0,pack:CITY.life==='hut'});
          }
        }
      }
      if(CITY.life==='yulong'){
        const p=SCENE.lines.flow[0],c=[0];
        for(let i=1;i<p.length;i++)c.push(c[i-1]+Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]));
        for(let i=0;i<9;i++)VIS.boats.push({kind:'bamboo',f:{p,c},u:(i+.72)/9,v:1.12,lat:Math.sin(i*2.31)*3.8,ph:i*.78});
      }
      if(SCENE.ferryRoute)VIS.boats.push({kind:'ferry',ph:0});
    }
    // walkers: on trails, only the stretches near a viewpoint; each walks there and back
    const TC=VC.trail;if(TC)LINES.filter(l=>l.cls==='path').forEach((l,li)=>{const n=l.x.length,cum=[0];for(let i=1;i<n;i++)cum.push(cum[i-1]+Math.hypot(l.x[i]-l.x[i-1],l.y[i]-l.y[i-1]));
      let a=-1,b=-1,best=0,cs=-1;for(let i=0;i<=n;i++){const near=i<n&&VPS.some(q=>Math.hypot(l.x[i]-q.x,l.y[i]-q.y)<(TC.near||150));if(near&&cs<0)cs=i;if(!near&&cs>=0){if(cum[i-1]-cum[cs]>best){best=cum[i-1]-cum[cs];a=cs;b=i-1}cs=-1}}
      if(best<8)return;const cnt=Math.max(1,Math.round(best/100*(TC.per100m||8)*cut));
      for(let k=0;k<cnt;k++){const kk=li*311+k*7.7;VIS.walkers.push({l,cum,s0:cum[a],len:best,u:rnd(kk)*2,v:1.1+.4*rnd(kk+.2),side:(rnd(kk+.4)-.5)*1.4,ph:rnd(kk+.6)*6.283,...dress(kk+3.3)})}});
    // boats on the river: rafts and kayaks spread along the centreline, carried downstream
    // sea boats: each route in city.json visitors.sea is a polyline in plot metres, crossed by count boats
    if(VC.sea)VC.sea.forEach((r,ri)=>{const p=r.path,c=[0];for(let i=1;i<p.length;i++)c.push(c[i-1]+Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]));
      for(let k=0;k<(r.count||1);k++)VIS.boats.push({kind:r.kind,f:{p,c},u:(k+.3+.4*rnd(ri*7.1+k))/(r.count||1),v:r.speed||2,lat:(rnd(ri*3.3+k*1.7)-.5)*(r.spread||10),ph:rnd(ri+k*.37)*6.283,
        c:(r.colours||['#2f6db5'])[k%(r.colours||[0]).length],crew:Array.from({length:r.crew??4},(_,i)=>dress(ri*17+k*7+i*2.3))})});
    const RV=VC.river;if(RV&&SCENE.lines?.flow?.length){const FLL=((SCENE.lines||{}).flow||[]).map(l=>{const c=[0];for(let i=1;i<l.length;i++)c.push(c[i-1]+Math.hypot(l[i][0]-l[i-1][0],l[i][1]-l[i-1][1]));return {p:l,c}});
      const raw=FLL.sort((a,b)=>b.c[b.c.length-1]-a.c[a.c.length-1])[0],L0=raw.c[raw.c.length-1],tr=[];
      for(let sv=0;sv<=L0;sv+=6){let i=1;while(i<raw.c.length-1&&raw.c[i]<sv)i++;const a=raw.p[i-1],b=raw.p[i],u=(sv-raw.c[i-1])/((raw.c[i]-raw.c[i-1])||1);let x=a[0]+(b[0]-a[0])*u,y=a[1]+(b[1]-a[1])*u,bx=x,by=y,bw=-1e9;
        for(let r=0;r<=60;r+=4)for(let k=0;k<(r?16:1);k++){const qx=x+Math.cos(k*Math.PI/8)*r,qy=y+Math.sin(k*Math.PI/8)*r,w=sdf(qx,qy)-r*.08;if(w>bw){bw=w;bx=qx;by=qy}}tr.push([bx,by])}
      for(let r=0;r<4;r++)for(let i=1;i<tr.length-1;i++)tr[i]=[(tr[i-1][0]+2*tr[i][0]+tr[i+1][0])/4,(tr[i-1][1]+2*tr[i][1]+tr[i+1][1])/4];
      const tc=[0];for(let i=1;i<tr.length;i++)tc.push(tc[i-1]+Math.hypot(tr[i][0]-tr[i-1][0],tr[i][1]-tr[i-1][1]));const main={p:tr,c:tc};
      for(let k=0;k<(RV.rafts||0);k++)VIS.boats.push({kind:'raft',f:main,u:(k+.42)/RV.rafts,v:2.28,lat:(rnd(k+.5)-.5)*10,ph:rnd(k+.7)*6.283});
      for(let k=0;k<(RV.kayaks||0);k++)VIS.boats.push({kind:'kayak',f:main,u:rnd(k*5.1+.3),v:1.1+.4*rnd(k+.2),lat:(rnd(k+.9)-.5)*26,ph:rnd(k+.4)*6.283,...dress(k+9.9),c:['#e63946','#f4a261','#ffd60a','#2a9d8f','#e76f51'][k%5]})}
    // tents at camps: on the nearest flat sand, a kayak or two pulled up on the shore
    for(const [name,cfg] of Object.entries(VC.camps||{})){const q=(SCENE.points||[]).find(r=>r.name===name);if(!q)continue;let placed=0;
      for(let t=0;t<400&&placed<(cfg.tents||3);t++){const a=rnd(t*1.3+.2)*6.283,dd=35*Math.sqrt(rnd(t*2.9+.1)),x=q.x+Math.cos(a)*dd,y=q.y+Math.sin(a)*dd;
        if(slp(x,y)>.25||sdf(x,y)>-4||sdf(x,y)<-18||VIS.tents.some(o=>Math.hypot(o.x-x,o.y-y)<4.5))continue;VIS.tents.push({x,y,z:zg(x,y),r:1.5+.4*rnd(t),c:['#e76f51','#2a9d8f','#e9c46a','#457b9d'][placed%4],kind:'tent',a:rnd(t+.4)*6.283});placed++}
      for(let t=0,k=0;t<600&&k<(cfg.kayaks||2);t++){const a=rnd(t*3.7+.6)*6.283,dd=40*Math.sqrt(rnd(t*1.9+.8)),x=q.x+Math.cos(a)*dd,y=q.y+Math.sin(a)*dd,sd=sdf(x,y);if(sd<-2.5||sd>-.5)continue;
        const e=1.5,gx=sdf(x+e,y)-sdf(x-e,y),gy=sdf(x,y+e)-sdf(x,y-e),gl=Math.hypot(gx,gy)||1;VIS.tents.push({x,y,z:zg(x,y),kind:'kayak',fx:-gy/gl,fy:gx/gl,c:['#ffd60a','#e63946'][k%2]});k++}}}
  return VIS;
}
function emitBuildingSurfaces(triangle,simpleTea=false){
    if(SCENE.life){
      const openings=CITY.life==='porec'?new Set(['#546e70','#4e6964','#4c666c','#77523c'].map(c=>SCENE.life.colours.indexOf(c))):null;
      const corners=[[0,0],[1,0],[1,1],[0,1]];
      if(SCENE.tea)emitTeaRows(triangle,simpleTea);
      for(const [material,p] of SCENE.life.faces){
        const a=p[0],b=p[1],c=p[2],u=b.map((x,i)=>x-a[i]),v=c.map((x,i)=>x-a[i]);
        const normal=norm([u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]);
        const framed=p.length===4&&openings?.has(material);
        for(let i=1;i<p.length-1;i++)triangle([a,p[i],p[i+1]],20+material,normal,framed?[corners[0],corners[i],corners[i+1]]:null);
      }
      return;
    }
    const surfaces=SCENE.facades?SCENE.facades.roofs.concat(SCENE.facades.walls):SCENE.architecture;
    for(const [roof,...coords] of surfaces){
      const a=coords.slice(0,3),b=coords.slice(3,6),c=coords.slice(6);
      const pts=[a,b,c],ab=b.map((v,i)=>v-a[i]),ac=c.map((v,i)=>v-a[i]);
      let n=norm([ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]]);
      if(roof?n[2]<0:(Math.abs(n[0])>Math.abs(n[1])?n[0]:n[1])<0)n=n.map(v=>-v);
      triangle(pts,roof,n);
      if(!roof)continue;
      for(const dim of [0,1])for(const sign of [-1,1]){
        const edge=sign*HALF,cut=[];
        pts.forEach((p,i)=>{const q=pts[(i+1)%3];if((p[dim]<edge)===(q[dim]<edge))return;
          const f=(edge-p[dim])/(q[dim]-p[dim]);cut.push(p.map((v,k)=>v+(q[k]-v)*f))});
        if(cut.length!==2)continue;
        const [p,q]=cut,steps=Math.max(1,Math.ceil(Math.hypot(p[0]-q[0],p[1]-q[1])/FD));
        let prev=p;
        for(let k=1;k<=steps;k++){
          const next=p.map((v,j)=>v+(q[j]-v)*k/steps);
          const foot=v=>[v[0],v[1],Math.min(v[2],heightAt(v[0],v[1])-.06)];
          triangle([prev,next,foot(next)],2,[1,0,0]);triangle([prev,foot(next),foot(prev)],2,[1,0,0]);
          prev=next;
        }
      }
    }
    // These rectangles are holes in the wall mesh. Their reveals and fittings
    // extend in the local outward direction of that particular facade.
    for(const [x,y,sill,ux,uy,sign,w,h,door,shutters] of SCENE.facades?.openings||[]){
      const point=([u,v,d])=>[x+ux*u-uy*d*sign,y+uy*u+ux*d*sign,sill+v];
      function panel(vertices,material){
        const p=vertices.map(point);
        triangle([p[0],p[1],p[2]],material,[0,0,1]);triangle([p[0],p[2],p[3]],material,[0,0,1]);
      }
      function block(l,b,r,t,front,back,mat){
        panel([[l,b,front],[r,b,front],[r,t,front],[l,t,front]],mat);
        for(const [u,v,U,V] of [[l,b,r,b],[r,b,r,t],[r,t,l,t],[l,t,l,b]])
          panel([[u,v,front],[U,V,front],[U,V,back],[u,v,back]],mat);
      }
      const l=-w/2,r=w/2,inset=-.17;
      for(const [u,v,U,V] of [[l,0,r,0],[r,0,r,h],[r,h,l,h],[l,h,l,0]])
        panel([[u,v,0],[U,V,0],[U,V,inset],[u,v,inset]],5);
      panel([[l,0,inset],[r,0,inset],[r,h,inset],[l,h,inset]],door?7:4);
      block(l-.095,-.075,r+.095,.015,.14,-.12,3);
      block(l-.085,h-.024,r+.085,h+.10,.085,-.025,3);
      for(const side of [l,r]){
        block(side-.037,.012,side+.037,h,-.09,inset,6);
        if(shutters){
          const a=side<0?l-w*.41:r+.055,b=side<0?l-.055:r+w*.41;
          block(a,.04,b,h-.035,.066,.01,8);
          for(const v of [.21,h-.25])block(a+.02,v,b-.02,v+.045,.081,.066,10);
        }
      }
      if(door){
        for(const v of [.26,1.03,1.85])block(l+.11,v,r-.11,v+.065,-.11,inset,7);
        block(r-.18,.96,r-.06,1.005,-.052,inset,10);
      }else{
        block(-.028,.012,.028,h,-.11,inset,6);
        block(l,h*.64,r,h*.64+.048,-.095,inset,6);
      }
    }
}
// Each flight has its own axis. A level landing joins the full-width ends at a
// bend; neighboring treads therefore never twist through one another.
function buildStairs(ground){
  const stairs=[],half=.57,lerp=(a,b,t)=>a+(b-a)*t;
  for(const route of SCENE.lines?.steps||[]){
    const knots=route.points.filter((p,i,all)=>!i||Math.hypot(p[0]-all[i-1][0],p[1]-all[i-1][1])>.01);
    if(knots.length<2)continue;
    const legs=knots.slice(1).map(([x,y],i)=>{
      const [ax,ay]=knots[i],dx=x-ax,dy=y-ay,len=Math.hypot(dx,dy);
      return {dx:dx/len,dy:dy/len,len};
    });
    const joint=knots.map(([x,y],i)=>{
      const a=legs[Math.max(0,i-1)],b=legs[Math.min(i,legs.length-1)];
      const cos=Math.max(-.995,Math.min(1,a.dx*b.dx+a.dy*b.dy));
      const trim=i&&i<legs.length?Math.min(.44*Math.min(a.len,b.len),.14+half*Math.sqrt((1-cos)/(1+cos))):0;
      return {x,y,trim,z:ground(x,y)+.13};
    });
    const rock=CITY.visitors?.rockTour?.stepsStart;
    const isRock=rock&&Math.hypot(rock[0]-knots[0][0],rock[1]-knots[0][1])<.25;
    function at(i,d,side=0){
      const a=joint[i],l=legs[i];
      return [a.x+d*l.dx-side*l.dy,a.y+d*l.dy+side*l.dx];
    }
    const heights=joint.map(a=>a.z);
    for(const [i,l] of legs.entries()){
      l.start=joint[i].trim;l.end=l.len-joint[i+1].trim;
      // Clearance across both edges also accounts for the survey's coarse
      // resolution relative to an individual step.
      let lift=0;
      for(let j=0,n=Math.ceil(l.len/.35);j<=n;j++){
        const u=j/n,d=lerp(l.start,l.end,u);
        for(const side of [-half,0,half])lift=Math.max(lift,ground(...at(i,d,side))+.10-lerp(joint[i].z,joint[i+1].z,u));
      }
      heights[i]=Math.max(heights[i],joint[i].z+lift);
      heights[i+1]=Math.max(heights[i+1],joint[i+1].z+lift);
    }
    if(isRock)for(let i=1;i<heights.length;i++)heights[i]=Math.max(heights[i],heights[i-1]);
    const weights=legs.map((l,i)=>(l.end-l.start)*.52+Math.abs(heights[i+1]-heights[i])*.8);
    const total=weights.reduce((a,b)=>a+b,0);
    const count=Math.max(legs.length,route.count||Math.round(legs.reduce((sum,l)=>sum+l.len,0)/.34));
    const quotas=weights.map(w=>w/(total||1)*(count-legs.length));
    const nums=quotas.map(q=>1+Math.floor(q));
    const order=quotas.map((q,i)=>[q-Math.floor(q),i]).sort((a,b)=>b[0]-a[0]);
    const extra=count-nums.reduce((a,b)=>a+b,0);
    for(let i=0;i<extra;i++)nums[order[i][1]]++;
    const faces=[],stops=[];
    const face=(v,mat)=>faces.push({v,mat});
    const withZ=(xy,z)=>[...xy,z];
    function beam(a,b,r){
      const vx=b[0]-a[0],vy=b[1]-a[1],vz=b[2]-a[2],xy=Math.hypot(vx,vy),len=Math.hypot(xy,vz);
      if(len<.001)return;
      const u=xy?[vy/xy,-vx/xy,0]:[1,0,0];
      const v=[-vz*u[1]/len,vz*u[0]/len,(vx*u[1]-vy*u[0])/len];
      const ring=p=>[[1,1],[-1,1],[-1,-1],[1,-1]].map(([s,t])=>p.map((x,k)=>x+r*(s*u[k]+t*v[k])));
      const A=ring(a),B=ring(b);face(A,14);face(B,14);
      for(let k=0;k<4;k++)face([A[k],A[(k+1)%4],B[(k+1)%4],B[k]],14);
    }
    function tread(i,d){const p=at(i,d);return {x:p[0],y:p[1],dx:legs[i].dx,dy:legs[i].dy}}
    for(let i=0;i<legs.length;i++){
      const l=legs[i],za=heights[i],zb=heights[i+1],width=l.end-l.start,n=nums[i];
      const edge=(d,s,z)=>withZ(at(i,d,s*half),z);
      function deck(d,z){return [edge(d,-1,z),edge(d,1,z)]}
      for(let j=0;j<n;j++){
        const a=l.start+width*j/n,b=l.start+width*(j+1)/n;
        const z=lerp(za,zb,(j+.5)/n),A=deck(a,z),B=deck(b,z);
        face([A[0],B[0],B[1],A[1]],11);
        const prev=j?lerp(za,zb,(j-.5)/n):za;
        if(Math.abs(z-prev)>.001)face([A[0],A[1],...deck(a,prev).reverse()],12);
        for(const side of [0,1]){
          const p=A[side],q=B[side],base=v=>[v[0],v[1],Math.min(v[2]-.13,ground(v[0],v[1])-.09)];
          face([p,q,base(q),base(p)],13);
        }
        if(j===n-1&&Math.abs(z-zb)>.001)face([B[0],B[1],...deck(b,zb).reverse()],12);
        const c=tread(i,(a+b)/2);stops.push({...c,z});
      }
      const pa=edge(l.start,1,za+.95),pb=edge(l.end,1,zb+.95);
      if(route.handrail){
        beam(pa,pb,.025);
        const posts=Math.max(1,Math.ceil(width/1.4));
        for(let j=0;j<=posts;j++){
          const u=j/posts,d=lerp(l.start,l.end,u),k=Math.min(n-1,Math.floor(u*n));
          beam(edge(d,1,lerp(za,zb,(k+.5)/n)),edge(d,1,lerp(za,zb,u)+.95),.021);
        }
      }
      if(i<legs.length-1){
        const corner=joint[i+1],next=legs[i+1],d=corner.trim;
        const A=deck(l.end,zb),B=[-1,1].map(s=>withZ(at(i+1,d,s*half),zb));
        const join=(s)=>[corner.x-s*half*(l.dy+next.dy)/Math.max(.005,1+l.dx*next.dx+l.dy*next.dy),
          corner.y+s*half*(l.dx+next.dx)/Math.max(.005,1+l.dx*next.dx+l.dy*next.dy),zb];
        // Outer corner is bevelled. The inner corner follows the intersection of the two edges.
        const sign=l.dx*next.dy-l.dy*next.dx>0?1:-1;
        const mid=join(sign),same=sign===1?1:0,other=1-same;
        if(Math.hypot(mid[0]-corner.x,mid[1]-corner.y)>Math.hypot(d,half)+.02){mid[0]=corner.x;mid[1]=corner.y}
        const center=[corner.x,corner.y,zb],ring=[A[other],B[other],B[same],mid,A[same]];
        for(let k=0;k<ring.length;k++){
          const a=ring[k],b=ring[(k+1)%ring.length];face([center,a,b],11);
          if(k!==1&&k!==4)face([a,b,[b[0],b[1],Math.min(zb-.13,ground(b[0],b[1])-.09)],[a[0],a[1],Math.min(zb-.13,ground(a[0],a[1])-.09)]],13);
        }
        if(route.handrail){
          const chain=same===1?[A[1],mid,B[1]]:[A[1],B[1]];
          for(let k=1;k<chain.length;k++)beam(withZ(chain[k-1].slice(0,2),zb+.95),withZ(chain[k].slice(0,2),zb+.95),.025);
        }
        stops.push({x:corner.x,y:corner.y,z:zb,dx:next.dx,dy:next.dy});
      }
    }
    // The landing route and the feet use these exact deck centres and elevations.
    stairs.push({start:knots[0],faces,stops});
  }
  return stairs;
}

const NG=(()=>{
  if(self.NATURE_GL===false||typeof OffscreenCanvas!=='function')return null;
  let cv,gl;try{cv=new OffscreenCanvas(8,8);gl=cv.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:true,stencil:false,preserveDrawingBuffer:false})}catch(e){return null}
  if(!gl)return null;
  // the shore as a signed distance at every sample (metres, + in the water): the grid's own distances, made exact near
  // the water with the mapped shoreline; and the level of the nearest water, so the water stops at the foot of a cliff
  const N2=GN*GN,SDF=new Float32Array(N2),WL=new Float32Array(N2).fill(-1e4),best=new Float32Array(N2).fill(1e9);
  for(let v=0;v<N2;v++)SDF[v]=WD[v]>0?(WD[v]/8-.5)*GD:-(LD[v]/4-.5)*GD;
  const C=GN-1;
  for(const [cell,ps] of PIECES){const cj=Math.floor(cell/C),ci=cell%C,x0=-HALF+ci*GD,y0=-HALF+cj*GD,E=.08,segs=[];   // shore points are rounded to 10 cm
    for(const p of ps){const xy=p.xy,n=xy.length/2;for(let k=0;k<n;k++){const ax=xy[2*k],ay=xy[2*k+1],bx=xy[(2*k+2)%(2*n)],by=xy[(2*k+3)%(2*n)];
      const onEdge=(Math.abs(ax-x0)<E&&Math.abs(bx-x0)<E)||(Math.abs(ax-x0-GD)<E&&Math.abs(bx-x0-GD)<E)||(Math.abs(ay-y0)<E&&Math.abs(by-y0)<E)||(Math.abs(ay-y0-GD)<E&&Math.abs(by-y0-GD)<E);
      if(!onEdge)segs.push(ax,ay,bx,by)}}
    for(let j=Math.max(0,cj-6);j<=Math.min(GN-1,cj+7);j++)for(let i=Math.max(0,ci-6);i<=Math.min(GN-1,ci+7);i++){const px=-HALF+i*GD,py=-HALF+j*GD,v=j*GN+i;
      for(let s=0;s<segs.length;s+=4){const ax=segs[s],ay=segs[s+1],dx=segs[s+2]-ax,dy=segs[s+3]-ay,l2=dx*dx+dy*dy||1e-9,t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/l2)),d=Math.hypot(px-ax-dx*t,py-ay-dy*t);if(d<best[v])best[v]=d}}}
  for(let v=0;v<N2;v++)if(best[v]<1e9)SDF[v]=(WD[v]>0?1:-1)*best[v];
  {const t=Float32Array.from(SDF);for(let j=1;j<GN-1;j++)for(let i=1;i<GN-1;i++){const v=j*GN+i;   // one light smoothing pass: no scallops in the bands
    SDF[v]=(4*t[v]+2*(t[v-1]+t[v+1]+t[v-GN]+t[v+GN])+t[v-GN-1]+t[v-GN+1]+t[v+GN-1]+t[v+GN+1])/16}}
  {let q=[];for(let v=0;v<N2;v++)if(WD[v]>0){WL[v]=ZH[v];q.push(v)}
    for(let r=0;r<(TR.waterSmooth||0);r++){const t=Float32Array.from(WL);for(const v of q){const i=v%GN,j=(v-i)/GN;let s=0,c=0;   // a rough measured surface (rapids) made smooth
      for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++){const a=i+di,b=j+dj;if(a<0||b<0||a>=GN||b>=GN)continue;const w=b*GN+a;if(WD[w]>0){s+=t[w];c++}}WL[v]=s/c}}
    for(let r=0;r<8&&q.length;r++){const nq=[];for(const v of q){const i=v%GN,j=(v-i)/GN;
      for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){const a=i+di,b=j+dj;if(a<0||b<0||a>=GN||b>=GN)continue;const w=b*GN+a;if(WL[w]>-1e3)continue;WL[w]=WL[v];nq.push(w)}}q=nq}}
  // the mesh: the fine grid, two triangles a cell; then the four cut sides of the block
  const NV=FN*FN,P=new Float32Array(NV*3),NRM=new Float32Array(NV*2),ATT=new Float32Array(NV*4),COV=new Uint8Array(NV*4),ZG=Float32Array.from(ZF);
  // Near the water the ground is reshaped so its height above the water is proportional to the distance from the mapped
  // shore (+ in the water): on every triangle the waterline and the shoreline are then the same straight segment, so the
  // water's edge is smooth instead of following triangle edges. Out to SR metres; beyond that the real ground returns.
  // the water level at a fine vertex: smooth between samples (a falls is a slope, not stairs), the nearest one at the edge
  const wlv=(u,w)=>{const i=u|0,j=w|0,a=j*GN+i;if(WL[a]>-1e3&&WL[a+1]>-1e3&&WL[a+GN]>-1e3&&WL[a+GN+1]>-1e3)return bil(WL,u,w);
    let l=WL[Math.round(w)*GN+Math.round(u)];if(l<-1e3)for(const [p,q] of [[i,j],[i+1,j],[i,j+1],[i+1,j+1]])if(WL[q*GN+p]>-1e3){l=WL[q*GN+p];break}return l};
  {const SR=TR.shoreReach??(HYDRO?Math.min(7*GD,10):14),G=TR.shoreSlope??.6;
    for(let fj=0;fj<FN;fj++)for(let fi=0;fi<FN;fi++){const u=Math.min(GN-1.001,fi/F),w=Math.min(GN-1.001,fj/F),sd=bil(SDF,u,w);if(sd<-SR)continue;
      const l=wlv(u,w);if(l<-1e3)continue;
      const v=fj*FN+fi,zt=l-Math.max(-SR,Math.min(3/G,sd))*G;
      if(sd>=0){ZG[v]=zt;continue}
      if(HYDRO&&TR.shoreSlope==null){
        // Keep the recovered bank. The old lower bound (level + G*SR)
        // vanished at SR and could make a raised wall around a flat lake.
        const dist=-sd,t=Math.min(1,dist/SR),blend=t*t*(3-2*t);
        const rise=Math.max(.035,Math.min(G,(ZG[v]-l)/Math.max(GD,dist)));
        ZG[v]=l+dist*rise+(ZG[v]-l-dist*rise)*blend;
        continue;
      }
      const q=Math.max(0,Math.min(1,(-sd-SR*.5)/(SR*.5))),t=q*q*(3-2*q);ZG[v]=Math.max(l+.2,zt+(Math.max(ZG[v],zt)-zt)*t)}}
  // only big shadows: a hummock's own small patch of shade on open ground is left out
  const SHB=(()=>{let m=new Uint8Array(N2);for(let v=0;v<N2;v++)m[v]=SHADE[v]>127?1:0;const pass=(src,keep)=>{const o=new Uint8Array(N2);for(let j=0;j<GN;j++)for(let i=0;i<GN;i++){let r=keep;
      for(let dj=-1;dj<=1&&r===keep;dj++)for(let di=-1;di<=1;di++){const a=Math.min(GN-1,Math.max(0,i+di)),b=Math.min(GN-1,Math.max(0,j+dj));if(src[b*GN+a]!==keep){r=1-keep;break}}o[j*GN+i]=r}return o};
    for(let r=0;r<2;r++)m=pass(m,1);for(let r=0;r<3;r++)m=pass(m,0);let f=Float32Array.from(m);
    for(let r=0;r<2;r++){const g=new Float32Array(N2);for(let j=0;j<GN;j++)for(let i=0;i<GN;i++){let t=0;for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++)t+=f[Math.min(GN-1,Math.max(0,j+dj))*GN+Math.min(GN-1,Math.max(0,i+di))];g[j*GN+i]=t/9}f=g}
    const o=new Uint8Array(N2);for(let v=0;v<N2;v++)o[v]=SHADE[v]*Math.min(1,f[v]*1.6);return o})();
  for(let fj=0;fj<FN;fj++)for(let fi=0;fi<FN;fi++){const v=fj*FN+fi,x=-HALF+fi*FD,y=-HALF+fj*FD,z=ZG[v],u=Math.min(GN-1.001,fi/F),w=Math.min(GN-1.001,fj/F);
    P[3*v]=x;P[3*v+1]=y;P[3*v+2]=z;
    const zx=(ZG[fj*FN+Math.min(FN-1,fi+1)]-ZG[fj*FN+Math.max(0,fi-1)])/((Math.min(FN-1,fi+1)-Math.max(0,fi-1))*FD),zy=(ZG[Math.min(FN-1,fj+1)*FN+fi]-ZG[Math.max(0,fj-1)*FN+fi])/((Math.min(FN-1,fj+1)-Math.max(0,fj-1))*FD),nl=Math.hypot(zx,zy,1);
    NRM[2*v]=-zx/nl;NRM[2*v+1]=-zy/nl;
    const wl=bil(WL,u,w),WLV=wl;ATT[4*v]=bil(SHB,u,w)/255;ATT[4*v+1]=bil(SLOPE,u,w);ATT[4*v+2]=bil(SDF,u,w);ATT[4*v+3]=wl>-1e3?z-wl:1e4;
    const cls=CLASS[COVER[Math.round(w)*GN+Math.round(u)]];if(cls&&PALN[cls]){const c=hx(PALN[cls]);COV[4*v]=c[0];COV[4*v+1]=c[1];COV[4*v+2]=c[2];COV[4*v+3]=255}
    if(RICE_CROP)COV[4*v+3]=Math.round(bil(RICE_CROP,u,w));}
  const PW=new Float32Array(NV*3),WI=[];
  for(let v=0;v<NV;v++){const fi=v%FN,fj=(v-fi)/FN,u=Math.min(GN-1.001,fi/F),w=Math.min(GN-1.001,fj/F),l=wlv(u,w);PW[3*v]=P[3*v];PW[3*v+1]=P[3*v+1];PW[3*v+2]=l>-1e3?l:-1e4}
  // falling water: how steep the water's own surface is (a falls, rapids) and, below a falls, how churned it still is
  // (white water spreading downstream, fading over TR.foamReach metres); and the way the falling water runs (downhill)
  const WG=new Float32Array(N2),WDX=new Float32Array(N2),WDY=new Float32Array(N2),CH=new Float32Array(N2),FA=TR.fallsAt??.35,FR=TR.foamReach??(DROPS.length?Math.min(46,Math.max(9,...DROPS.map(d=>d.drop*.47))):0);
  for(let j=1;j<GN-1;j++)for(let i=1;i<GN-1;i++){const v=j*GN+i;if(WD[v]<=0)continue;const ok=w=>WL[w]>-1e3,l=ok(v-1)?WL[v-1]:WL[v],r=ok(v+1)?WL[v+1]:WL[v],d=ok(v-GN)?WL[v-GN]:WL[v],t=ok(v+GN)?WL[v+GN]:WL[v];
    const gx=(r-l)/(2*GD),gy=(t-d)/(2*GD),g=Math.hypot(gx,gy);WG[v]=g;if(g>1e-6){WDX[v]=-gx/g;WDY[v]=-gy/g}}
  // a falls is steep water that also drops TR.fallsDrop metres within a few metres; steep spots that drop less are rapids
  // (and none right at the shore, where a measured surface meets the bank)
  if(FR>0){const R=Math.max(1,Math.round(3/GD)),mx=new Float32Array(N2),mn=new Float32Array(N2),t1=new Float32Array(N2),t2=new Float32Array(N2),DR=TR.fallsDrop??3;
    for(let j=0;j<GN;j++)for(let i=0;i<GN;i++){let a=-1e9,b=1e9;for(let k=-R;k<=R;k++){const ii=i+k;if(ii<0||ii>=GN)continue;const w=j*GN+ii;if(WD[w]>0){a=Math.max(a,WL[w]);b=Math.min(b,WL[w])}}t1[j*GN+i]=a;t2[j*GN+i]=b}
    for(let j=0;j<GN;j++)for(let i=0;i<GN;i++){let a=-1e9,b=1e9;for(let k=-R;k<=R;k++){const jj=j+k;if(jj<0||jj>=GN)continue;a=Math.max(a,t1[jj*GN+i]);b=Math.min(b,t2[jj*GN+i])}mx[j*GN+i]=a;mn[j*GN+i]=b}
    for(let v=0;v<N2;v++){if(WD[v]<=0)continue;if(WG[v]>FA&&mx[v]-mn[v]>=DR)continue;WG[v]=SDF[v]<3?0:Math.min(WG[v],FA*.5)}}
  // Progress over each local drop, reconstructed from the surface on either side.
  // Only the lower portion seeds impact foam. A crest can feed another pool upstream.
  const plunge=new Float32Array(N2);
  if(FR>0)for(let v=0;v<N2;v++){
    if(WG[v]<=FA*.5)continue;
    const i=v%GN,j=Math.floor(v/GN),dx=WDX[v],dy=WDY[v];
    let high=WL[v],low=high;
    for(const offset of [-12,-7,-3,3,7,12]){
      const x=Math.round(i+dx*offset/GD),y=Math.round(j+dy*offset/GD);
      if(x<0||x>=GN||y<0||y>=GN)continue;
      const k=x+y*GN;if(WD[k]<=0)continue;
      high=Math.max(high,WL[k]);low=Math.min(low,WL[k]);
    }
    plunge[v]=(high-WL[v])/Math.max(.05,high-low);
  }
  if(FR>0){const dist=new Float32Array(N2).fill(1e9);let q=[];for(let v=0;v<N2;v++)if(WG[v]>FA&&plunge[v]>.49){dist[v]=0;q.push(v)}
    while(q.length){const nq=[];for(const v of q){const i=v%GN,j=(v-i)/GN;for(const [di,dj,s] of [[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.414],[-1,1,1.414],[1,-1,1.414],[-1,-1,1.414]]){
      const a=i+di,b=j+dj;if(a<0||b<0||a>=GN||b>=GN)continue;const w=b*GN+a,nd=dist[v]+s*GD;if(WD[w]<=0||WL[w]>WL[v]+.25||nd>=dist[w]||nd>FR)continue;dist[w]=nd;nq.push(w)}}q=nq}
    for(let v=0;v<N2;v++)if(dist[v]<1e9)CH[v]=Math.pow(1-dist[v]/FR,1.4)}
  let downX=0,downY=0;
  if(FR>0)for(let v=0;v<N2;v++)if(WG[v]>FA){downX+=WDX[v]*WG[v];downY+=WDY[v]*WG[v]}
  const downLength=Math.hypot(downX,downY);
  if(downLength>1e-5){downX/=downLength;downY/=downLength}else{downX=1;downY=0}
  const WC=new Uint8Array(NV*4);
  for(let v=0;v<NV;v++){const fi=v%FN,fj=(v-fi)/FN,u=Math.min(GN-1.001,fi/F),w=Math.min(GN-1.001,fj/F);WC[4*v]=Math.min(255,bil(WG,u,w)*127);WC[4*v+1]=Math.min(255,bil(CH,u,w)*255);WC[4*v+2]=Math.round(255*bil(plunge,u,w));WC[4*v+3]=255}
  // Signed distance along each Furong fall, shared across pool and curtain triangles.
  const waterAttrs=SCENE.spillways?ATT.slice():ATT;
  if(SCENE.spillways)for(let fi=0;fi<FN;fi++){
    const u=fi/F,i=Math.min(GN-2,Math.floor(u)),f=u-i;
    const toes=SCENE.spillways.map(({toe})=>toe[i]+f*(toe[i+1]-toe[i]));
    for(let j=0;j<FN;j++){const v=j*FN+fi;
      waterAttrs[v*4+1]=toes[0]-PW[v*3+1];waterAttrs[v*4+3]=toes[1]-PW[v*3+1];
    }
  }
  for(let fj=0;fj<FN-1;fj++)for(let fi=0;fi<FN-1;fi++){const a=fj*FN+fi,b=a+1,c=a+FN+1,d=a+FN;if(PW[3*a+2]<-1e3||PW[3*b+2]<-1e3||PW[3*c+2]<-1e3||PW[3*d+2]<-1e3)continue;
    if(Math.max(ATT[4*a+2],ATT[4*b+2],ATT[4*c+2],ATT[4*d+2])<=0)continue;WI.push(a,b,c,a,c,d)}
  // faces of TR.facet samples each (one flat tone apiece); each splits along the diagonal whose ends are closest in
  // height, so triangle edges follow the contours of a steep slope instead of cutting across them
  const FSZ=Math.max(1,Math.round((TR.facet??1)*F)),LJ=[];for(let i=0;i<FN-1;i+=FSZ)LJ.push(i);LJ.push(FN-1);
  const IDX=new Uint32Array((LJ.length-1)**2*6);let k=0;
  for(let q=0;q<LJ.length-1;q++)for(let r=0;r<LJ.length-1;r++){const a=LJ[q]*FN+LJ[r],b=LJ[q]*FN+LJ[r+1],c=LJ[q+1]*FN+LJ[r+1],d=LJ[q+1]*FN+LJ[r];
    if(Math.abs(ZG[a]-ZG[c])<=Math.abs(ZG[b]-ZG[d])){IDX[k++]=a;IDX[k++]=b;IDX[k++]=c;IDX[k++]=a;IDX[k++]=c;IDX[k++]=d}else{IDX[k++]=a;IDX[k++]=b;IDX[k++]=d;IDX[k++]=b;IDX[k++]=c;IDX[k++]=d}}
  // sides: [vertex at] for each edge, outward normal; vertices in pairs (top, foot)
  const SD=[[0,-1,i=>i],[1,0,i=>i*FN+FN-1],[0,1,i=>(FN-1)*FN+i],[-1,0,i=>i*FN]],SP=[],SN=[],SA=[],SI=[];
  SD.forEach(([nx,ny,at],s)=>{const base=SP.length/3;for(const i of LJ){const v=at(i),bed=P[3*v+2];
    const wet=(TR.adriatic||CITY.life==='yulong'||CITY.life==='furong')&&ATT[4*v+2]>0;
    const rim=wet?Math.max(bed,PW[3*v+2]):bed;
    SP.push(P[3*v],P[3*v+1],rim,P[3*v],P[3*v+1],-SLAB);
    SN.push(nx,ny,nx,ny);SA.push(s,ATT[4*v+2],bed,rim,s,ATT[4*v+2],bed,rim)}
    for(let i=0;i<LJ.length-1;i++){const a=base+2*i;SI.push(a,a+1,a+3,a,a+3,a+2)}});
  const VS=`#version 300 es
in vec3 aP;in vec2 aN;in vec4 aA;in vec4 aC;
${SCENE.rice?'in vec4 aRiceRoot;uniform mediump int uMode;uniform float uTime,uTeaSeason;':''}
uniform vec3 uR,uD,uV;uniform float uK,uOX,uOY,uSa,uSe,uSd,uSf,uW,uH,uRange,uMirror,uL;
${SCENE.railway?'uniform vec4 uCoach;uniform float uMoving;':''}
out vec3 vP;out vec3 vN;out vec4 vA;out vec4 vC;flat out float vSeed;
void main(){vSeed=float(gl_VertexID%7919);vec3 world=aP;
  ${SCENE.railway?`if(uMoving>.5){float c=cos(uCoach.w),s=sin(uCoach.w);world=vec3(c*aP.x-s*aP.y,s*aP.x+c*aP.y,aP.z)+uCoach.xyz;}`:''}
  ${SCENE.rice?`if(uMode==4){
    float angle=aRiceRoot.w*6.283, cs=cos(angle),sn=sin(angle);
    float lean=sin(aRiceRoot.x*.31+aRiceRoot.y*.22+uTime*.9)*.056;
    vec2 delta=mat2(cs,sn,-sn,cs)*aP.xy*.64;
    world=aRiceRoot.xyz+vec3(delta+vec2(.065+lean,.027)*aP.z*aP.z,aP.z*(.80+.24*aRiceRoot.w)*(uTeaSeason<1.5?.82:1.));
  }`:''}
  vec3 Q=uMirror>.5?vec3(world.xy,2.*uL-world.z):world;float sx=(uK*dot(Q,uR)+uOX)*uSa+uSe,sy=(uK*dot(Q,uD)+uOY)*uSd+uSf;
  gl_Position=vec4(sx/uW*2.-1.,1.-sy/uH*2.,-dot(Q,uV)/uRange,1.);
  vP=world;vN=vec3(aN,sqrt(max(0.,1.-dot(aN,aN))));vA=aA;vC=aC;
  ${SCENE.rice?`if(uMode==4){vA.z=aRiceRoot.w;vA.w=aP.z;}`:''}
}`;
  const FS=`#version 300 es
precision highp float;
in vec3 vP;in vec3 vN;in vec4 vA;in vec4 vC;flat in float vSeed;
uniform sampler2D uTurf,uCanopyShade;
uniform sampler2D uStream;uniform float uStreamSpan;
${SCENE.rice?'uniform sampler2D uRicePaint;':''}
uniform sampler2D uRouteD;uniform float uHasDist,uDMax,uPathW;
uniform int uMode;uniform vec3 uV;uniform float uHalf,uHasRoutes;uniform sampler2D uRoutes;uniform float uFlowAmt,uFallA,uCalm,uFlat,uRockTan,uFacetVar,uBlockVar,uBlockHue,uBlockInk,uPatch,uBlockPx,uCrackW,uSandInk,uMirror,uL,uTime,uReflect,uZoomF,uFlowSpeed;uniform sampler2D uRefl;uniform vec2 uScreen;uniform vec3 uSkyC,uBedC;uniform sampler2D uRamp;uniform vec3 uSun,uR,uD;
uniform float uLow,uHigh,uBed,uBand,uStreak,uStreakW,uSteep0,uSteep1,uCast,uDepth,uWarm,uCool,uWet,uSnowAt,uDeepAt,uRipReach,uRipMix,uLine,uMpp,uSlab,uIce,uBedA,uCrack,uDots;
uniform vec3 uShadowC,uLightC,uSnowC,uShallow,uWater,uDeep,uRipC,uInkRock,uInkGround,uInkWater,uFoam,uDot,uSideInk${FALLS_TINT?',uFallsBody,uFallsWhite,uChurnC':''};
uniform vec4 uKt;uniform vec4 uQa;uniform float uQb;uniform vec4 uCl[8];uniform float uClA[8];uniform int uClN;uniform float uClDark;
layout(location=0) out vec4 o;layout(location=1) out vec4 oN;
float h1(float n){return fract(sin(n*127.1+311.7)*43758.5453);}
float vn(vec2 p);
// film, diffuse sky fraction, quiet water, seasonal water pigment
uniform vec4 uWeather;
uniform float uTeaSeason;uniform float uFallsWater;uniform vec2 uDown;uniform vec2 uWind;uniform float uClW;
float cloudSh(vec3 p){float cs=0.;vec2 u=uWind,v=vec2(-u.y,u.x);for(int i=0;i<8;i++){if(i>=uClN)break;vec4 c=uCl[i];vec2 q=p.xy+uSun.xy/uSun.z*(c.z-p.z)-c.xy;float a=dot(q,u)/c.w,b=dot(q,v)/(c.w*uClW);
  float prof=pow(max(0.,1.-a*a),.6)*(.65+.5*vn(vec2(a*3.,float(i)*7.))),d=abs(b+(vn(vec2(a*2.,float(i)))-.5)*1.2)-prof*1.5;cs=max(cs,(1.-smoothstep(-.15,0.,d))*step(abs(a),1.)*uClA[i]);}return cs*uClDark;}
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
// The same light travels across terrain, roofs and water. Both the scale
// and the wind are in map space so a camera orbit cannot move a shadow.
float skyShadow(vec3 p){
  if(uWeather.y<=0.)return 0.;
  vec2 q=(p.xy-uSun.xy*p.z*.6)/clamp(.36*uHalf,21.,122.)+vec2(.014,-.008)*uTime;
  float mask=.68*vn(q+vec2(7.2,14.1))+.32*vn(q*2.85+vec2(3.,-6.));
  return uWeather.y*(.36+.64*smoothstep(.26,.77,mask));
}
vec3 skylight(vec3 colour,vec3 p,vec3 n,float sunlit){
  if(uWeather.x<.5)return colour;
  float oc=skyShadow(p);
  // Overcast skies lift the unlit side and take amber off the key.
  vec3 shade=colour*vec3(.69,.81,.94)+vec3(.025,.046,.075)*(1.-sunlit)*(.72+.28*max(n.z,0.));
  return mix(colour,shade,oc);
}
vec3 lit(vec3 c,float q){vec3 r=q>=1.?mix(c,uLightC,min(.3,(q-1.)*.55)):mix(c,uShadowC,(1.-q)*uDepth);
  if(uWarm>0.)r=mix(r,q>.6?vec3(1.,.59,.32):vec3(.36,.22,.42),uWarm*(q>.6?.22:.2));
  if(uCool>0.)r=mix(r,vec3(.44,.5,.69),uCool*.2);
  ${CITY.life==='furong'?`r*=mix(vec3(1.),vec3(.46,.53,.68),uCool);`:''}return r;}
float aa(float t,float v){float w=max(fwidth(v),1e-6)*.7;return smoothstep(t-w,t+w,v);}
float line(float v,float t,float px){float d=abs(v-t)/max(fwidth(v),1e-6);return 1.-smoothstep(px-.55,px+.55,d);}
vec3 bandsR(vec3 c,float k){vec3 r=lit(c,uQa.x-.1);r=mix(r,lit(c,uQa.y-.04),aa(uKt.x,k));r=mix(r,lit(c,uQa.z),aa(uKt.y,k));r=mix(r,lit(c,uQa.w+.04),aa(uKt.z,k));return mix(r,lit(c,uQb+.08),aa(uKt.w,k));}
vec3 bands(vec3 c,float k){vec3 r=lit(c,uQa.x);r=mix(r,lit(c,uQa.y),aa(uKt.x,k));r=mix(r,lit(c,uQa.z),aa(uKt.y,k));r=mix(r,lit(c,uQa.w),aa(uKt.z,k));return mix(r,lit(c,uQb),aa(uKt.w,k));}
vec3 rockAt(float e){if(uBand<=0.)return texture(uRamp,vec2(clamp((e-uLow)/(uHigh-uLow),0.,1.),.25)).rgb;float b=floor(e/uBed);vec3 c=texture(uRamp,vec2(clamp(((b+.5)*uBed-uLow)/(uHigh-uLow),0.,1.),.25)).rgb;float v=h1(b*7.31+2.2)-.5;
  return mix(c,v>0.?vec3(1.,.93,.84):vec3(.26,.16,.18),abs(v)*2.*uBand);}
float dots(vec2 p,float cs,float dens,float r){vec2 c=floor(p/cs),f=p/cs-c;if(h2(c)>dens)return 0.;vec2 q=vec2(h2(c+17.13),h2(c+5.31))*.7+.15;
  return 1.-smoothstep(r-.6,r+.6,length(f-q)*cs/uMpp);}
// Streaks on moving water: short pale dashes along the flow, in rows across it (S = spacing)
float flowAt(vec2 p,vec2 fl,vec2 pr,float S){float a=dot(p,fl)/S*.32,b=dot(p,pr)/S*1.6;vec2 c=floor(vec2(a,b));if(h2(c+.7)>.2)return 0.;
  float x0=h2(c+3.1)*.5,x=fract(a)-x0,len=.25+.3*h2(c+9.2),y=fract(b)-.5-(h2(c+5.)-.5)*.5;
  float fb=max(fwidth(b),1e-5),fa=max(fwidth(a),1e-5);return (1.-smoothstep(.5,1.3,abs(y)/fb/(uLine*.8)))*smoothstep(0.,fa*1.5,x)*smoothstep(0.,fa*1.5,len-x)*(1.-smoothstep(.2,.4,fb))*(1.-smoothstep(.2,.4,fa));}
// Line work on open ground: small outlined pebbles and short wind ripples that come in patches (S = pebble spacing)
float sandAt(vec2 p,float S){
  vec2 pc=floor(p/S),pf=p/S-pc,po=vec2(h2(pc+1.3),h2(pc+8.1))*.6+.2;float r=S*(.07+.06*h2(pc+3.9)),d=length((pf-po)*S*vec2(1.,1.35)),fp=max(fwidth(p.x),1e-5);
  float ring=(1.-smoothstep(uLine*.45-.5,uLine*.45+.5,abs(d-r)/fp))*step(h2(pc+7.7),.2);
  float t=dot(p,vec2(.8,.6))/(S*.55)+(vn(p/(S*2.5))-.5)*1.6;
  float rp=(1.-smoothstep(uLine*.42-.5,uLine*.42+.5,abs(fract(t+.5)-.5)/max(fwidth(t),1e-5)))*step(.55,vn(vec2(dot(p,vec2(-.6,.8))/(S*.9),floor(t+.5)*1.7)))*smoothstep(.5,.62,vn(p/(S*3.)+9.));
  return max(ring,rp*.8);
}
// Rock drawn like a hand-inked cliff, in wall coordinates (across the wall, up it; S = bed height):
// beds are wobbly lines at uneven spacing that come and go; fractures are the edges of irregular cells, shown only in
// patches so they never join into a grid; colour varies by bed and in irregular patches.
vec3 cellN(vec2 p){vec2 i=floor(p),f=fract(p);float d1=8.,d2=8.;vec2 id=i;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),r=g+vec2(h2(i+g),h2(i+g+19.7))*.8+.1-f;float d=dot(r,r);if(d<d1){d2=d1;d1=d;id=i+g;}else if(d<d2)d2=d;}
  return vec3(sqrt(d2)-sqrt(d1),h2(id+3.3),0.);}
${SCENE.rice?`
// Draw on vertical planes in metres. Broad broken beds survive the overview;
// short tapered hatch marks resolve as the camera approaches the exposed soil.
float bankPen(vec2 wall){
  float bend=.17*sin(wall.x*.83+wall.y*.52)+.22*(vn(wall*vec2(.75,.52))-.5);
  float course=(wall.y+bend)*1.76;
  float bands=abs(fract(course+.5)-.5);
  float fw=max(.012,fwidth(course));
  float beds=(1.-smoothstep(.020,.041+fw*.76,bands))*(1.-smoothstep(.16,.56,fw));
  beds*=smoothstep(.39,.70,vn(vec2(wall.x*.83,floor(course+.5)*2.13)));
  vec2 sheet=wall*vec2(1.27,2.6);
  sheet.x+=.67*sheet.y+.56*sin(wall.y*1.14)+.70*vn(wall*.76)+.33*bend;
  sheet.y+=.28*sin(wall.x*.46);
  vec2 cell=floor(sheet),p=fract(sheet);
  float seed=h2(cell);
  float mid=.30+.35*seed;
  float strip=p.x-mid+.12*(p.y-.5)*(p.y-.5)+.085*(p.y-.5);
  float taper=smoothstep(.08,.31,p.y)*(1.-smoothstep(.51,.88,p.y));
  float edge=fwidth(sheet.x)*.66;
  float scratch=(1.-smoothstep(.012,.037+edge,abs(strip)))*taper;
  float pair=(1.-smoothstep(.008,.033+edge,abs(strip-.115)))*taper*smoothstep(.35,.63,p.y);
  float broken=smoothstep(.18,.64,vn(wall*vec2(.97,1.2))+.26*(seed-.5));
  float fine=(scratch+.56*pair)*broken*(1.-smoothstep(.14,.53,edge));
  float vertical=wall.x*.57+.16*wall.y+.23*vn(wall*1.3);
  float split=abs(fract(vertical+.5)-.5);
  float root=(1.-smoothstep(.008,.024+.65*fwidth(vertical),split))*smoothstep(.39,.71,vn(wall*1.38+4.));
  return clamp(beds*.88+fine*.88+root*.64,0.,1.);
}
`:''}
${SCENE.railway?`
// Oblique bedding and irregular crossing joints sampled in metres on the cliff.
vec3 gorgeStone(vec2 wall,vec3 pos){
  float bend=vn(wall*.19+vec2(2.,7.));
  vec2 p=vec2(wall.x,wall.y+.20*wall.x+1.75*bend+.14*vn(wall*.92));
  vec3 block=cellN(p/vec2(4.1,2.0)+.25*vec2(bend,vn(wall*.31)));
  float bed=p.y/2.35+.26*sin(p.x*.62+floor(p.y/7.)*.55);
  float course=abs(fract(bed+.5)-.5);
  float fracture=1.-smoothstep(.006,.028+.52*fwidth(block.x),block.x);
  float broken=smoothstep(.32,.70,vn(wall*.62+pos.xy*.04));
  float lip=(1.-smoothstep(.006,.023+.63*fwidth(bed),course))*broken;
  float moss=smoothstep(.52,.73,.57*bend+.43*vn(p*.81+11.));
  float facet=smoothstep(.18,.75,block.y);
  vec3 stone=mix(vec3(.38,.39,.36),vec3(.64,.59,.49),facet*.72+bend*.20);
  stone=mix(stone,vec3(.49,.53,.32),moss*.63);
  stone+=vec3(.094,.081,.057)*smoothstep(.18,.44,block.x)*facet;
  stone=mix(stone,vec3(.19,.22,.21),fracture*broken*.78);
  stone=mix(stone,vec3(.29,.28,.23),lip*.80);
  float bevel=(1.-smoothstep(.014,.052+fwidth(bed),abs(fract(bed+.56)-.5)))*broken;
  vec2 flakes=p*vec2(1.4,3.2)+.23*vec2(vn(p*.89),vn(p*.68+1.));
  vec3 splinter=cellN(flakes);
  float flakeInk=(1.-smoothstep(.012,.050+fwidth(splinter.x),splinter.x))
    *smoothstep(.48,.73,vn(p*1.1+7.))*(1.-smoothstep(.09,.33,uMpp));
  stone*=.95+.10*vn(wall*3.3)+.09*(splinter.y-.5)*broken;
  return mix(stone,vec3(.28,.29,.25),flakeInk*.65)+vec3(.09,.08,.052)*bevel;
}
`:''}
// Split brush marks with a swollen middle and oblique, tapered ends.
float alpineBrush(vec2 p,float seed){
  vec2 cell=floor(p);float id=h2(cell+seed);
  vec2 uv=fract(p)-.5;
  float y=uv.y+.09*(id-.5);
  float bend=(id-.35)*y*.58+.68*y*y-.05;
  float taper=max(0.,1.-abs(y)*2.24);
  float width=(.08+.31*id)*taper*(.47+.53*taper);
  float edge=abs(uv.x-bend+(vn(p*3.1+seed)-.5)*.084)-width;
  return (1.-smoothstep(-.008,max(.012,fwidth(edge)),edge))*smoothstep(.10,.34,taper)*smoothstep(.18,.48,id);
}
// Refraction reveals a few clusters of bed stones only where the bank is shallow.
vec3 shallowBed(vec3 water,vec2 world,float bank,float t){
  if(bank<.008)return water;
  vec2 p=world*.43+.07*vec2(sin(world.y*.83+t),cos(world.x*.64+t*.8));
  vec2 warped=p+vec2(vn(p*.43),vn(p*.39+11.))*.76;
  vec2 id=floor(warped),uv=fract(warped)-.5;
  float seed=h2(id),r=mix(.13,.33,h2(id+6.));
  uv+=.22*(vec2(h2(id+2.),h2(id+3.))-.5);uv.x+=uv.y*(seed-.5);
  float rock=length(uv*vec2(.85,1.3))+.04*vn(p*4.);
  float aaRock=.018+min(.13,uMpp*.20);
  float mass=(1.-smoothstep(r-aaRock,r+aaRock,rock))*smoothstep(.38,.69,vn(world*.18));
  vec3 mineral=mix(vec3(.19,.41,.38),vec3(.61,.70,.51),.27+.48*seed+.23*smoothstep(-.1,.1,uv.x+uv.y));
  water=mix(water,mineral,bank*mass*.74);
  vec2 lens=world*.31+vec2(vn(p*.63+t*.035),vn(p*.51-t*.041))*.91;
  float caustic=abs(sin(lens.x*2.+sin(lens.y*2.1+t*.21))+cos(lens.y*2.85+sin(lens.x-t*.18)));
  float web=(1.-smoothstep(.023,.12+min(.12,fwidth(caustic)),caustic))*smoothstep(.42,.7,vn(world*.21));
  return mix(water,vec3(.79,.94,.74),bank*web*.29/(1.+2.*uMpp));
}
void rockAt2(vec3 p,float hc,float S,out float tone,out float ln,out float lip){
  // beds: a wavy height with uneven spacing
  float b=p.z/S+(vn(vec2(hc/(S*5.),1.3))-.5)*1.1+(vn(vec2(hc/(S*1.2),4.1))-.5)*.28;b+=.35*sin(b*2.1+h1(floor(b))*6.);
  float bi=floor(b),fb=fract(b),fw=max(fwidth(b),1e-4);
  float on=smoothstep(.38,.62,vn(vec2(hc/(S*2.6),bi*3.7+.5)))*step(.18,h1(bi*4.1+.3));         // each bed line comes and goes
  float wd=uLine*uCrackW*(.75+.8*vn(vec2(hc/(S*.9),bi*1.9)));                                             // and changes weight
  float bed=(1.-smoothstep(wd-.5,wd+.5,min(fb,1.-fb)/fw))*on*smoothstep(3.,7.,1./fw);
  // fractures: cell edges in a warped plane, only where a second noise allows
  vec2 q=vec2(hc/(S*1.5),p.z/(S*2.6));q+=(vec2(vn(q*.9+7.),vn(q*.9+3.))-.5)*vec2(.55,.35);
  vec3 c=cellN(q);float qf=max(max(fwidth(q.x),fwidth(q.y)),1e-4);
  float fw2=uLine*uCrackW*(.7+.6*vn(q*1.7+5.)),fr=(1.-smoothstep(fw2-.5,fw2+.5,c.x/qf))*smoothstep(.36,.56,vn(q*.7+11.))*smoothstep(3.,7.,1./qf);
  ln=max(bed,fr);
  tone=(h1(bi*7.31+.11)-.5)*1.6+(c.y-.5)*.35+(vn(vec2(hc,p.z)/(S*4.))-.5)*.5;
  lip=smoothstep(.7,.95,fb)*(.5+.5*on)-(1.-smoothstep(.0,.12,fb))*on*.7;
}
void main(){
  float e=uLow+vP.z;
  ${SCENE.rice?`if(uMode==4){
    float variant=floor(vA.z*3.999);
    vec2 tile=vec2(mod(variant,2.)+2.*step(1.5,uTeaSeason),floor(variant*.5));
    vec4 ink=texture(uRicePaint,(tile+clamp(vA.xy,.007,.993))/vec2(4.,2.));
    if(ink.a<.32)discard;
    float fieldLight=.47*sin(vP.x*.14+sin(vP.y*.14))+.53*sin(vP.y*.24+vP.x*.05);
    vec3 blade=ink.rgb/max(.001,ink.a);
    blade=clamp(blade,0.,1.);
    vec3 sun=vec3(1.01,.98,.88),shadow=vec3(.75,.76,.55);
    if(uTeaSeason>1.5){
      float ripe=.5+.5*sin(floor((vP.z+.35)/2.45)*2.21+sin(vP.x*.036)+vP.y*.012);
      blade=mix(blade,blade*vec3(.80,1.01,.70),.58*ripe);
      blade=mix(blade,vec3(1.,.84,.49),(.09+.14*(1.-ripe))*smoothstep(.42,.91,vA.w));
    }
    blade*=mix(shadow,sun,smoothstep(.02,.74,vA.w))*(.94+.07*fieldLight+.055*vA.z);
    o=vec4(blade,1.);oN=vec4(.5,.5,1.,.56);return;
  }`:''}
  if(uMode==3){
    if(max(abs(vP.x),abs(vP.y))>uHalf+.015||(uMirror>.5&&vP.z<uL))discard;
    vec3 n=normalize(cross(dFdx(vP),dFdy(vP)));
    if(dot(n,uV)<0.)n=-n;
    float light=clamp(.80+.30*dot(n,uSun),.57,1.10);
    ${SCENE.margins?.rock?.length?`
    if(vA.x<-.5){
      float face=smoothstep(.15,.93,n.z);
      float grain=vn(vP.xy*2.8+vP.z*.72);
      float vein=smoothstep(.86,.97,cos(vP.z*7.+vP.x*.8+grain));
      vec3 stone=mix(rockAt(vP.z+uLow),vec3(.27,.31,.34),.31);
      stone*=.72+.32*face+.14*grain+.14*vein*face;
      stone=mix(stone,uSnowC,face*smoothstep(uSnowAt,uSnowAt+8.,vP.z+uLow));
      o=vec4(lit(stone,light),1.);oN=vec4(n*.5+.5,1./8.);return;
    }
    `:''}
    bool roof=vA.x>.5,castle=vP.x<0.;
    vec3 c=castle?vec3(.96,.858,.64):vec3(.96,.815,.62);
    // World-space coordinates keep glazing and tile courses aligned across survey triangles.
    float u=vA.y,v=vP.z;
    ${SCENE.life?`
    if(vA.x>=19.5){
      int material=int(vA.x+.5)-20;
      ${SCENE.life.colours.map((col,i)=>'if(material=='+i+')c=vec3('+[1,3,5].map(k=>(parseInt(col.slice(k,k+2),16)/255).toFixed(4)).join(',')+');').join('\n')}
      ${['yulong','furong'].includes(CITY.life)?`
      if(${['#697571','#576771','#63717d'].map(c=>'material=='+SCENE.life.colours.indexOf(c)).join(' || ')}){
        float barrel=cos(vA.y*23.6),rows=fract(vA.z*3.3+.035*vn(vP.xy));
        float bevel=.075*barrel-.048*(1.-smoothstep(.0,.13,rows));
        c*=1.+bevel*(1.-smoothstep(.065,.26,uMpp))+.11*(vn(vec2(vA.y*.31,vA.z*.5))-.5);
      }
      if(material==${SCENE.life.colours.indexOf('#98613e')}||material==${SCENE.life.colours.indexOf('#ebdbb8')}){
        c*=.96+.085*vn(vP.xy*.73+vP.z*.48);
        if(material==${SCENE.life.colours.indexOf('#98613e')})c*=1.-.18*line(fract(vA.y/.30),.51,.76)*(1.-smoothstep(.09,.28,uMpp));
      }`:''}
      ${SCENE.tea?`if(material>=${SCENE.tea.first}){
        float crownHeight=clamp(vP.z-vA.w,0.,1.);
        float top=smoothstep(.43,1.,crownHeight);
        light=.85+.13*top+.065*dot(n,uSun);
        float tip=vn(vP.xy*2.5+vP.z*.64)*.62+.38*vn(vP.xy*7.);
        vec3 spring=mix(c*vec3(.59,.89,.74),mix(c,vec3(.73,.88,.25),.54),top);
        vec3 summer=mix(c*vec3(.48,.78,.77),mix(c,vec3(.46,.75,.20),.33),top);
        vec3 autumn=mix(c*vec3(.52,.72,.70),mix(c,vec3(.69,.76,.20),.30),top);
        c=uTeaSeason<.5?spring:uTeaSeason<1.5?summer:autumn;
        if(uTeaSeason>2.5)c=mix(summer*.73,vec3(.91,.95,.90),smoothstep(.48,.84,n.z+.20*(tip-.5)));
        c*=.88+.12*top+.13*(tip-.45);
        float cluster=vn(vP.xy*.75+vP.z*.27);
        c*=.95+.08*smoothstep(.31,.73,cluster)+.04*smoothstep(.42,.67,tip);
        float leaves=smoothstep(.62,.83,tip)*(1.-smoothstep(.12,.48,uMpp));
        c=mix(c,vec3(.86,.91,.52),leaves*.22);
        vec2 sprig=vP.xy*vec2(8.,11.)+vP.z*vec2(4.3,2.);
        float plant=h2(floor(sprig)),skew=plant-.5;
        vec2 leaf=fract(sprig)-.5;leaf.y+=skew*leaf.x;
        float blade=1.-smoothstep(.62,1.,length(leaf*vec2(3.3,8.))+abs(leaf.x)*.9);
        c+=blade*(plant-.34)*(.18-.12*step(2.5,uTeaSeason))*(1.-smoothstep(.035,.12,uMpp));
      }`:''}
      ${SCENE.tea?`if(material==${SCENE.life.colours.indexOf('#93886c')}){
        vec2 wall=vec2(vA.y*1.85,vP.z*2.9);
        vec3 block=cellN(wall+.14*vec2(vn(wall*.48),vn(wall*.55+3.)));
        c=mix(vec3(.47,.48,.40),vec3(.72,.69,.55),block.y);
        c=mix(vec3(.29,.35,.29),c,smoothstep(.027,.11+uMpp*.2,block.x));
      }`:''}
      ${SCENE.railway?`
      if(${['#918d80','#929083','#969384','#b8b2a3','#85877a','#a5a38d'].map(col=>'material=='+SCENE.life.colours.indexOf(col)).join('||')}){
        // Pour lines and rain tracks follow the face. On the slab the grit
        // and moss follow the horizontal surface all the way to its lip.
        vec2 uv=abs(n.z)>.68?vP.xy:vec2(vA.y,vP.z);
        float aggregate=vn(uv*12.),wash=vn(uv*vec2(1.8,.26))*.70+.30*vn(uv*.65);
        float lift=fract(uv.y/.61+.013*vn(uv));
        float seam=1.-smoothstep(.012,.049+fwidth(uv.y)/.61,min(lift,1.-lift));
        float panel=abs(fract(uv.x/2.7+floor(uv.y/2.44)*.19+.5)-.5);
        float joint=1.-smoothstep(.003,.011+fwidth(uv.x)/2.7,panel);
        float stain=smoothstep(.53,.78,wash);
        c*=.86+.12*aggregate;
        c=mix(c,vec3(.39,.42,.32),.44*stain);
        float weathered=.45+.55*vn(uv*.94);
        float joints=abs(n.z)>.68?joint*.14:(seam*.19+joint*.15);
        c*=1.-joints*weathered*(1.-smoothstep(.15,.45,uMpp));
        if(n.z>.68)c=mix(c,vec3(.42,.48,.29),smoothstep(.48,.75,vn(uv*.82))*.50);
      }`:''}
      ${TR.adriatic?`
      if(${['#546e70','#4e6964','#4c666c','#77523c'].map(col=>'material=='+SCENE.life.colours.indexOf(col)).join('||')}){
        vec2 uv=vA.yz;
        float rim=min(min(uv.x,1.-uv.x)*1.30,min(uv.y,1.-uv.y)*1.55);
        bool door=material==${SCENE.life.colours.indexOf('#77523c')};
        vec3 inside=c;
        if(door){
          vec2 panels=fract(uv*vec2(2.,3.));
          float bevel=smoothstep(.06,.11,min(min(panels.x,1.-panels.x),min(panels.y,1.-panels.y)));
          inside*=.79+.27*bevel;
        }else{
          inside=mix(vec3(.21,.32,.33),vec3(.54,.71,.71),smoothstep(.20,1.,uv.y+.30*uv.x));
          float bars=min(abs(uv.x-.5)*1.3,abs(uv.y-.62)*1.55);
          inside=mix(vec3(.78,.76,.64),inside,smoothstep(.019,.033+uMpp*.25,bars));
        }
        c=mix(vec3(.83,.77,.66),inside,smoothstep(.09,.11+min(.06,uMpp*.18),rim));
      }
      if(${['#cb6746','#c55438','#dc7951','#b45339','#e18a60','#c57353'].map(col=>'material=='+SCENE.life.colours.indexOf(col)).join('||')}){
        vec2 uv=vA.yz/vec2(.27,.40);
        float course=floor(uv.y);
        float barrel=.5+.5*cos(uv.x*6.283);
        float joint=1.-smoothstep(.015,.15,fract(uv.y));
        float fine=1.-smoothstep(.075,.27,uMpp);
        c*=.98+.11*(vn(vP.xy*.74)-.45)+fine*(.18*(barrel-.5)-.18*joint+
             .10*(h2(vec2(floor(uv.x),course))-.5));
      }
      if(${['#45695d','#557970','#626f59','#675e50'].map(col=>'material=='+SCENE.life.colours.indexOf(col)).join('||')})
        c*=1.-.24*(1.-smoothstep(.10,.43,fract(vP.z/.18)))*(1.-smoothstep(.04,.16,uMpp));
      if(material==${SCENE.life.colours.indexOf('#b3a388')}||material==${SCENE.life.colours.indexOf('#dfceaa')}||material==${SCENE.life.colours.indexOf('#ccc6b2')}){
        vec2 uv=abs(n.z)>.65?vP.xy:vec2(vA.y,vP.z);
        float row=floor(uv.y/.46);vec2 joint=abs(fract(vec2(uv.x/1.25+row*.47,uv.y/.46))-.5);
        c*=1.-.21*smoothstep(.43,.49,max(joint.x,joint.y))*(1.-smoothstep(.17,.52,uMpp));
        if(abs(n.z)<.65)c=mix(vec3(.35,.42,.31),c,smoothstep(.08,.52,vP.z+.09*vn(uv*3.)));
      }
      if(material==${SCENE.life.colours.indexOf('#c8af8c')}){
        vec2 boards=vec2(dot(vP.xy,vec2(.927,.375)),dot(vP.xy,vec2(-.375,.927)));
        float seam=smoothstep(.41,.49,abs(fract(boards.x/.27)-.5));
        c*=.95+.10*vn(boards*vec2(2.4,.40))-.27*seam*(1.-smoothstep(.06,.26,uMpp));
      }
      `:''}
      float grain=vn(vec2(vA.y*1.4+vP.z*.32,vP.z*10.));
      c*=.965+.062*grain;
      ${SCENE.life.colours.map((col,i)=>{
        const timber=['#c48d60','#b6a184','#975f42'].includes(col),metal=col==='#8295a0';
        const tile=['#697571','#576771','#747383','#63717d'].includes(col);
        const stone=['#9b958c','#ab9e91'].includes(col);
        if(!(metal||tile||stone||timber))return '';
        const texture=metal?'abs(fract(vA.y/.34)-.5)':tile?'max(abs(fract(vA.y/.32+floor(vA.z/.28)*.5)-.5),abs(fract(vA.z/.28)-.5))':stone?'max(abs(fract(vA.y/.94+floor(vP.z/.39)*.5)-.5),abs(fract(vP.z/.39)-.5))':'abs(fract(vP.z/.24)-.5)';
        return 'if(material=='+i+')c*=1.-.12*smoothstep(.425,.49,'+texture+')*(1.-smoothstep(.08,.28,uMpp));';
      }).join('\n')}
      ${CITY.life==='hut'?`if(n.z>.82 && vP.z>97.)c=mix(c,vec3(.91,.95,.97),.82*(1.-smoothstep(2800.,3180.,uSnowAt)));`:''}
      vec3 finish=lit(c,light);
      if(uWeather.x>.5){
        // Preserve the mesh palette. Facets catch the key along one edge
        // while a cooler sky is visible on the opposing planes.
        float key=dot(n,uSun),facing=clamp(dot(n,uV),0.,1.);
        float rim=pow(1.-facing,3.)*smoothstep(-.1,.48,key);
        float flake=vn(vP.xy*1.34+vP.z*vec2(.51,2.19))-.5;
        finish*=mix(vec3(.78,.85,.94),vec3(1.11,1.055,1.),smoothstep(-.22,.81,key));
        finish*=1.+.095*flake*(1.-smoothstep(.12,.48,uMpp));
        finish+=vec3(.15,.115,.064)*rim*(1.-.65*uWeather.y);
        finish=skylight(finish,vP,n,max(0.,key));
      }
      ${CITY.life==='furong'?`finish=mix(vec3(dot(finish,vec3(.24,.63,.13))),finish,1.26);finish=mix(finish,finish*vec3(.67,.72,.87),uCool);
      if(material==${SCENE.life.colours.indexOf('#c99b67')})finish=mix(finish,vec3(1.,.73,.38),uCool*.89);
      if(material==${SCENE.life.colours.indexOf('#e3ae65')})finish=mix(finish,vec3(1.,.76,.36),uCool);
      if(material==${SCENE.life.colours.indexOf('#dc6444')})finish=mix(finish,vec3(1.,.31,.105),uCool);`:''}
      o=vec4(finish,1.);oN=vec4(n*.5+.5,.67);return;
    }
    `:''}
    if(vA.x>2.5){
      int m=int(vA.x+.5);
      if(m==3)c=vec3(.81,.76,.66);             // cut stone
      else if(m==4)c=vec3(.38,.67,.72);        // recessed glass
      else if(m==5)c=vec3(.63,.56,.48);        // reveal
      else if(m==6)c=vec3(.90,.86,.75);        // sash
      else if(m==7)c=vec3(.46,.32,.23);        // oak
      else if(m==8)c=castle?vec3(.20,.49,.34):vec3(.55,.30,.19);
      else if(m==11)c=vec3(.82,.79,.70);
      else if(m==12)c=vec3(.69,.64,.55);
      else if(m==13)c=vec3(.65,.60,.52);
      else if(m==14)c=vec3(.32,.40,.35);
      else c=vec3(.33,.36,.31);
    }else if(vA.x>1.5)c=vec3(.66,.57,.46);
    else if(roof){
      vec3 tile=castle?vec3(.70,.314,.205):vec3(.635,.275,.195);
      if(abs(n.z)>.986)tile=vec3(.56,.55,.52);
      float row=floor(vA.z/.35),joint=abs(fract(u/.24+mod(row,2.)*.5)-.5);
      float seam=smoothstep(.40,.49,joint)*.043+smoothstep(.81,.98,fract(vA.z/.35))*.09;
      c=tile*(1.-seam*(1.-smoothstep(.10,.46,uMpp))+.05*vn(vP.xy*1.4));
    }
    if(!roof){
      vec2 wall=vec2(dot(vP.xy,vec2(.84,.54)),vP.z);
      float wash=vn(wall*.62+vn(wall*.23)),grain=vn(wall*17.);
      float stone=1.-smoothstep(.25,1.08,vP.z-vA.w+.16*wash);
      c=mix(c,vec3(.68,.60,.49),stone*.48);
      c*=.93+.10*wash+.064*(grain-.5)*(1.-smoothstep(.03,.15,uMpp));
      c=mix(c,vec3(.99,.92,.74),smoothstep(.58,.77,wash)*.16);
    }
    o=vec4(lit(c,light),1.);oN=vec4(n*.5+.5,vA.x>2.5?.69:.67);return;
  }
  if(uMode==1){                               // a cut side of the block: plain earth
    vec3 n=normalize(vN),c=mix(texture(uRamp,vec2(.04,.25)).rgb,vec3(.29,.16,.13),.32);
    if(uWet>0.)c=mix(c,vec3(.34,.36,.49),.2*uWet);
    ${['yulong','furong'].includes(CITY.life)?`
    float u=abs(vN.x)>.5?vP.y:vP.x,depth=vA.w-vP.z;
    float grain=vn(vec2(u*.13,vP.z*.26))+vn(vec2(u*.74,vP.z)*.8)*.28;
    float seam=vP.z+.053*u+2.3*sin(u*.052)+grain*.69;
    vec3 shale=mix(vec3(.49,.45,.41),vec3(.64,.56,.46),smoothstep(.25,.78,grain));
    shale=mix(shale,vec3(.43,.47,.49),.46*aa(.52,fract(seam/8.5)));
    float joints=line(fract(seam/8.5),.48,uLine*.82)*smoothstep(.32,.61,grain);
    shale*=1.-joints*.32;
    c=mix(shale,vec3(.69,.58,.40)*(.91+grain*.12),1.-smoothstep(1.1,2.1,depth+.65*grain));
    c=mix(c,vec3(.43,.52,.31),1.-smoothstep(.13,.56,depth));
    if(vA.w>vA.z+.03 && vP.z>vA.z){
      float run=clamp(depth/max(.1,vA.w-vA.z),0.,1.);
      c=mix(uWater*.94,mix(uDeep,vec3(.20,.41,.40),.3),run*.88);
      c=mix(c,vec3(.78,.89,.73),.50*(1.-smoothstep(.012,.10+uMpp*.23,depth)));
      c+=.03*(vn(vec2(u*.32,vP.z*2.7))-.5);
    }
    `:''}
    ${SCENE.meta.sea?`
    if(${TR.adriatic?'vA.y>0.':'vA.w<.6 && vP.z<.05'}){
      float depth=clamp(-vP.z/max(1.,uSlab),0.,1.);
      ${TR.adriatic?`
      float run=abs(n.x)>.5?vP.y:vP.x;
      float bed=.76+.09*sin(run*.023)+.13*vn(vec2(run*.032,6.));
      float shaft=pow(.5+.5*sin(run*.062+depth*3.6+.8*sin(run*.034)),5.)*(1.-depth);
      vec3 section=mix(uWater*.95,uDeep*.71,smoothstep(.0,.83,depth));
      section+=vec3(.025,.16,.15)*shaft;
      section=mix(section,uShallow,.48*(1.-smoothstep(0.,1.+.5*uMpp,vA.w-vP.z)));
      vec3 gravel=mix(vec3(.44,.46,.31),vec3(.69,.65,.44),vn(vec2(run*.09,vP.z*.32)));
      section=mix(section,gravel,smoothstep(bed-.055,bed+.014,depth));
      section=mix(section,vec3(.69,.92,.83),.65*(1.-smoothstep(.0,.027,abs(depth-bed))));
      o=vec4(section*(.94+.06*abs(n.x)),1.);
      `:`o=vec4(mix(uWater*.88,uDeep*.60,smoothstep(.0,.87,depth))*(.94+.06*abs(n.x)),1.);`}

      oN=vec4(n*.5+.5,(3.+vA.x)/8.);return;
    }
    `:''}
    float lam=max(0.,dot(n.xy,uSun.xy))/uSun.z*.6+.42;o=vec4(lit(c,lam),1.);oN=vec4(n*.5+.5,(3.+vA.x)/8.);return;}
  float shade=vA.x,slope=vA.y,sdf=vA.z,hw=vA.w;
  if(uMode==2){                               // the water: see-through over its bed, the walls mirrored in it, streaks moving downstream
    if(uFallsWater>.5){
      if(sdf<=0.)discard;
      // One continuous coordinate system for the whole lip. Changing the basis per triangle
      // turns even a slow ripple into a discontinuity when the river bends over a ledge.
      float across=dot(vP.xy,vec2(-uDown.y,uDown.x)),along=dot(vP.xy,uDown);
      vec2 river=vec2(across,along);
      float time=uTime*uFlowSpeed;
      float shoal=smoothstep(0.,24.,sdf);
      float pool=vn(river/vec2(47.,82.)+8.)*.7+vn(river/vec2(19.,45.))*.3;
      vec3 shallows=mix(uShallow,vec3(.39,.88,.78),.75);
      vec3 channel=mix(vec3(.043,.37,.49),vec3(.10,.65,.70),smoothstep(.08,.92,pool));
      ${CITY.life==='yulong'||TR.fallsPalette?`shallows=mix(uShallow,uWater,.18);channel=mix(uDeep,uWater,.23+.56*pool);`:''}
      vec3 water=mix(shallows,channel,shoal);
      float drift=vn(vec2(across*.16,along*.075-time*.09));
      // Small broken reflections lie across the current, with room for quiet water between them.
      float ripple=vn(vec2(across*.47,along*1.95-time*.9)+vec2(drift,drift*2.));
      float gleam=smoothstep(.76,.91,ripple)*smoothstep(.43,.76,drift)/(1.+uMpp*2.);
      vec3 pearl=mix(vec3(.55,.94,.92),vec3(.74,.79,.98),smoothstep(.45,.78,drift+uV.z*.08));
      water=mix(water,pearl,gleam*.72);
      vec2 crossDir=vec2(-uDown.y,uDown.x);
      vec2 projCross=vec2(dot(crossDir,uR.xy),-dot(crossDir,uD.xy));
      vec2 projDown=vec2(dot(uDown,uR.xy),-dot(uDown,uD.xy));
      vec2 uv=gl_FragCoord.xy/uScreen+projCross*(drift-.5)*.36/max(uScreen*uMpp,vec2(1.));
      ${CITY.life==='yulong'?`
      float wave=sin(along*2.25+.89*time+2.5*drift);
      uv+=(projCross*(1.9*wave+.6*sin(wave+3.*ripple))+projDown*.44*wave)/max(uScreen*uMpp,vec2(1.));
      `:''}
      vec4 reflection=texture(uRefl,clamp(uv,vec2(0.),vec2(1.)));
      float reflectionAmount=${CITY.life==='yulong'?'.38*(.32+.68*smoothstep(.26,.71,ripple))':CITY.life==='furong'?'.12':'.23'};
      water=mix(water,reflection.rgb,reflection.a*uReflect*reflectionAmount*(1.-smoothstep(1.5,4.,abs(vP.z-uL))));
      ${['yulong','furong'].includes(CITY.life)?`
      // Translucent mineral shoals surround open runs of jade. Broken glints stretch
      // across the river, anchored to the same current as the foam.
      float clearBank=1.-smoothstep(1.3,12.,sdf+1.8*(drift-.5));
      vec2 pebbles=vP.xy*vec2(1.7,2.35)+.14*vec2(drift,.5-drift);
      vec2 pebbleId=floor(pebbles),uvPebble=fract(pebbles)-.5;
      uvPebble-=.21*(vec2(h2(pebbleId+1.),h2(pebbleId+4.))-.5);
      float pebbleDist=length(uvPebble*vec2(.89,1.37));
      float pebble=1.-smoothstep(.19,.30,pebbleDist);
      float gravel=pebble*smoothstep(.32,.76,h2(pebbleId+9.))*(1.-smoothstep(.10,.47,uMpp));
      vec3 shoalCol=mix(vec3(.51,.63,.41),vec3(.74,.77,.51),vn(vP.xy*.28));
      shoalCol=mix(shoalCol,vec3(.80,.82,.63),gravel*.68);
      water=mix(water,shoalCol,.46*clearBank);
      vec2 band=river;
      float undulation=vn(vP.xy*.24+time*.034);
      float longWave=vn(vec2(band.x*.13,band.y*.89+undulation*1.4-time*.18));
      float envelope=vn(vec2(band.x*.52,band.y*.71)+undulation);
      float highlight=line(longWave,.57,uLine*.58)*smoothstep(.57,.76,envelope)*smoothstep(.52,.72,vn(band*.18+5.));
      water=mix(water,vec3(.81,.94,.85),highlight*.49*(1.-smoothstep(.36,.89,uMpp)));
      float shelf=abs(sdf-.34-.19*sin(time*.5+along*.46));
      water=mix(water,vec3(.91,.96,.79),(1.-smoothstep(.05,.19+uMpp*.24,shelf))*smoothstep(.33,.63,drift)*.68);
      `:''}
      water=shallowBed(water,vP.xy,1.-smoothstep(.8,10.,sdf),time);
      float g=vC.r*2.,fall=smoothstep(uFallA*.31,uFallA*1.25,g);
      float churn=clamp(vC.g*uFlowAmt,0.,1.);
      float drop=vC.b;
      ${SCENE.spillways?`
      bool lower=abs(vA.y)<abs(vA.w);
      float toe=lower?vA.y:vA.w;
      float lip=toe+(lower?${SCENE.spillways[0].run.toFixed(2)}:${SCENE.spillways[1].run.toFixed(2)})*(1.+.16*sin(vP.x*.31));
      float tongues=vn(vec2(across*.47,2.4))+.32*vn(vec2(across,along*.22-time*.36));
      fall=smoothstep(-2.8,2.4,lip+2.5*(tongues-.62))*(1.-smoothstep(-1.8,1.5,toe));
      `:''}
      // Broad, attached tongues carry bank colour over the lip. Their narrower
      // white filaments lengthen and split as the water accelerates down the face.
      float course=along-vP.z;
      float crossFlow=across+1.4*(vn(vec2(across*.14,course*.045))-.5);
      float tongue=vn(vec2(crossFlow*.33,4.7))*.68+vn(vec2(crossFlow*.78,8.))*.32;
      float trail=course;
      float ribbon=vn(vec2(crossFlow*.87,trail*.16-time*.73));
      float thread=vn(vec2(crossFlow*2.8+.50*ribbon,trail*.34-time*1.44));
      float sheet=.26+.58*smoothstep(.24,.76,tongue+.09*(ribbon-.5))+.13*drop;
      vec3 transmitted=mix(water,${FALLS_TINT?'uFallsBody':'vec3(.105,.57,.62)'},.40+.33*drop);
      vec3 curtain=mix(transmitted,${FALLS_TINT?'uFallsWhite':'vec3(.80,.94,.90)'},sheet*(.58+.37*drop));
      float silkLine=smoothstep(.53,.81,ribbon+.25*(tongue-.5));
      curtain=mix(curtain,vec3(.98,.99,.92),silkLine*(.31+.42*drop));
      curtain+=vec3(.10,.085,.065)*smoothstep(.68,.89,thread)*sheet/(1.+2.*uMpp);
      float veins=vn(vec2(crossFlow*2.55+.33*vn(vec2(across*.43,trail*.1)),trail*.091-time*.88));
      float fissure=abs(veins-.56);
      float glint=(1.-smoothstep(.025,.112+min(.08,fwidth(fissure)),fissure))*smoothstep(.28,.68,thread);
      curtain=mix(curtain,vec3(.93,.985,.96),.55*glint);
      float crest=(1.-smoothstep(.04,.31,drop))*smoothstep(.10,.52,g)*smoothstep(.48,.75,tongue+.16*ribbon);
      curtain=mix(curtain,vec3(.87,.99,.92),crest*.60);
      // Coherent white boils at impact break into open, downstream foam lace.
      vec2 eddy=river*vec2(.31,.19)-vec2(0.,time*.24);
      vec2 curl=vec2(vn(eddy*.47+2.),vn(eddy*.56+9.));
      eddy+=1.75*curl;
      float bubbles=vn(eddy)*.72+.28*vn(eddy*2.3);
      float impact=smoothstep(.64,.98,churn);
      float froth=smoothstep(.48,.70,bubbles+.31*impact);
      float rim=abs(bubbles-.51);
      float lace=(1.-smoothstep(.012,.055+min(.065,fwidth(rim)),rim))*smoothstep(.38,.72,curl.x);
      vec3 aerated=mix(water,${FALLS_TINT?'uChurnC':'vec3(.48,.85,.81)'},churn*.69);
      water=mix(aerated,vec3(.96,.98,.91),churn*max(froth,.82*lace));
      float reach=1.-pow(max(churn,.0001),.714);
      float rings=reach*25.+1.7*vn(vec2(across*.22,along*.11))+time*(-1.6);
      float crestWave=abs(fract(rings/6.283+.5)-.5);
      float spill=(1.-smoothstep(.016,.067+min(.066,fwidth(crestWave)),crestWave));
      water=mix(water,vec3(.90,.98,.92),spill*smoothstep(.22,.57,churn)*smoothstep(.36,.74,curl.x)*.55);
      float rollers=vn(eddy*2.3+curl)*.54+.46*vn(eddy*4.3);
      float breaker=abs(rollers-.51);
      float foamSkin=(1.-smoothstep(.025,.10+min(.07,fwidth(breaker)),breaker))*smoothstep(.17,.61,bubbles);
      water=mix(water,vec3(.92,.98,.95),foamSkin*smoothstep(.10,.75,churn)*.70);
      float bend=vn(river*vec2(.08,.055)-vec2(0.,time*.045));
      float filament=abs(vn(vec2((across+7.5*bend)*.41,(along-time*1.4)*.093))-.52);
      float seam=1.-smoothstep(.012,.044+min(.06,fwidth(filament)),filament);
      water=mix(water,vec3(.78,.95,.88),seam*smoothstep(.035,.29,churn)*(1.-impact)*smoothstep(.39,.65,bend)*.74);
      ${CITY.life==='yulong'?`float silk=vn(vec2(across*.8,along*.45-time*.73));
      float flick=vn(vec2(across*1.9+silk*.48,along*.54-time*.64));
      curtain=mix(water,mix(vec3(.78,.87,.73),vec3(.97,.98,.90),flick),.41+.46*silk);
      float lipThread=smoothstep(.64,.83,flick)*smoothstep(.24,.65,silk);
      curtain=mix(curtain,vec3(.995,.985,.90),lipThread*.79);
      water=mix(water,curtain,smoothstep(.05,.36,g));
      `:`water=mix(water,curtain,fall);`}
      ${SCENE.spillways?`
      // White boils straddle the impact, with lobes swept forward in the pool.
      float force=vn(vec2(across*.37,5.1))*.6+.4*tongues;
      vec2 sprayUV=vec2(across*.89,(toe-time*.91)*.68);
      float swirl=vn(sprayUV*.48+curl)+.42*vn(sprayUV*1.82+curl.yx);
      float apron=(1.-smoothstep(1.,3.35+3.8*force,toe-2.*(swirl-.68)))*
                  smoothstep(-1.7,-.48,toe+.43*swirl);
      float fizz=vn(sprayUV*3.7+swirl)*.55+vn(sprayUV*8.2-time*.25)*.45;
      float wetFoam=smoothstep(.27,.77,swirl+.37*force+.22*(fizz-.5)-max(toe-.4,0.)*.047);
      vec3 chalk=mix(vec3(.69,.90,.87),vec3(.995,1.,.98),smoothstep(.21,.76,fizz+.25*force));
      water=mix(water,chalk,apron*(.22+.77*wetFoam));
      float lipFoam=smoothstep(-5.,-.8,lip+3.*(tongues-.56))*(1.-smoothstep(.7,4.,lip))*smoothstep(.32,.80,ribbon+.28*(tongues-.54));
      water=mix(water,vec3(.9,.98,.94),lipFoam*.69);
      `:''}
      ${CITY.life==='furong'?`water=mix(water,water*vec3(.29,.46,.66),uCool*.88);
      float amber=pow(max(0.,sin(across*.69+2.*drift)),12.)*smoothstep(.51,.79,ripple)*exp(-sdf*.062);
      water+=uCool*amber*vec3(.68,.30,.065);`:''}
      float shadow=max(smoothstep(.18,.86,shade)*uCast,cloudSh(vP));
      water=mix(water,uShadowC,shadow*.13);
      o=vec4(water,mix(${['yulong','furong'].includes(CITY.life)?'.48':'.82'},.99,smoothstep(0.,8.,sdf)));oN=vec4(.5,.5,1.,7./8.);return;
    }
    ${TR.adriatic?`
    if(sdf<=0.)discard;
    {
      vec2 world=vP.xy; float t=uTime;
      float shelfNoise=vn(world*.019)*.60+vn(world*.053+8.)*.40;
      float shelf=max(0.,sdf*(.69+.68*shelfNoise));
      float depth=smoothstep(3.,118.,shelf);
      vec3 sand=mix(vec3(.64,.83,.70),vec3(.34,.79,.68),shelfNoise);
      float meadow=smoothstep(.49,.70,.64*vn(world*.054)+.36*vn(world*.014+7.));
      sand=mix(sand,vec3(.16,.55,.50),meadow*smoothstep(2.,14.,shelf)*.77);
      // Dappled pebbles and seagrass stay on the bed as the surface moves.
      if(sdf<23.){
        vec2 reef=world*vec2(.71,.86);
        vec3 cobble=cellN(reef+.16*sin(reef.yx));
        float bar=smoothstep(.35,.66,vn(world*.17)+.18*vn(world*.43));
        vec3 bedStone=mix(vec3(.30,.52,.46),vec3(.73,.77,.59),cobble.y);
        bedStone*=.82+.18*smoothstep(.025,.25,cobble.x);
        sand=mix(sand,bedStone,bar*(.25+.44*smoothstep(.15,.82,cobble.y))*(1.-smoothstep(4.,23.,sdf))*(1.-smoothstep(.65,2.,uMpp)));
      }
      vec3 sea=mix(sand,uWater,smoothstep(1.,48.,shelf));
      sea=mix(sea,uDeep,depth*(.81+.17*vn(world*.008)));
      sea+=vec3(.013,.057,.062)*(vn(world/vec2(115.,42.)+vec2(0.,t*.009))-.45);
      // Advect bent cells in world metres. Their webs dissolve with the visibility of the bottom.
      float clearWater=(1.-smoothstep(21.,106.,shelf))*(.49+.51*shelfNoise);
      if(clearWater>.005){
        vec2 p=world/vec2(15.,10.);
        p+=vec2(.40*sin(p.y*1.85+t*.16)+.16*sin(p.x*2.7+p.y),.36*cos(p.x*1.63-t*.12)+.15*sin(p.y*3.1-p.x));
        p+=.70*vec2(vn(p*.56+vec2(t*.052,3.)),vn(p*.65+vec2(9.,-t*.04)));
        float edge=cellN(p).x;
        float aaWidth=clamp(uMpp*.044,.008,.11);
        float core=1.-smoothstep(.011,.042+aaWidth,edge);
        float glow=1.-smoothstep(.025,.155,edge);
        float flicker=.5+.5*vn(p*.7+t*.047);
        sea=mix(sea,vec3(.88,1.,.89),clearWater*flicker*(.32*core+.12*glow));
      }
      vec2 along=vec2(world.x+.24*world.y, world.y-.24*world.x);
      float crest=sin(along.y*1.36+2.2*sin(along.x*.12)+8.*vn(world*.073)-t*1.1);
      float gust=vn(along/vec2(7.5,3.2)-vec2(0.,t*.11));
      float sparkle=smoothstep(.87,.995,crest)*smoothstep(.61,.81,gust)/(1.+uMpp*.91);
      // Broad sky light beneath scattered, short-lived facets tipped towards the sun.
      vec2 sunward=vec2(.90,.435),crosswind=vec2(-sunward.y,sunward.x);
      vec2 sp=vec2(dot(world,sunward),dot(world,crosswind));
      float lightPatch=smoothstep(.21,.83,vn(sp/vec2(105.,38.)+vec2(0.,t*.011)));
      sea=mix(sea,vec3(.21,.69,.78),depth*(.06+.17*lightPatch));
      vec2 gp=sp/vec2(5.4,3.6);vec2 id=floor(gp);
      vec2 local=(fract(gp)-.5-(vec2(h2(id),h2(id+2.1))-.5)*.50)*vec2(5.4,3.6);
      float flash=smoothstep(.44,.98,sin(t*(.72+.63*h2(id+7.))+6.283*h2(id+9.)));
      float aaGlint=.30*uMpp;
      float streak=1.-smoothstep(.04,.16+aaGlint,abs(local.y+.08*local.x*local.x));
      streak*=1.-smoothstep(.15,.90+aaGlint,abs(local.x));
      float gleam=streak*flash*smoothstep(.54,.82,h2(id+11.))*lightPatch;
      float beam=exp(-pow(abs(world.x+.43*world.y-64.+8.*sin(world.y*.039))/64.,2.));
      float broken=smoothstep(.54,.80,vn(sp/vec2(5.6,1.55)+vec2(.25*sin(sp.y*.16),t*.23)));
      float glitter=beam*smoothstep(.60,.98,crest)*broken;
      sea=mix(sea,vec3(.67,.89,.88),.16*beam*depth+.10*glitter);
      sea=mix(sea,vec3(1.,.98,.84),clamp(sparkle*.23+gleam*(.80+.42*beam)+glitter*.84,0.,.98));

      float evening=smoothstep(.35,.8,uWarm);
      float lane=exp(-pow(abs(world.x+.32*world.y-72.)/78.,2.));
      sea=mix(sea,vec3(.98,.68,.37),lane*evening*(.12+.62*sparkle));
      vec4 mirror=texture(uRefl,gl_FragCoord.xy/uScreen+vec2((gust-.5)*.004,0.));
      sea=mix(sea,mirror.rgb,mirror.a*.18*(1.-smoothstep(1.,22.,sdf)));
      // Successive swell fronts bend towards the shallows and bunch up as they slow.
      vec2 swellDir=vec2(.80,.60);
      vec2 dx=dFdx(world),dy=dFdy(world);
      vec2 grad=(dFdx(sdf)*vec2(dy.y,-dy.x)+dFdy(sdf)*vec2(-dx.y,dx.x))/(dx.x*dy.y-dx.y*dy.x);
      float exposure=smoothstep(-.60,.84,dot(grad,swellDir));
      if(sdf<100.){
        float offshore=smoothstep(3.,96.,sdf);
        float shelter=smoothstep(-32.,135.,world.x)*smoothstep(30.,150.,world.y);
        float bend=.34*vn(world*.031)+.15*sin(dot(world,vec2(.036,-.019)));
        float phase=(.83*sdf+.17*dot(world,swellDir))/23.+.34*log(1.+sdf*.17)+bend+t*.145;
        float group=.5+.5*cos(phase*2.14+2.8*vn(world*.014)-t*.09);
        float setStrength=(.45+.55*group)*(.32+.68*exposure)*(1.-.68*shelter)*(1.-offshore);
        float rough=vn(world*.29+vec2(t*.18,0.));
        float offset=fract(phase+.5+.045*(rough-.5))-.5;
        float face=1.-smoothstep(.025,.23,abs(offset+.068));
        float trough=1.-smoothstep(.035,.24,abs(offset+.275));
        sea*=1.-.19*trough*setStrength;
        sea=mix(sea,vec3(.13,.80,.69),.52*face*setStrength);
        // A bright curling lip leads a wider, perforated trail of spent foam.
        float breaker=setStrength*(1.-smoothstep(23.,68.,sdf));
        float tongues=vn(world*.105+vec2(0.,t*.14));
        float spill=smoothstep(.28,.68,tongues+.21*(group-.5));
        float swash=1.-smoothstep(.45,2.4+1.3*cos(6.283*phase),sdf);
        if((breaker*spill>.001 && offset>-.14 && offset<.47) || swash>.001){
          // Stretch the foam along the swell. Two curling scales carve irregular pools into its back.
          vec2 drift=vec2(dot(world,vec2(-.60,.80)),dot(world,swellDir)+t*.76);
          vec2 foamUV=drift*vec2(.47,.71);
          foamUV+=vec2(.73*sin(foamUV.y*1.21+3.*rough),.59*sin(foamUV.x*.93+4.*tongues));
          float curls=vn(foamUV*1.6+3.);
          float grain=vn(foamUV*4.2+1.9);
          vec2 warped=foamUV+.64*vec2(curls,grain*.44+rough);
          float gap=cellN(warped).x;
          float lace=1.-smoothstep(.045,.21+min(.10,uMpp*.10),gap);
          float torn=offset+.045*(curls-.5)+.021*(grain-.5);
          float lip=1.-smoothstep(.008,.043+min(.025,uMpp*.009),abs(torn));
          float skirt=smoothstep(-.032,.05,torn)*(1.-smoothstep(.08,.17+.18*tongues+.08*curls,torn));
          float filaments=(1.-smoothstep(.035,.19,abs(curls-.48)))*smoothstep(.07,.38,gap);
          float mottling=.42+.58*grain;
          float wash=skirt*(.14+.64*lace+.32*filaments*mottling);
          float waterline=1.-smoothstep(.012,.056,abs(torn+.057));
          sea*=1.-.18*waterline*breaker*spill;
          float foam=breaker*spill*(lip*(.74+.30*grain)+wash)+swash*(.19+.32*lace+.16*filaments);
          // Individual bubble rims and pinpricks resolve as the camera approaches.
          float close=1.-smoothstep(.12,.43,uMpp);
          if(close>.001){
            vec2 bubbles=warped*2.65+vec2(.18*t,0.);
            vec2 tile=floor(bubbles),q=fract(bubbles)-.5;
            q-=(vec2(h2(tile+7.),h2(tile+13.))-.5)*.44;
            float radius=mix(.075,.23,h2(tile+21.));
            float dist=length(q);
            float aaBubble=clamp(uMpp*1.15,.019,.15);
            float rim=1.-smoothstep(.015,.045+aaBubble,abs(dist-radius));
            float pin=1.-smoothstep(.025,.075+aaBubble,length(q+radius*.56));
            float cluster=smoothstep(.26,.68,curls)*(.3+.7*grain);
            float residue=smoothstep(.015,.095,torn)*(1.-smoothstep(.15,.33+.09*tongues,torn));
            foam+=close*cluster*(.54*rim+.58*pin)*(residue*breaker*spill+.39*swash);
          }
          sea=mix(sea,mix(uFoam,vec3(.99,1.,.95),.72),clamp(foam,0.,.98));
        }
      }
      o=vec4(sea,1.);oN=vec4(.5,.5,1.,7./8.);return;
    }
    `:SCENE.meta.sea?`
    // the sea (a place with a coastline): turquoise at the cliff foot, cobalt offshore, a slow swell, small drawn
    // wavelets drifting with it, sun glitter in patches, and white water breathing along the foot of the cliff
    if(sdf<=0.)discard;
    {
    float sw=max(aa(.5,shade)*uCast,cloudSh(vP));
    vec2 wind=normalize(vec2(.13,-1.)),side=vec2(-wind.y,wind.x);
    vec2 sq=vec2(dot(vP.xy,side),dot(vP.xy,wind));
    float swell=vn(sq/vec2(46.,19.)-vec2(0.,uTime*.05))*.65+vn(sq/vec2(13.,6.)-vec2(0.,uTime*.11))*.35;
    vec3 sea=mix(uShallow,uWater,smoothstep(.4,7.,sdf));
    sea=mix(sea,uDeep,smoothstep(6.,40.,sdf)*(.8+.2*swell));
    sea*=.94+.11*swell;
    vec4 rf=texture(uRefl,gl_FragCoord.xy/uScreen+vec2((swell-.5)*.006,0.));
    sea=mix(sea,rf.rgb,rf.a*uReflect*.2*(1.-smoothstep(3.,30.,sdf)));
    // Lines of wind ruffle the surface in patches. Both the crests and their breaks travel in sea coordinates.
    vec2 ws=sq+vec2(0.,uTime*.52);
    float bend=vn(ws/vec2(12.,9.))-.5;
    float crest=.5+.5*cos(ws.y*2.65+8.2*bend+1.4*sin(ws.x*.42+ws.y*.18));
    float ruffle=vn(ws/vec2(4.8,2.1))+ .16*vn(ws*.93);
    float stroke=smoothstep(.77,.98,crest)*smoothstep(.62,.91,ruffle)/(1.+uMpp*1.7);
    sea=mix(sea,mix(uFoam,uWater,.36),stroke*.25*smoothstep(1.8,7.,sdf));
    float glit=crest*vn(ws/vec2(1.7,.82));
    float evening=smoothstep(.35,.8,uWarm);
    float glintLane=exp(-pow(abs(vP.x+.39*vP.y+22.+8.*(swell-.5))/33.,2.));
    vec3 gleam=mix(vec3(1.,.98,.9),vec3(1.,.75,.41),evening);
    sea=mix(sea,gleam,evening*glintLane*(.09+.42*stroke));
    sea=mix(sea,gleam,smoothstep(.60,.83,glit)*(.08+.26*evening*glintLane)/(1.+uMpp*3.)*(1.-sw));
    float breathe=.5+.5*sin(uTime*.75+dot(vP.xy,vec2(.21,.13))+3.*vn(vP.xy*.2));
    float lace=vn(vP.xy*1.2+vec2(uTime*.18,0.))*.7+vn(vP.xy*3.1-uTime*.3)*.3;
    float wash=(1.-smoothstep(.0,.8+1.2*breathe,sdf-.1))*smoothstep(.22,.6,lace+.25);
    sea=mix(sea,mix(uShallow,uFoam,.55),(1.-smoothstep(.0,4.5,sdf))*.35);
    ${HYDRO?`
    // Broken parallel crests follow signed distance from the actual coast.
    float comb=vn(vP.xy*.23+vec2(.19,-.17)*uTime);
    float surge=sdf+.82*comb+1.3*vn(vP.xy*.12)+.53*sin(uTime*.62);
    float crestBand=smoothstep(.75,.97,cos(1.51*surge+uTime*1.6));
    float breakage=smoothstep(.45,.82,.6*comb+.4*lace);
    sea=mix(sea,uFoam,(.46*crestBand+.21)*breakage*(1.-smoothstep(3.,13.,sdf)));
    `:''}
    sea=mix(sea,uFoam,wash*.9);
    sea=mix(sea,uShadowC,sw*.3);
    o=vec4(sea,.97);oN=vec4(.5,.5,1.,7./8.);return;
    }
    `:''}
    ${TR.karst?`
    if(sdf<=0.)discard;
    vec2 run=length(vN.xy)>.1?normalize(vN.xy):uDown,across=vec2(-run.y,run.x);
    vec2 q=vec2(dot(vP.xy,across),dot(vP.xy,run));
    float riverSwell=vn(q/vec2(34.,110.)-vec2(0.,uTime*.025));
    vec3 jade=mix(uShallow,mix(uWater,uDeep,.22+.48*riverSwell),smoothstep(0.,65.,sdf));
    float wind=vn(vec2(q.x*.19,q.y*.62-uTime*.38)+riverSwell*1.8);
    vec4 reflected=texture(uRefl,gl_FragCoord.xy/uScreen+vec2((wind-.5)*.003,.0015*riverSwell));
    jade=mix(jade,reflected.rgb,.47*reflected.a);
    jade=mix(jade,vec3(.76,.86,.73),smoothstep(.73,.92,wind)*smoothstep(.36,.79,riverSwell)*.46/(1.+uMpp*.3));
    o=vec4(jade,.97);oN=vec4(.5,.5,1.,7./8.);return;
    `:''}
    if(sdf<=0.)discard;float dd=sdf,sw=max(aa(.5,shade)*uCast,cloudSh(vP));
    vec3 wc=mix(uShallow,uWater,aa(uDeepAt*.12,dd));wc=mix(wc,uDeep,aa(uDeepAt*.42,dd));
    if(uWeather.z>.5&&uIce<.5){
      // Tiny pools are often shallower than the first depth threshold.
      // Mix the supplied pigment through the shallows as well as the bed.
      float depth=smoothstep(0.,max(2.,uDeepAt*.88),dd);
      vec3 shallow=mix(uShallow,uWater,.28+.53*uWeather.w);
      vec3 body=mix(shallow,mix(uWater,uDeep,.64),depth);
      body*=1.05-.19*depth;
      vec2 wind=vec2(.79,.61),p=vec2(dot(wind,vP.xy),dot(vec2(-wind.y,wind.x),vP.xy));
      float ripple=vn(p*vec2(.23,1.17)+vec2(.034,-.19)*uTime);
      float wave=vn(p*vec2(.073,.22)+vec2(0.,.045)*uTime);
      float glint=vn(p*vec2(.61,4.3)+ripple*1.6-vec2(0.,.31)*uTime);
      float grazing=pow(max(0.,1.-abs(uV.z)),2.);
      vec2 bend=vec2(ripple-.5,glint-.5)*vec2(.005,.012);
      vec4 echo=texture(uRefl,gl_FragCoord.xy/uScreen+bend);
      float match=1.-smoothstep(1.,3.,abs(vP.z-uL));
      vec3 skylit=mix(uSkyC,echo.rgb,echo.a*match);
      float glass=(.18+.54*grazing+wave*.25)*uReflect;
      body=mix(body*vec3(.77,.92,.98),skylit,glass);
      float streak=smoothstep(.64,.89,glint)*smoothstep(.48,.73,wave+.24*ripple);
      body+=vec3(.23,.22,.17)*streak*(1.-.7*uWeather.y)/(1.+uMpp*2.);
      body+=vec3(.11,.12,.10)*smoothstep(.66,.91,wave+.14*ripple);
      // A riser between disconnected surfaces shows a darker bank. Do
      // not paint a cataract simply because the heights are far apart.
      vec3 normal=normalize(cross(dFdx(vP),dFdy(vP)));
      float bank=max(smoothstep(.14,.55,vC.r*2.),1.-smoothstep(.57,.89,abs(normal.z)));
      vec3 bankTint=rockAt(e);
      float footing=smoothstep(.06,.38,abs(vP.z-uL));
      bankTint=mix(mix(uShallow,bankTint,.43),bankTint,footing);
      float side=.73+.31*abs(dot(normal,uSun))+.045*(ripple-.5);
      body=mix(body,bankTint*side,bank);
      body=mix(body,uShadowC,sw*.33);
      body=skylight(body,vP,vec3(0.,0.,1.),1.-sw);
      float alpha=mix(.56,.96,smoothstep(0.,3.,dd));
      o=vec4(body,max(alpha,bank*.85));oN=vec4(.5,.5,1.,7./8.);return;
    }
    vec2 fl=vN.xy;float moving=step(.5,length(fl));if(moving<.5)fl=vec2(1.,0.);vec2 pr=vec2(-fl.y,fl.x);
    float ph=fract(uTime*.09),wt=abs(1.-2.*ph),ls=log2(max(uMpp*30.,1.)),S0=exp2(floor(ls)),fz=fract(ls);
    vec2 o1=fl*ph*uFlowSpeed*11.*moving,o2=fl*fract(ph+.5)*uFlowSpeed*11.*moving;
    float st=mix(mix(flowAt(vP.xy-o2+31.,fl,pr,S0),flowAt(vP.xy-o1,fl,pr,S0),wt),mix(flowAt(vP.xy-o2+31.,fl,pr,S0*2.),flowAt(vP.xy-o1,fl,pr,S0*2.),wt),fz);
    // the reflection: the ground folded about the water, drawn beforehand; a little wobble from the same streaks
    vec2 suv=gl_FragCoord.xy/uScreen+vec2((vn(vP.xy/9.+uTime*.3)-.5)*.004,0.);vec4 rf=texture(uRefl,suv);
    vec3 refl=mix(uSkyC,mix(rf.rgb,wc,.3),rf.a);float rlv=1.-smoothstep(1.5,4.,abs(vP.z-uL));   // the mirror is folded at one level: none on water well above it
    wc=mix(wc,refl,rlv*(uReflect*rf.a*(.28+.3*smoothstep(0.,uDeepAt*.3,dd))+uReflect*(1.-rf.a)*.16));
    // falling water (vC.r: the surface's steepness, vC.g: churn below a falls): a white falls lit by the sun with lines
    // running down it, white water and foam patches spreading below it, sparse foam on rapids
    float g=vC.r*2.,ch=vC.g*uFlowAmt,fs=aa(.5,smoothstep(uFallA*.55,uFallA*1.3,g)),rp=smoothstep(.05,.25,g)*(1.-fs);
    st*=mix(uCalm,1.,smoothstep(.0,.04,g))*(1.+rp*1.5);
    vec2 waterUV=vec2(dot(vP.xy,pr),dot(vP.xy,fl));
    float swell=vn(waterUV*vec2(.14,.28)-vec2(0.,uTime*.075));
    float glint=vn(waterUV*vec2(.96,3.6)+swell*2.-vec2(0.,uTime*.42));
    wc=mix(wc,vec3(.16,.64,.67),.27*smoothstep(.20,.72,swell));
    wc=mix(wc,vec3(.63,.87,.88),.23*smoothstep(.71,.88,glint)*smoothstep(.36,.68,swell));
    float sheen=vn(vec2(dot(vP.xy,pr)*.038,dot(vP.xy,fl)*.09-uTime*.10));
    wc=mix(wc,vec3(.13,.69,.72),.19*smoothstep(.22,.72,sheen));
    wc=mix(wc,mix(vec3(.41,.88,.86),vec3(.65,.77,.93),sheen),.35*st);
    wc=mix(wc,uShadowC,sw*.25);wc=mix(wc,uFoam,st*.31*(1.-fs));
    wc=shallowBed(wc,vP.xy,1.-smoothstep(.9,10.,dd),uTime*uFlowSpeed);
    wc=skylight(wc,vP,vec3(0.,0.,1.),1.-sw);
    float op=mix(.42,.95,smoothstep(0.,uDeepAt*.5,dd));
    if(fs+ch+rp>.001){
      vec3 wn=normalize(cross(dFdx(vP),dFdy(vP)));if(wn.z<0.)wn=-wn;float kf=min(1.12,max(0.,dot(wn,uSun))/uSun.z*.35+.84-sw*.12);
      float lx=log2(max(uMpp*4.,.05)),SX=exp2(floor(lx)),ac=dot(vP.xy,pr)/SX,al=(dot(vP.xy,fl)-vP.z*1.2-uTime*7.)/(SX*7.),id=floor(ac);
      float fln=line(fract(ac)+(h1(id*3.7)-.5)*.5,.5,uLine*.5)*step(.42,vn(vec2(id*1.93,al+h1(id)*9.)))*(.55+.45*smoothstep(.3,.7,g));
      vec3 fc=mix(lit(uFoam,kf),mix(uWater,uFoam,.12),fln*.9);
      float n1=vn((vP.xy-fl*uTime*1.3)/2.6),n2=vn((vP.xy-fl*uTime*2.1)/.9+7.),fm=n1*.65+n2*.35,th=1.08-max(ch*.8,rp*.42),fw=aa(th,fm);
      vec3 foam=mix(lit(uFoam,.96-sw*.15),uInkWater,line(fm,th,uLine*.45)*.55);
      float ae=max(ch,rp*.25);wc=mix(wc,mix(uShallow,uFoam,.45),ae*.65);op=max(op,ae*.97);   // churned water is full of air: pale and opaque
      wc=mix(wc,foam,fw*(1.-fs));wc=mix(wc,fc,fs);op=max(op,max(fs,fw*.96));
      o=vec4(wc,op);oN=vec4(.5,.5,1.,fs>.5?6./8.:7./8.);return;}
    o=vec4(wc,op);oN=vec4(.5,.5,1.,7./8.);return;}
  if(uMirror>.5&&vP.z<uL+.3)discard;          // the mirror image only shows what stands above the water
  if(uMirror<.5&&sdf>uDeepAt*.55){            // deep under the water the bed hardly shows: its plain colour, none of the rock work
    o=vec4(mix(texture(uRamp,vec2(clamp((e-uLow)/(uHigh-uLow),0.,1.),.75)).rgb,uBedC,.55)*.75,1.);oN=vec4(.5,.5,1.,1./8.);return;}
  vec3 fn=normalize(cross(dFdx(vP),dFdy(vP)));if(fn.z<0.)fn=-fn;
  vec3 n=uFlat>.5?fn:normalize(vN);
  float sh=max(aa(.5,shade)*uCast,cloudSh(vP)),direct=max(0.,dot(n,uSun))/uSun.z*(1.-sh);vec2 sxy=normalize(uSun.xy);
  float k=direct*.72+.28*(.45+.55*n.z)+.17*max(0.,-dot(n.xy,sxy))*(1.-min(1.,direct));
  // rock where the ground is steep (from the gently smoothed slope, so the edge stays clean)
  float rk=aa(.5,smoothstep(uSteep0,uSteep1,slope));
  float var=(h1(vSeed*.137+3.1)-.5)*uFacetVar;
  vec3 rock=rockAt(e)*(1.+var);
  // blocks at two sizes that cross-fade with zoom, so a bed stays about a dozen pixels tall
  vec3 ns=normalize(vN);float lb=log2(max(uMpp*uBlockPx,2.5)/2.5),L0=floor(lb),fb=lb-L0,SA=2.5*exp2(L0);
  // walls facing along x use y as the across coordinate and the other way round; the two are blended by facing
  float wx=pow(abs(ns.x),4.),wy=pow(abs(ns.y),4.),ws=wx/max(wx+wy,1e-5),hx=vP.y*(ns.x<0.?-1.:1.),hy=-vP.x*(ns.y<0.?-1.:1.);
  float bt=0.,bl=0.,bp=0.;
  if(rk>.002){                                 // the rock work only where there is rock
    float ta,la,pa,tb,lb2,pb,tc,lc,pc,td,ld,pd;rockAt2(vP,hx,SA,ta,la,pa);rockAt2(vP,hx,SA*2.,tb,lb2,pb);rockAt2(vP,hy,SA,tc,lc,pc);rockAt2(vP,hy,SA*2.,td,ld,pd);
    bt=mix(mix(tc,td,fb),mix(ta,tb,fb),ws);bl=mix(mix(lc,ld,fb),mix(la,lb2,fb),ws);bp=mix(mix(pc,pd,fb),mix(pa,pb,fb),ws);}
  rock*=1.+bt*uBlockVar;rock=mix(rock,bt>0.?rock*vec3(1.05,1.,.86):rock*vec3(1.,.9,.92),min(1.,abs(bt))*uBlockHue);
  vec3 ground=texture(uRamp,vec2(clamp((e-uLow)/(uHigh-uLow),0.,1.),.75)).rgb*(1.+var*.35);
  float gp=vn(vP.xy/70.)*.7+vn(vP.xy/24.)*.3;ground*=1.-uPatch*(aa(.6,gp)*.07-(1.-aa(.38,gp))*.045);
  if(!${SCENE.rice?'true':'false'} && vC.a>.004){
    float pigment=aa(.5,vC.a);
    if(uWeather.x>.5){
      float feather=vn(vP.xy*.69)*.16+vn(vP.xy*2.)*.05;
      pigment=smoothstep(.24,.78,vC.a+feather-.105);
    }
    ground=mix(ground,vC.rgb/vC.a,pigment*.75);
  }
  float rd=-sdf+(vn(vP.xy/16.)-.5)*uRipReach*.7;ground=mix(ground,uRipC,uRipMix*(1.-aa(uRipReach*.55,rd))*(1.-smoothstep(.2,.45,slope)));
  ${TR.turf?`
  // Broad olive and sunlit washes survive at map scale. Mipmapped brush marks
  // emerge at walking scale and stay attached to the bank through camera turns.
  vec2 lawn=vP.xy;
  float broad=vn(lawn*.11+gp*2.8);
  float meadowTone=broad*.57+vn(lawn*.48+broad)*.35+vn(lawn*1.8)*.08;
  float turf=(1.-rk)*(1.-smoothstep(-.7,.1,sdf))*smoothstep(.018,.075,ground.g-ground.r+.025)*smoothstep(.02,.12,ground.g-ground.b);
  vec3 turfBase=mix(ground,ground*vec3(.70,.88,.65),.35+.65*smoothstep(.32,.64,meadowTone));
  turfBase=mix(turfBase,vec3(.82,.85,.52),.30*(1.-smoothstep(.24,.55,meadowTone)));
  vec2 tileUV=(lawn+vec2(broad,gp)*2.8)/${LAWN_SPAN.toFixed(1)};
  vec4 marks=texture(uTurf,tileUV);
  ground=mix(ground,turfBase+(marks.rgb-marks.a*turfBase)*(.50+.45*broad),turf);
  `:''}
  float snow=aa(uSnowAt,e+(vn(vP.xy/22.)-.5)*30.);
  ${TR.snowFaces?`
  // Snow collects on shelves. Exposed ribs remain visible up to the summit.
  float drift=vn(vP.xy/41.+vP.z/93.)*.65+vn(vP.xy/11.)*.35;
  float shelf=normalize(vN).z+.22*(drift-.5)-.055*normalize(vN).x;
  snow=smoothstep(uSnowAt-145.,uSnowAt+145.,e+140.*(drift-.5))*smoothstep(.34,.69,shelf);
  vec3 snowfield=mix(vec3(.75,.85,.93),uSnowC,.44+.52*drift);
  ground=mix(ground,snowfield,snow);rock=mix(rock,snowfield,snow*.99);
  bl*=1.-snow*.92;bp*=1.-snow*.9;
  `:`ground=mix(ground,uSnowC,snow);rock=mix(rock,uSnowC,snow*.55);`}
  ${TR.karst?`
  // Long pale ribs break through wooded limestone slopes.
  float rib=vn(vec2(dot(vP.xy,vec2(.78,.62))*.068,vP.z*.011)+vn(vP.xy*.012));
  rock=mix(vec3(.19,.36,.27),rock,smoothstep(.31,.77,rib));
  ground*=.88+.19*vn(vP.xy*.1+vn(vP.xy*.012));
  `:''}
  if(uWet>0.){ground=mix(ground,vec3(.34,.36,.49),.2*uWet);rock=mix(rock,vec3(.34,.36,.49),.2*uWet);}
  float bedW=aa(0.,sdf);ground=mix(ground,mix(ground,uBedC,.55)*(1.-.25*smoothstep(0.,uDeepAt*.4,sdf)),bedW);   // the river bed, seen through the water
  vec3 col=mix(bands(ground,k),bandsR(rock,k),rk*(1.-bedW*.6));
  ${TR.snowFaces?`
  float sunFace=clamp(dot(normalize(vN),uSun),-.6,1.);
  vec3 alpineBase=mix(ground,rock,smoothstep(uSteep0,uSteep1,slope));
  vec3 blueShade=alpineBase*vec3(.61,.72,.88)+vec3(.038,.045,.07);
  vec3 sunlight=alpineBase*vec3(1.06,1.025,.975);
  col=mix(blueShade,sunlight,smoothstep(-.35,.78,sunFace)*(1.-.4*sh));
  // Broad cut-paper facets, drift lips and two sizes of split brush stroke.
  // Both stroke fields are in world metres and follow the fall of the rock.
  vec3 sn=normalize(vN);
  vec2 brush=vec2(vP.x*.82-vP.y*.57+vP.z*.29, vP.z*.92+vP.y*.34+vP.x*.21);
  float driftEdge=vn(vP.xy*.13+vP.z*.041)*.64+vn(brush*.46)*.36;
  float exposed=smoothstep(.18,.61,slope+.48*(driftEdge-.5));
  float snowy=smoothstep(.22,.65,snow+.40*(driftEdge-.5));
  float lightBand=smoothstep(.17,.26,sunFace+.21*(driftEdge-.5));
  vec3 exposedCol=mix(vec3(.31,.38,.49),vec3(.64,.67,.72),lightBand);
  vec3 fieldCol=mix(vec3(.63,.75,.86),vec3(.985,.969,.914),lightBand);
  col=mix(col,mix(exposedCol,fieldCol,snowy),.79);
  float cleft=vn(brush*vec2(.28,.085)+vn(brush*.12)*1.2);
  col=mix(col,vec3(.27,.37,.52),exposed*(1.-snowy*.88)*smoothstep(.52,.65,cleft)*.65);
  float broadInk=alpineBrush(brush/vec2(4.8,8.6)+vec2(vn(brush*.085)*1.34,vn(brush*.13)*.43),3.1);
  float fineInk=alpineBrush(brush/vec2(1.15,3.3)+vec2(vn(brush*.22)*.38,0.),13.7);
  float inkAmount=exposed*(1.-snowy*.72)*(.64*broadInk+.48*fineInk);
  col=mix(col,vec3(.19,.29,.43),clamp(inkAmount,0.,.84));
  float driftLip=(1.-smoothstep(.018,.11,abs(snow-.47)))*smoothstep(.39,.57,driftEdge);
  col=mix(col,vec3(.98,.965,.91),.69*driftLip);
  if(uWarm>.5){
    float firstLight=smoothstep(uHigh-760.,uHigh-220.,e)*smoothstep(-.08,.75,normalize(vN).x+.18);
    col=mix(col,col*vec3(.78,.78,.91),.55);
    col=mix(col,vec3(.99,.71,.56),firstLight*.73);
  }
  `:''}
  ${TR.karst?`
  float crag=smoothstep(uSteep0,uSteep1,slope);
  float green=vC.a*smoothstep(.028,.10,vC.g-vC.r);
  float leaf=vn(vP.xy/11.)*.58+vn(vP.xy/4.)*.22+vn(vP.xy/33.)*.20;
  vec3 grove=mix(vec3(.19,.39,.30),vec3(.47,.61,.35),smoothstep(.26,.70,leaf));
  ground=mix(ground,grove,green*.82);
  vec3 mineral=mix(rock,vec3(.64,.66,.56),.22);
  vec3 hill=mix(ground,mineral,crag*(.60+.28*vn(vP.xy/37.)));
  col=lit(hill,clamp(.57+.56*dot(normalize(vN),uSun)-sh*.17,.32,1.12));
  `:''}
  col=mix(col,mix(col,uLightC,.35),rk*max(bp,0.)*.5);col=mix(col,col*vec3(.78,.7,.72),rk*max(-bp,0.)*.6);
  // Let the strata carry the rock texture at close range. Full-strength
  // grid lines on a lit slope compete with the outline of every structure.
  float jointInk=mix(1.,.55-.23*uZoomF,uWeather.x);
  col=mix(col,uInkRock,rk*bl*uBlockInk*(.45+.55*uZoomF)*jointInk);
  ${TR.sandstone?`
  // The bedding follows gently tilted elevation planes around both river banks.
  float wall=smoothstep(.18,.86,slope)*(1.-bedW);
  float level=vP.z+.039*vP.x-.013*vP.y+3.4*vn(vP.xy*.015);
  float bed=level/34.+.09*sin(level*.105);
  float seam=abs(fract(bed+.5)-.5);
  float width=clamp(fwidth(bed),.007,.10);
  float course=1.-smoothstep(.015,.036+width,seam);
  float exposure=clamp(.33+.86*dot(n,uSun)-.42*sh,0.,1.);
  float grain=vn(vP.xy*.035+vP.z*.005);
  vec3 face=mix(col,col*vec3(.79,.78,.89)+vec3(.035,.005,.048),.52*(1.-exposure));
  face=mix(face,vec3(.37,.195,.205),course*(.20+.20*grain));
  float lip=1.-smoothstep(.018,.055+width,abs(fract(bed+.44)-.5));
  face=mix(face,vec3(.99,.74,.48),lip*(.13+.28*exposure));
  float fine=level*.27+.40*sin(vP.x*.023+vP.y*.017);
  float lamina=1.-smoothstep(.025,.11+fwidth(fine),abs(fract(fine)-.5));
  face*=1.-.16*lamina*smoothstep(.33,.8,grain)*(1.-smoothstep(.20,.5,fwidth(fine)));
  col=mix(col,face,wall);
  `:''}
  float rv2=smoothstep(uSteep0,uSteep1,slope);
  col=mix(col,uInkRock,line(rv2,.5,uLine*(.45+.3*vn(vP.xy/40.)))*${TR.snowFaces||TR.karst||TR.sandstone?'.05':'.8'});
  // stipple on open ground, a little denser in the shade
  float lv=log2(uMpp*7.),l0=floor(lv),fr=lv-l0,dens=.32+.3*(1.-aa(.9,k));
  float sd=mix(dots(vP.xy,exp2(l0),dens,.75),dots(vP.xy+31.7,exp2(l0+1.),dens,.75),fr);
  col=mix(col,uDot,sd*(1.-rk)*.55*uDots*(1.-snow));
  float ls=log2(max(uMpp*24.,1.)),S0=exp2(floor(ls)),sl=mix(sandAt(vP.xy,S0),sandAt(vP.xy,S0*2.),fract(ls));
  float pl=line(gp,.6,uLine*.5)*smoothstep(.42,.6,vn(vP.xy/34.+4.));                  // broken outlines round the darker patches
  col=mix(col,uInkGround,(1.-rk)*(1.-snow)*(1.-bedW)*max(sl*.5,pl*.4)*uSandInk*(.4+.6*uZoomF));
  ${SCENE.park?`
  // Corduroy and old edge cuts live in plot metres. Fade fine grooves as their
  // footprint falls below a pixel, keeping the overview clean.
  float roll=vn(vP.xy*.10+vn(vP.xy*.042));
  float sunlit=clamp(dot(normalize(vN),uSun),0.,1.);
  float cut=smoothstep(.21,.43,slope+.12*(roll-.45));
  vec3 powder=mix(vec3(.70,.83,.91),vec3(.985,.972,.934),smoothstep(.40,.89,sunlit+.19*(roll-.5)));
  powder=mix(powder,vec3(.51,.68,.80),cut*.55);
  float outside=max(smoothstep(35.,55.,-vP.x),smoothstep(58.,65.,vP.x));
  float ice=alpineBrush(vec2(vP.x*.62+vP.y*.29,vP.z*.51+vP.y*.14),12.);
  powder=mix(powder,vec3(.44,.61,.75),outside*(.12+.68*cut)*ice);
  vec2 ski=vP.xy;
  float stripe=.5+.5*cos((ski.x+.10*ski.y+.38*sin(ski.y*.06))*39.);
  powder*=1.-stripe*.026*(1.-smoothstep(.028,.17,uMpp))*(1.-outside);
  float tracks=0.;
  for(int j=0;j<9;j++){
    float f=float(j),axis=-39.+f*9.4+2.1*sin(ski.y*.093+f*2.6)+1.3*sin(ski.y*.056+1.8*f);
    float dist=abs(ski.x-axis),aaW=clamp(fwidth(ski.x)*.65,.025,.25);
    tracks=max(tracks,(1.-smoothstep(.045,.045+aaW,dist))*(.16+.56*smoothstep(.24,.73,vn(vec2(f*3.7,ski.y*.055)))));
  }
  powder=mix(powder,vec3(.54,.66,.79),smoothstep(.1,.8,vA.x)*.58);
  col=mix(powder,vec3(.55,.70,.78),tracks*.47);
  if(uWarm>.5)col=mix(col,col*vec3(1.03,.86,.87)+vec3(.045,.032,.026),.8);
  `:''}
  ${['yulong','furong'].includes(CITY.life)?`
  // A warmer limestone face catches sun across the blue shadow of the clefts.
  float exposure=smoothstep(.38,1.12,slope)*(.80+.20*vn(vP.xy*.19));
  vec2 cliff=vec2(vP.x*.83+vP.y*.46,vP.z+.11*vP.x);
  vec2 fissureUv=cliff/vec2(5.1,10.4)+vec2(.16*vn(cliff*.23),.19*vn(cliff*.093));
  vec3 fissure=cellN(fissureUv);
  float breakInk=1.-smoothstep(.013,.033+uMpp*.026,fissure.x);
  vec3 stone=mix(vec3(.43,.49,.53),vec3(.85,.77,.60),smoothstep(.15,.9,.41+.60*dot(n,uSun)+.22*(fissure.y-.5)));
  stone=mix(stone,vec3(.28,.35,.39),breakInk*(.06+.52*smoothstep(.46,.72,vn(cliff*.211))));
  ${CITY.life==='furong'?`
  // Interrupted sediment shelves and damp streaks run through the same cliff facets.
  float bedding=cliff.y*.48+cliff.x*.073+vn(cliff*.19)*.34+.46*sin(cliff.x*.095);
  float shelf=fract(bedding);
  float joint=smoothstep(.34,.70,vn(vec2(cliff.x*.17,floor(bedding)*2.)));
  float cut=(1.-smoothstep(.016,.085+min(.07,fwidth(bedding)),shelf))*joint;
  float cap=smoothstep(.82,.96,shelf)*joint;
  float runoff=vn(cliff*vec2(.62,.10)+vn(cliff*.14))*.67+.33*vn(cliff*vec2(1.25,.24));
  stone=mix(stone,vec3(.32,.40,.405),smoothstep(.48,.84,runoff)*.44+.4*cut);
  stone=mix(stone,vec3(.92,.84,.67),cap*.43);
  float damp=vn(cliff*.19+fissure.y)*.59+.41*runoff+.20*joint;
  float colony=smoothstep(.64,.79,damp+.15*vn(cliff*2.2))*smoothstep(.20,.64,runoff);
  vec3 moss=mix(vec3(.19,.34,.23),vec3(.54,.65,.29),smoothstep(.31,.77,vn(cliff*1.4)+.2*cap));
  stone=mix(stone,moss,colony*.84);
  `:''}
  col=mix(col,lit(stone,.90),exposure*.83);
  float exposed=(1.-bedW)*(1.-smoothstep(.27,.64,slope));
  float gravelBank=(1.-smoothstep(1.0,4.9,-sdf+vn(vP.xy*.37)*2.2))*exposed;
  col=mix(col,lit(vec3(.69,.66,.49),k),.56*gravelBank);
  `:''}
  ${SCENE.railway?`
  float faceRock=smoothstep(.44,1.02,slope+.15*(vn(vP.xy*.37)-.5))*(1.-bedW);
  if(faceRock>.005){
    vec3 strata=mix(gorgeStone(vP.xz,vP),gorgeStone(vP.yz+vec2(31.,0.),vP),ws);
    col=mix(col,lit(strata,clamp(.78+.25*dot(n,uSun)-.11*sh,.62,1.08)),faceRock*.94);
  }
  vec2 fieldUV=(vP.xy+.66*vec2(vn(vP.xy*.16),vn(vP.xy*.21+8.)))/${LAWN_SPAN.toFixed(1)};
  vec4 litter=texture(uTurf,fieldUV);
  float pasture=(1.-faceRock)*(1.-bedW);
  float fieldTone=vn(vP.xy*.18)*.65+vn(vP.xy*.89)*.35;
  col=mix(col,col*vec3(.77,.83,.64),pasture*smoothstep(.39,.72,fieldTone)*.62);
  col+=(litter.rgb-litter.a*col)*pasture*.90;
  `:''}
  ${SCENE.tea||SCENE.rice?`
  float sward=vn(vP.xy*.08)*.64+.36*vn(vP.xy*.34);
  float face=1.-smoothstep(.61,.93,n.z);
  float moss=vn(vP.xy*.39+vP.z*.17)*.65+.35*vn(vP.xy*1.2);
  vec3 grass=mix(vec3(.42,.63,.23),vec3(.74,.82,.34),sward);
  vec4 grassMarks=texture(uTurf,(vP.xy+.52*vec2(sward,moss))/${LAWN_SPAN.toFixed(1)});
  grass+=grassMarks.rgb-grassMarks.a*grass;
  if(uTeaSeason>1.5)grass=mix(grass,vec3(.77,.71,.36),.21);
  vec3 scarp=mix(vec3(.254,.32,.22),vec3(.53,.46,.295),moss);
  scarp=mix(scarp,vec3(.38,.53,.245),smoothstep(.49,.73,moss)*.71);
  // Cut banks expose compacted soil with protruding stones and broken root seams.
  // Sample the stone joints on two vertical planes so their spacing survives a bend.
  vec2 erosion=.21*vec2(vn(vP.xy*.68),vn(vP.xy*.73+4.));
  vec3 stoneX=cellN(vec2(vP.y*.96,vP.z*1.56)+erosion);
  vec3 stoneY=cellN(vec2(vP.x*.96,vP.z*1.56)+erosion);
  float sideWeight=smoothstep(-.35,.35,abs(n.x)-abs(n.y));
  vec3 stoneCell=mix(stoneY,stoneX,sideWeight);
  float chip=smoothstep(.52,.85,stoneCell.y)*smoothstep(.36,.70,moss);
  float seam=(1.-smoothstep(.024,.062+fwidth(stoneCell.x),stoneCell.x))*chip;
  scarp=mix(scarp,mix(vec3(.42,.39,.29),vec3(.76,.71,.51),stoneCell.y),.62*chip);
  scarp=mix(scarp,vec3(.19,.24,.15),seam*.83);

  float layer=(vP.z-.055*vP.x+.031*vP.y)/.77+.46*vn(vP.xy*.46)+.09*vn(vP.xy*1.72);
  float silt=abs(fract(layer+.5)-.5);
  float streak=(1.-smoothstep(.016,.06+fwidth(layer),silt))*smoothstep(.48,.78,moss);
  scarp=mix(scarp,vec3(.30,.29,.18),streak*.54*(1.-chip));
  scarp*=.96+.08*vn(vP.xy*4.2+vP.z);
  // One signed boundary on the finished 3D surface drives both the material
  // transition and its ink stroke, including the toe and the ends beside lanes.
  float turfEdge=face-.30+.045*(moss-.5)+.016*(vn(vP.xy*3.6)-.5);
  float pixelWidth=max(fwidth(turfEdge),.0001);
  float exposed=smoothstep(-.66*pixelWidth,.66*pixelWidth,turfEdge);
  float distancePx=abs(turfEdge)/pixelWidth;
  float stroke=1.-smoothstep(.23,1.24,distancePx);
  ${SCENE.rice?`
  float field=clamp(.53+.22*sin(floor(vP.z/2.45)*2.13)+.46*(sward-.5),0.,1.);
  vec3 heads=mix(vec3(.88,.54,.075),vec3(1.,.84,.24),field);
  vec3 shoots=mix(vec3(.24,.54,.135),vec3(.63,.78,.18),field);
  vec3 flood=mix(vec3(.30,.52,.48),vec3(.66,.81,.75),field+.10*sin(vP.x*.15));
  vec2 furrow=vec2(vP.x*.94+vP.y*.32,vP.y-.32*vP.x+.75*sin(vP.x*.08));
  float spacing=furrow.y*2.55;
  float grain=vn(furrow*vec2(3.2,2.55)*.72);
  float row=(1.-smoothstep(.08,.29+fwidth(spacing),abs(fract(spacing)-.5)))
            *(1.-smoothstep(.32,.90,fwidth(spacing)));
  vec3 stand=(uTeaSeason>1.5?heads:shoots)*vec3(.72,.77,.63);
  stand*=.93+.13*vn(vP.xy*.71)+.12*(grain-.5);
  stand=mix(stand,stand*vec3(.65,.78,.65),row*.42);
  float tip=vn(furrow*vec2(5.2,1.6))*(1.-smoothstep(.12,.45,uMpp));
  stand+=vec3(.12,.10,.03)*smoothstep(.50,.77,tip);
  if(uTeaSeason<.5){
    float glint=sin(furrow.x*2.8+vn(vP.xy*.19)*13.+uTime*.65);
    stand=mix(flood,vec3(.81,.92,.83),smoothstep(.92,.995,glint)*.22);
    stand=mix(stand,vec3(.28,.55,.22),row*smoothstep(.34,.72,grain)*.77);
  }
  grass=mix(grass,stand,smoothstep(.07,.85,vC.a));
  scarp=mix(scarp,mix(vec3(.34,.43,.17),vec3(.60,.54,.28),moss),.38);
  float pen=mix(bankPen(vP.xz),bankPen(vP.yz+vec2(19.3,0.)),sideWeight);
  scarp=mix(scarp,vec3(.165,.185,.105),pen*.87);

  `:''}
  vec3 shelf=mix(grass,scarp,exposed);
  shelf=mix(shelf,vec3(.21,.26,.14),stroke*(.73+.19*moss));
  col=mix(col,lit(shelf,k),(.91+.085*face)*(1.-snow));
  `:''}
  ${RILLS?`
  // Catch light on fast reaches and feather the banks into damp ground.
  vec4 brook=texture(uStream,(vP.xy/uHalf+1.)*.5);
  if(brook.r>.04){
    float width=(.55+.46*vn(vP.xy*.28)+.10*vn(vP.xy*1.53))*brook.a;
    float dist=(1.-brook.r)*uStreamSpan;
    float softness=clamp(uMpp*.67,.045,.55);
    vec2 flow=brook.gb*2.-1.;
    float steep=1.-clamp(normalize(vN).z,0.,1.);
    float froth=vn((vP.xy-flow*uTime*1.38)*2.2+vP.z*.26);
    float wet=1.-smoothstep(width*.91,width+.84+softness,dist);
    float line=1.-smoothstep(max(0.,width-softness),width+softness,dist);
    vec3 pool=mix(uDeep,uShallow,.44+.33*froth);
    pool=mix(pool,uFoam,smoothstep(.61,.91,froth)*.47+steep*.43);
    pool=mix(pool,vec3(.81,.89,.90),uIce*.80);
    col=mix(col,col*vec3(.65,.73,.72),wet*.84);
    col=mix(col,pool*(.88+.12*normalize(vN).z),line*.91);
  }
  `:''}
  if(uHasRoutes>.5){
    vec4 path=texture(uRoutes,(vP.xy/uHalf+1.)*.5);
    if(uHasDist>.5){
      // roads, then paths over them: an edge stroke and a paler middle, cut from the distance field so they stay crisp
      vec2 sd=texture(uRouteD,(vP.xy/uHalf+1.)*.5).rg*uDMax;
      vec2 aa=max(fwidth(sd),vec2(.0005))*.7;
      float ra=1.-smoothstep(2.-aa.y,2.+aa.y,sd.y),ri=1.-smoothstep(1.84-aa.y,1.84+aa.y,sd.y);
      vec3 rcol=mix(vec3(.588,.573,.541),vec3(.690,.678,.643),ri);
      float oa=ra+path.a*(1.-ra);path.rgb=(rcol*ra+path.rgb*path.a*(1.-ra))/max(oa,.001);path.a=oa;
      float pa=1.-smoothstep(uPathW*.5-aa.x,uPathW*.5+aa.x,sd.x),pi=1.-smoothstep(uPathW*.4-aa.x,uPathW*.4+aa.x,sd.x);
      vec3 pcol=mix(vec3(.584,.557,.482),vec3(.769,.737,.643),pi);
      oa=pa+path.a*(1.-pa);path.rgb=(pcol*pa+path.rgb*path.a*(1.-pa))/max(oa,.001);path.a=oa;
    }
    float coverage=path.a*smoothstep(.38,.82,normalize(vN).z)*(1.-bedW);
    vec3 routeColour=lit(path.rgb,k)*(.96+.06*vn(vP.xy*2.));
    ${TR.adriatic?`
    vec2 tile=vec2(dot(vP.xy,vec2(.97,.24)),dot(vP.xy,vec2(-.24,.97)))/vec2(.81,.49);
    tile.x+=floor(tile.y)*.5;
    vec2 joints=abs(fract(tile)-.5);
    float textureAmount=1.-smoothstep(.10,.43,uMpp);
    routeColour*=1.+textureAmount*(.12*(h2(floor(tile))-.5)-.18*smoothstep(.425,.49,max(joints.x,joints.y)));
    `:''}
    ${TR.turf?`
    float chip=vn(vP.xy*vec2(13.,21.)+11.);
    float grit=(smoothstep(.69,.87,chip)*.22-smoothstep(.7,.91,1.-chip)*.16)
      *(1.-smoothstep(.025,.12,uMpp))*(1.-snow);
    routeColour*=1.+grit;
    `:''}
    col=mix(col,routeColour,coverage);
  }
  ${canopyShade?`
  float shadeMask=1.-texture(uCanopyShade,(vP.xy/uHalf+1.)*.5).r;
  col=mix(col,col*vec3(.61,.70,.78),shadeMask*(1.-bedW)*(1.-rk*.7));
  `:''}
  ${TR.karst?`
  float air=clamp(.43-dot(vP.xy,uV.xy)/(2.*uHalf),0.,1.);
  col=mix(col,vec3(.69,.80,.77),air*air*(.21+.55*uWet));
  `:''}
  if(uWeather.x>.5){
    float exposure=clamp(dot(n,uSun),0.,1.)*(1.-sh);
    col*=mix(vec3(.90,.94,1.),vec3(1.025,1.01,.99),exposure);
    float dust=.072*(vn(vP.xy*1.81)-.50)+.034*(vn(vP.xy*6.2)-.5);
    col*=1.+dust*(1.-smoothstep(.025,.28,uMpp))*(1.-bedW);
    col=skylight(col,vP,n,exposure);
  }
  o=vec4(col,1.);oN=vec4(n*.5+.5,1./8.);}`;
  const PS=`#version 300 es
precision highp float;
uniform sampler2D uCol,uNrm;uniform highp sampler2D uDep;uniform vec2 uTx;uniform float uRange,uT0,uT1,uMpp,uInkMix,uCrease,uCreaseA;uniform vec3 uInk;
out vec4 o;
uniform vec4 uAir;
uniform vec3 uKey;
vec3 N(vec4 v){return v.xyz*2.-1.;}
// Opposing taps cancel a plane's slope. Ignore distant silhouettes and
// samples beyond the diorama so the outline does not acquire a dark halo.
float contact(vec2 uv,vec2 off,float z,float radius){
  vec2 h=(z-vec2(texture(uDep,uv+off).r,texture(uDep,uv-off).r))*(2.*uRange/radius);
  return smoothstep(.14,1.9,h.x+h.y)*(1.-smoothstep(2.,6.,max(abs(h.x),abs(h.y))));
}
void main(){vec2 uv=gl_FragCoord.xy*uTx,dx=vec2(uTx.x,0.),dy=vec2(0.,uTx.y);
  vec4 c=texture(uCol,uv),cl=texture(uCol,uv-dx),cr=texture(uCol,uv+dx),cu=texture(uCol,uv+dy),cd=texture(uCol,uv-dy);
  vec4 n0=texture(uNrm,uv),nl=texture(uNrm,uv-dx),nr=texture(uNrm,uv+dx),nu=texture(uNrm,uv+dy),nd=texture(uNrm,uv-dy);
  float d=texture(uDep,uv).r,dl=texture(uDep,uv-dx).r,dr=texture(uDep,uv+dx).r,du=texture(uDep,uv+dy).r,dd=texture(uDep,uv-dy).r;
  float ax=dl-d,bx=dr-d,ay=dd-d,by=du-d,R2=2.*uRange,T=uT0+uT1*uMpp;
  float jx=(abs(ax+bx)-3.*min(abs(ax),abs(bx)))*R2,jy=(abs(ay+by)-3.*min(abs(ay),abs(by)))*R2,e=smoothstep(T,T*1.8,max(jx,jy));
  if(min(min(n0.a,nl.a),min(min(nr.a,nu.a),nd.a))>.7)e=0.;   // water seen at a slant (a falls) is no edge; where it meets anything else the surface ids say so
  float id=n0.a,dif=step(.05,abs(nl.a-id))+step(.05,abs(nr.a-id))+step(.05,abs(nu.a-id))+step(.05,abs(nd.a-id));bool other=dif>0.;e=max(e,min(1.,dif*.45));
  // folds on land only (the water's normal buffer is blended with the bed under it)
  if(n0.a>.01&&n0.a<.7&&!other){vec3 m=N(n0);float f=min(min(dot(m,N(nl)),dot(m,N(nr))),min(dot(m,N(nu)),dot(m,N(nd))));e=max(e,(1.-smoothstep(uCrease-.03,uCrease+.03,f))*uCreaseA);}
  // Narrow sash bars and stone mouldings already have explicit shaded faces.
  // A second full-pixel crease drawn around each subpixel bevel produces dots.
  float minId=min(id,min(min(nl.a,nr.a),min(nu.a,nd.a)));
  float maxId=max(id,max(max(nl.a,nr.a),max(nu.a,nd.a)));
  if(minId>.65&&maxId<.71&&maxId>.68)e*=.12;
  ${SCENE.rice?`if(abs(id-.56)<.012||abs(nl.a-.56)<.012||abs(nr.a-.56)<.012||abs(nu.a-.56)<.012||abs(nd.a-.56)<.012)e*=.07;`:''}
  // the ink takes the colour of the nearer surface, darkened
  vec3 nc=c.rgb;float ndp=n0.a>.01?d:2.;if(nl.a>.01&&dl<ndp){ndp=dl;nc=cl.rgb;}if(nr.a>.01&&dr<ndp){ndp=dr;nc=cr.rgb;}if(nu.a>.01&&du<ndp){ndp=du;nc=cu.rgb;}if(nd.a>.01&&dd<ndp){ndp=dd;nc=cd.rgb;}
  vec3 ink=mix(nc,uInk,uInkMix);
  if(n0.a<.01){o=vec4(ink*e,e);return;}
  vec3 colour=mix(c.rgb,ink,e);
  float night=uAir.y,cloud=uAir.z;
  if(uAir.w>.5&&n0.a<.7){
    float px=clamp(.006/uTx.y,3.,9.);
    vec2 q=px*uTx;
    float metres=px*uMpp;
    float occlusion=contact(uv,vec2(q.x,0.),d,metres)+contact(uv,vec2(0.,q.y),d,metres)
        +contact(uv,q*1.58,d,metres*2.24)+contact(uv,vec2(-q.x,q.y)*1.58,d,metres*2.24);
    colour*=1.-vec3(.082,.075,.061)*occlusion;
  }
  if(night>0.){
    vec3 lowSun=normalize(uKey*vec3(1.,1.,.48));
    float key=clamp(dot(N(n0),lowSun),0.,1.);
    vec3 dusk=colour*vec3(.38,.46,.68)+vec3(.013,.025,.054);
    dusk+=vec3(1.,.48,.17)*key*(.16+.82*colour);
    colour=mix(colour,dusk,night);
  }
  if(uAir.w>.5){
    float dist=(uAir.x-(1.-2.*d)*uRange)*uTx.y/uMpp;
    float air=smoothstep(-.12,1.12,dist);
    vec3 sky=mix(vec3(.82,.89,.93),vec3(.86,.54,.47),night);
    colour=mix(colour,sky,air*mix(.21,.37,cloud));
  }
  o=vec4(colour,1.);}`;
  const sh=(t,s)=>{const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(x));return x};
  const prog=(v,f)=>{const p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,v));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,f));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));return p};
  let pg,pp;try{pg=prog(VS,FS);pp=prog(`#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`,PS)}catch(e){console.warn('nature GL',e.message);return null}
  const U=(p,n)=>gl.getUniformLocation(p,n);
  const vao=(pos,nrm,att,cov,idx)=>{const a=gl.createVertexArray();gl.bindVertexArray(a);
    const buf=(data,loc,size,type,norm)=>{const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,type,norm,0,0)};
    buf(pos,gl.getAttribLocation(pg,'aP'),3,gl.FLOAT,false);buf(nrm,gl.getAttribLocation(pg,'aN'),2,gl.FLOAT,false);buf(att,gl.getAttribLocation(pg,'aA'),4,gl.FLOAT,false);
    const lc=gl.getAttribLocation(pg,'aC');if(lc>=0){if(cov)buf(cov,lc,4,gl.UNSIGNED_BYTE,true);else{gl.disableVertexAttribArray(lc);gl.vertexAttrib4f(lc,0,0,0,0)}}
    const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,idx,gl.STATIC_DRAW);gl.bindVertexArray(null);return {a,n:idx.length,t:idx instanceof Uint32Array?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT}};
  // one level for the reflections (the median water level), and the way the water moves: the direction of the nearest
  // stretch of the mapped centreline, at every sample near the water (lakes and ponds without a centreline stay still)
  let LV=0;{const ls=[];for(let v=0;v<N2;v++)if(WD[v]>0)ls.push(ZH[v]);ls.sort((a,b)=>a-b);LV=ls.length?ls[ls.length>>1]:0}
  const FLW=new Float32Array(NV*2),FL=((SCENE.lines||{}).flow||[]).flatMap(l=>l.slice(1).map((q,i)=>[l[i][0],l[i][1],q[0],q[1]]));
  if(FL.length){const FB=new Float32Array(N2*2);
    for(let v=0;v<N2;v++){if(SDF[v]<-GD*2)continue;const px=-HALF+(v%GN)*GD,py=-HALF+Math.floor(v/GN)*GD;let bd=1e18,bx=0,by=0;
      for(const [ax,ay,qx,qy] of FL){const dx=qx-ax,dy=qy-ay,l2=dx*dx+dy*dy||1e-9,t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/l2)),d=(px-ax-dx*t)**2+(py-ay-dy*t)**2;
        if(d<bd){bd=d;const l=Math.sqrt(l2);bx=dx/l;by=dy/l}}FB[2*v]=bx;FB[2*v+1]=by}
    for(let r=0;r<6;r++){const t=Float32Array.from(FB);for(let j=1;j<GN-1;j++)for(let i=1;i<GN-1;i++){const v=j*GN+i;if(t[2*v]===0&&t[2*v+1]===0)continue;
      for(let c=0;c<2;c++)FB[2*v+c]=(4*t[2*v+c]+t[2*(v-1)+c]+t[2*(v+1)+c]+t[2*(v-GN)+c]+t[2*(v+GN)+c])/8}}
    for(let v=0;v<NV;v++){const fi=v%FN,fj=(v-fi)/FN,u=Math.min(GN-1.001,fi/F),w=Math.min(GN-1.001,fj/F),i=u|0,j=w|0,s1=u-i,t1=w-j;
      for(let c=0;c<2;c++){const a=j*GN+i;FLW[2*v+c]=(FB[2*a+c]*(1-s1)+FB[2*(a+1)+c]*s1)*(1-t1)+(FB[2*(a+GN)+c]*(1-s1)+FB[2*(a+GN+1)+c]*s1)*t1}
      const l=Math.hypot(FLW[2*v],FLW[2*v+1]);if(l>1e-6){FLW[2*v]/=l;FLW[2*v+1]/=l}}}
  if(FR>0)for(let v=0;v<NV;v++){const fi=v%FN,fj=(v-fi)/FN,u=Math.min(GN-1.001,fi/F),w=Math.min(GN-1.001,fj/F),s=Math.min(1,Math.max(0,(bil(WG,u,w)-.06)/.25));if(s<=0)continue;   // falling water runs downhill
    const dx=bil(WDX,u,w),dy=bil(WDY,u,w),dl=Math.hypot(dx,dy);if(dl<.2)continue;const fx=FLW[2*v]*(1-s)+dx/dl*s,fy=FLW[2*v+1]*(1-s)+dy/dl*s,fl=Math.hypot(fx,fy)||1;FLW[2*v]=fx/fl;FLW[2*v+1]=fy/fl}
  // mist at the foot of the falls: churned water right below a steep drop, spaced a few metres apart
  const MIST=[];if(FR>0&&TR.mistSpacing!==0){for(let v=0;v<N2;v++){if(CH[v]<.8||WG[v]>FA)continue;const i=v%GN,j=(v-i)/GN,x=-HALF+i*GD,y=-HALF+j*GD;if(MIST.some(m=>Math.hypot(m[0]-x,m[1]-y)<(TR.mistSpacing||5)))continue;
    let near=false;for(let dj=-3;dj<=3&&!near;dj++)for(let di=-3;di<=3;di++){const a=i+di,b=j+dj;if(a>=0&&b>=0&&a<GN&&b<GN&&WG[b*GN+a]>FA){near=true;break}}if(near)MIST.push([x,y,WL[v],MIST.length])}}
  if(SCENE.spillways){
    MIST.length=0;
    for(const {toe,extent:[start,end]} of SCENE.spillways){
      for(let x=start+.6;x<end;x+=PHONE?3.45:2.15){
        const u=(x+HALF)/GD,i=Math.floor(u),y=toe[i]+(toe[i+1]-toe[i])*(u-i)-.94;
        const w=(y+HALF)/GD;
        if(bil(SDF,u,w)>1.5)MIST.push([x,y,bil(WL,u,w),MIST.length]);
      }
    }
  }
  const zg=(x,y)=>{const fx=Math.max(0,Math.min(FN-1.001,(x+HALF)/FD)),fy=Math.max(0,Math.min(FN-1.001,(y+HALF)/FD)),i=fx|0,j=fy|0,a=fx-i,b=fy-j,q=j*FN+i;
    return (ZG[q]*(1-a)+ZG[q+1]*a)*(1-b)+(ZG[q+FN]*(1-a)+ZG[q+FN+1]*a)*b};
  const BUSH=[],RB=TR.riparian;
  if(!RB&&TR.shrubs!==false)for(const [x,y,r] of SCENE.margins?.brush||[])
    BUSH.push([x,y,zg(x,y),r,0]);
  if(RB&&RB.bushes!==false){const reach=RB.reach||34,sp=PHONE?4.6:3.4,cn=(x,y)=>{const f=(a,b)=>{const i=Math.floor(a),j=Math.floor(b),u=a-i,w=b-j,h=(p,q)=>rnd(p*12.9898+q*78.233);
      const s0=h(i,j)+(h(i+1,j)-h(i,j))*u,s1=h(i,j+1)+(h(i+1,j+1)-h(i,j+1))*u;return s0+(s1-s0)*w};return f(x/22,y/22)*.65+f(x/7,y/7)*.35};
    for(let y=-HALF+sp/2;y<HALF;y+=sp)for(let x=-HALF+sp/2;x<HALF;x+=sp){const k=BUSH.length,jx=x+(rnd(x*.37+y*1.13)-.5)*sp*.9,jy=y+(rnd(x*1.71-y*.29)-.5)*sp*.9;
      const u=Math.min(GN-1.001,(jx+HALF)/GD),w=Math.min(GN-1.001,(jy+HALF)/GD),d=-bil(SDF,u,w);if(d<1.5||d>reach||bil(SLOPE,u,w)>.42)continue;
      if(cn(jx,jy)+(1-d/reach)*.55<.78)continue;const r=1.3+1.6*rnd(jx*3.1+jy*.7)**1.5;BUSH.push([jx,jy,zg(jx,jy),r,0])}
    // desert shrubs on open ground: in clumps, mostly small, with bare ground between; none on rock or by the water
    if(TR.shrubs!==false){const sp2=PHONE?9:6.5,cd=(x,y)=>cn(x*2.1+300,y*2.1-170)*.6+cn(x*.6,y*.6)*.4;
      for(let y=-HALF+sp2/2;y<HALF;y+=sp2)for(let x=-HALF+sp2/2;x<HALF;x+=sp2){const jx=x+(rnd(x*.71+y*2.3)-.5)*sp2,jy=y+(rnd(x*1.9-y*.53)-.5)*sp2;
        const u=Math.min(GN-1.001,(jx+HALF)/GD),w=Math.min(GN-1.001,(jy+HALF)/GD),d=-bil(SDF,u,w);if(d<reach*.8||bil(SLOPE,u,w)>STEEP[0]*.9)continue;
        const c=cd(jx,jy);if(c<.55||rnd(jx*5.3+jy*2.9)>(c-.55)*2.4)continue;
        const r=.45+1.7*rnd(jx*2.7-jy*1.1)**2.4;BUSH.push([jx,jy,zg(jx,jy),r,1]);
        const kids=rnd(jx*.9+jy*4.4)<.45?1+Math.floor(rnd(jx-jy)*3):0;
        for(let k=0;k<kids;k++){const a=rnd(jx*k+3.3)*6.283,dd=r+.6+rnd(jy*k+1.7)*2.4,kx=jx+Math.cos(a)*dd,ky=jy+Math.sin(a)*dd;BUSH.push([kx,ky,zg(kx,ky),r*(.35+.5*rnd(kx+ky)),1])}}}}
  const VIS=placeVisitors(zg,SDF);
  // a camp is a clearing: no bush on or right beside a tent or a pulled-up kayak
  if(VIS.tents.length)for(let i=BUSH.length-1;i>=0;i--){const b=BUSH[i];if(VIS.tents.some(o=>Math.hypot(o.x-b[0],o.y-b[1])<(o.r||2)+b[3]+2.5))BUSH.splice(i,1)}
  // trails, roads and the spots where people stand or sit are clear of bushes; a bush near them is drawn in depth order
  // with the people (flag 5), so a person behind it is hidden by it and a person in front of it covers it
  if(BUSH.length){const near=pathNear(),pw=(TR.pathWidth||1.2)/2,spots=VIS.people.flatMap(o=>o.x1!=null?[[o.x,o.y],[o.x1,o.y1]]:[[o.x,o.y]]);
    for(let i=BUSH.length-1;i>=0;i--){const b=BUSH[i],[pd,rd]=near(b[0],b[1]),sd=spots.reduce((m,[x,y])=>Math.min(m,Math.hypot(x-b[0],y-b[1])),1e9);
      if(pd<pw+b[3]*.75||rd<2+b[3]*.75||sd<b[3]+.9){BUSH.splice(i,1);continue}
      if(pd<pw+b[3]+3||rd<2+b[3]+3||sd<b[3]+4)b[5]=1}}
  const wlAt=(x,y)=>{const v=bil(WL,Math.min(GN-1.001,Math.max(0,(x+HALF)/GD)),Math.min(GN-1.001,Math.max(0,(y+HALF)/GD)));return v>-1e3?v:LV};
  const stairs=buildStairs(zg);
  const coaches=SCENE.railway?.cars.map(faces=>railMesh(vao,faces));
  const architecture=(()=>{
    const stones=SCENE.margins?.rock||[];
    if(!SCENE.architecture?.length&&!SCENE.life?.faces?.length&&!stairs.length&&!stones.length)return null;
    const pos=[],normals=[],attrs=[];
    function triangle(pts,type,axis,uv){
      const [ux,uy,nz]=axis,h=Math.hypot(ux,uy);
      for(const [i,[x,y,z]] of pts.entries()){
        pos.push(x,y,z);normals.push(0,0);
        attrs.push(type,uv?uv[i][0]:h>.06?(uy*x-ux*y)/h:x,uv?uv[i][1]:h>.06?((ux*x+uy*y)*nz/h-z*h):y,heightAt(x,y));
      }
    }
    if(SCENE.architecture||SCENE.life)emitBuildingSurfaces(triangle);
    // Faceted talus sits in the same depth buffer as the terrain. Sink
    // each footprint below its own surface, including on sloped banks.
    for(const [x,y,r] of stones){
      const seed=x*.934+y*1.783,z=zg(x,y),angle=rnd(seed)*Math.PI*2;
      const top=[],base=[],h=r*(.46+.52*rnd(seed+.25)),peak=[x,y,z+h];
      for(let i=0;i<6;i++){
        const a=angle+(i+.26*rnd(seed+i))*Math.PI/3,w=r*(.69+.31*rnd(seed+i+.2));
        const dx=w*Math.cos(a),dy=w*Math.sin(a),offset=.5+.29*rnd(seed+i+.7);
        base.push([x+dx,y+dy,Math.min(z-r*.27,zg(x+dx,y+dy)-.19)]);
        top.push([x+dx*offset,y+dy*offset,z+h*(.53+.41*rnd(seed+i+.49))]);
      }
      for(let i=0;i<6;i++){
        const j=(i+1)%6;
        for(const face of [[base[i],base[j],top[i]],[top[i],base[j],top[j]],[top[i],top[j],peak]])
          triangle(face,-1,[0,0,1]);
      }
    }
    for(const stair of stairs)for(const {v,mat} of stair.faces)
      for(let j=1;j+1<v.length;j++)triangle([v[0],v[j],v[j+1]],mat,[0,0,1]);
    return vao(new Float32Array(pos),new Float32Array(normals),new Float32Array(attrs),null,
      Uint32Array.from({length:pos.length/3},(_,i)=>i));
  })();
  // Static plan texture, sampled by the same depth-tested triangles as the banks.
  const routeMap=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,routeMap);
  const resolution=TR.pathWidth?(PHONE?1024:2048):1,routeCanvas=new OffscreenCanvas(resolution,resolution),rc=routeCanvas.getContext('2d');let routeField=null;
  if(TR.pathWidth){
    const scale=resolution/(2*HALF);rc.setTransform(scale,0,0,scale,resolution/2,resolution/2);rc.lineJoin='round';rc.lineCap='butt';
    if(SCENE.tea){
      // Pigment laid under the bushes at their actual scale ties each row to the soil.
      rc.lineCap='round';
      for(const [,points] of SCENE.tea.rows){
        rc.beginPath();points.forEach(([x,y],i)=>i?rc.lineTo(x+.38,y+.48):rc.moveTo(x+.38,y+.48));
        rc.lineWidth=1.72;rc.strokeStyle='rgba(69,74,38,.61)';rc.stroke();
      }
      rc.lineCap='butt';
    }
    if(SCENE.paving){
      for(const [kind,polys] of Object.entries(SCENE.paving)){
        const shape=new Path2D();
        for(const poly of polys)for(const ring of poly){
          ring.forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));shape.closePath();
        }
        rc.strokeStyle='#827d70';rc.lineWidth=.45;rc.stroke(shape);
        rc.fillStyle={road:'#aaa69c',lane:'#d4c8ae',square:'#dcd1bc'}[kind];rc.fill(shape,'evenodd');
      }
    }else routeField=pathDistanceField(resolution,scale);
  }
  // with the distance field the raster only carries tea rows: without them it is empty, so it goes up as one texel
  if(routeField&&!SCENE.tea)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,routeCanvas);
  gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
  let routeDistTex=null;
  if(routeField){
    routeDistTex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,routeDistTex);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,resolution,resolution,0,gl.RG,gl.UNSIGNED_BYTE,routeField);
    gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
  }
  let streamTexture=null,streamSpan=0;
  if(RILLS){
    const n=PHONE?768:1536,field=streamField(n);
    streamTexture=gl.createTexture();streamSpan=field.range;
    gl.bindTexture(gl.TEXTURE_2D,streamTexture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,n,n,0,gl.RGBA,gl.UNSIGNED_BYTE,field.pixels);
    for(const f of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,f,gl.LINEAR);
    for(const f of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,f,gl.CLAMP_TO_EDGE);
  }
  let turfTexture=null,canopyTexture=null;
  if(turfTile){
    turfTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,turfTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,turfTile);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  }
  if(canopyShade){
    canopyTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,canopyTexture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canopyShade);
    gl.generateMipmap(gl.TEXTURE_2D);
    for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
  }
  const riceStand=SCENE.rice?makeRiceStand(gl,pg,vao):null;
  const ground=vao(P,NRM,ATT,COV,IDX),water=WI.length?vao(PW,FLW,waterAttrs,WC,new Uint32Array(WI)):null,sides=vao(new Float32Array(SP),new Float32Array(SN),new Float32Array(SA),null,new Uint32Array(SI));
  // the colour ramps (rock by height, ground by height) as a small texture
  const rampT=gl.createTexture(),RW=256;
  const fillRamp=()=>{const d=new Uint8Array(RW*2*4);for(let i=0;i<RW;i++){const e=M.low+(M.high-M.low)*i/(RW-1),r=ramp(ROCK,e),g=groundAt(e);d.set([u8(r[0]),u8(r[1]),u8(r[2]),255],i*4);d.set([u8(g[0]),u8(g[1]),u8(g[2]),255],(RW+i)*4)}
    gl.bindTexture(gl.TEXTURE_2D,rampT);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,RW,2,0,gl.RGBA,gl.UNSIGNED_BYTE,d);for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)};fillRamp();
  let fbo=null,ct=null,dt=null,nt=null,rfb=null,rt=null,rdb=null,rw=1,rh=1,fw=0,fh=0;
  const target=(w,h)=>{if(fbo&&w===fw&&h===fh)return;fw=w;fh=h;cv.width=w;cv.height=h;if(fbo){gl.deleteFramebuffer(fbo);gl.deleteTexture(ct);gl.deleteTexture(dt);gl.deleteTexture(nt);gl.deleteFramebuffer(rfb);gl.deleteTexture(rt);gl.deleteRenderbuffer(rdb)}
    const tex=()=>{const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t};
    ct=tex();gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);nt=tex();gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);dt=tex();gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,w,h,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    fbo=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,ct,0);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,nt,0);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,dt,0);gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);
    rw=Math.max(1,w>>1);rh=Math.max(1,h>>1);rt=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,rt);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,rw,rh,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    for(const q of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,q,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    rdb=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,rdb);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,rw,rh);
    rfb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,rfb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,rt,0);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,rdb)};
  const c3=h=>{const c=Array.isArray(h)?h:hx(h);return [c[0]/255,c[1]/255,c[2]/255]};
  return {cv,gl,stairs,ramp:fillRamp,bushes:BUSH,zg,vis:VIS,wlAt,mist:MIST,draw(ctx){
    const T=ctx.getTransform(),w=ctx.canvas.width,h=ctx.canvas.height,S=SEASON;target(w,h);
    const range=HALF*1.6+ZMAX+SLAB+10,mpp=1/(CAM_K*T.a);   // metres per pixel on level ground
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clearDepth(1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LESS);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);gl.frontFace(Math.sign((CAM_R[0]*CAM_D[1]-CAM_R[1]*CAM_D[0]))>0?gl.CW:gl.CCW);
    gl.useProgram(pg);const u=n=>U(pg,n);
    gl.uniform3fv(u('uR'),CAM_R);gl.uniform3fv(u('uD'),CAM_D);gl.uniform3fv(u('uV'),CAM_V);gl.uniform1f(u('uK'),CAM_K);gl.uniform1f(u('uOX'),OX);gl.uniform1f(u('uOY'),OY);
    gl.uniform1f(u('uSa'),T.a);gl.uniform1f(u('uSd'),T.d);gl.uniform1f(u('uSe'),T.e);gl.uniform1f(u('uSf'),T.f);gl.uniform1f(u('uW'),w);gl.uniform1f(u('uH'),h);gl.uniform1f(u('uRange'),range);
    const sl=Math.hypot(SUN[0],SUN[1],SUN[2]);gl.uniform3f(u('uSun'),SUN[0]/sl,SUN[1]/sl,SUN[2]/sl);
    const f1=(n,v)=>gl.uniform1f(u(n),v),f3=(n,v)=>gl.uniform3fv(u(n),c3(v));
    if(streamTexture){gl.activeTexture(gl.TEXTURE9);gl.bindTexture(gl.TEXTURE_2D,streamTexture);gl.uniform1i(u('uStream'),9);f1('uStreamSpan',streamSpan)}
    if(turfTexture){gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,turfTexture);gl.uniform1i(u('uTurf'),5)}
    if(canopyTexture){gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,canopyTexture);gl.uniform1i(u('uCanopyShade'),6)}
    f1('uHalf',HALF);f1('uHasRoutes',TR.pathWidth?1:0);gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,routeMap);gl.uniform1i(u('uRoutes'),4);f1('uHasDist',routeDistTex?1:0);f1('uDMax',ROUTE_DMAX);f1('uPathW',TR.pathWidth||0);if(routeDistTex){gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D,routeDistTex);gl.uniform1i(u('uRouteD'),8)}gl.activeTexture(gl.TEXTURE0);
    f1('uLow',M.low);f1('uHigh',M.high);f1('uBed',BED);f1('uBand',BAND);f1('uStreak',STREAK);f1('uStreakW',TR.streakWidth||9);f1('uSteep0',STEEP[0]);f1('uSteep1',STEEP[1]);
    const overcast=S.clouds??CITY.clouds;
    const density=overcast&&typeof overcast==='object' ? .8 : +overcast||0;
    const diffuse=Math.min(1,Math.max(S.wet||S.wx==='rain'?1:0,density,+S.mist||0,S.cool*1.5));
    gl.uniform4f(u('uWeather'),+filmFrame,filmFrame?diffuse:0,+(filmFrame&&!FLOWING&&!M.sea),S.water?1:0);
    f1('uCast',(S.shade??TR.castShade??.85)*(filmFrame?1-.39*diffuse:1));f1('uDepth',S.depth??DEPTH);f1('uWarm',S.warm||0);f1('uCool',S.cool||0);f1('uWet',S.wet?1:0);
    f1('uSnowAt',S.snow===true?-1e9:S.snowline??TR.snowline??1e9);f1('uDeepAt',TR.deepAt||30);f1('uIce',S.ice?1:0);
    const rip=TR.riparian;f1('uRipReach',rip?rip.reach||34:1);f1('uRipMix',rip?rip.mix??.6:0);f3('uRipC',rip?rip.colour||'#8fa862':'#8fa862');
    const dpr=Math.max(1,T.a*UPX),zf=Math.max(.45,Math.min(1,.5/(mpp*dpr)));f1('uZoomF',zf);f1('uLine',Math.max(.55,.62*dpr*(.55+.45*zf)));f1('uMpp',mpp);f1('uSlab',SLAB);f1('uBedA',TR.bedAlpha??.4);f1('uCrack',TR.crackAlpha??.32);f1('uDots',TR.stipple??1);f1('uFlat',TR.facet===0?0:1);f1('uRockTan',TR.rockTan??.8);f1('uFacetVar',TR.facetVar??.06);f1('uBlockVar',TR.blockVar??.16);f1('uBlockHue',TR.blockHue??.35);f1('uBlockInk',TR.blockInk??.6);f1('uPatch',TR.patches??1);f1('uBlockPx',TR.blockPx??26);f1('uCrackW',TR.crackWidth??1.4);f1('uSandInk',TR.sandInk??1);
    f3('uShadowC',S.shadowColour||PALN.shadow);f3('uLightC',S.lightColour||PALN.light);f3('uSnowC',PALN.snow);
    f3('uShallow',S.ice?'#eaf1f3':PALN.shallow);f3('uWater',S.ice?'#e0ebee':S.water||PALN.water);f3('uDeep',S.ice?'#d3e2e8':S.water||PALN.deep);
    f3('uInkRock',TR.ink||'#6a2e24');f3('uInkGround',TR.groundInk||'#8a5a42');f3('uInkWater',PALN.waterInk||'#1d4a55');f3('uFoam',PALN.foam||'#d9efe4');{const F=S.falls||{},v3=(n,c,d)=>gl.uniform3fv(u(n),c?c3(c):d);v3('uFallsBody',F.body||PALN.fallsBody,[.105,.57,.62]);v3('uFallsWhite',F.white||PALN.fallsWhite,[.80,.94,.90]);v3('uChurnC',F.churn||PALN.churn,[.48,.85,.81])}f3('uDot',TR.dot||'#a8674c');f3('uSideInk',TR.ink||'#6a2e24');
    const L=TR.levels||[.4,.6,.8,1,1.15],K=TR.cuts||[.44,.68,.9,1.1];gl.uniform4f(u('uQa'),L[0],L[1],L[2],L[3]);f1('uQb',L[4]);gl.uniform4f(u('uKt'),K[0],K[1],K[2],K[3]);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,rampT);gl.uniform1i(u('uRamp'),0);
    {const CL=cloudsAt(NOW).slice(0,8),a4=new Float32Array(32),aa1=new Float32Array(8);CL.forEach((c,i)=>{a4.set([c.x,c.y,c.z,c.r],i*4);aa1[i]=c.a});gl.uniform4fv(u('uCl'),a4);gl.uniform1fv(u('uClA'),aa1);gl.uniform1i(u('uClN'),CL.length);
      const CC=SEASON.clouds??CITY.clouds,rl=Math.hypot(CAM_R[0],CAM_R[1])||1;gl.uniform2f(u('uWind'),CAM_R[0]/rl,CAM_R[1]/rl);f1('uClW',(CC&&CC.width)??.13);f1('uClDark',(CC?.dark??.3)*(filmFrame?.34:1))}
    if(SCENE.rice)f1('uTeaSeason',['water','green','gold'].indexOf(S.id));
    if(SCENE.tea)f1('uTeaSeason',['spring','summer','autumn','winter'].indexOf(S.id));
    f1('uFallsWater',FR>0?1:0);gl.uniform2f(u('uDown'),downX,downY);
    f1('uFlowAmt',S.flow??1);f1('uFallA',FA);f1('uCalm',TR.calmStreaks??1);
    f1('uL',LV);f1('uTime',NOW);f1('uReflect',TR.reflect??.6);f1('uFlowSpeed',TR.flowSpeed??1);f3('uSkyC',PALN.sky||'#cfe4e6');f3('uBedC',PALN.bed||'#9c9a6a');gl.uniform2f(u('uScreen'),w,h);gl.uniform1i(u('uRefl'),3);
    if(water){gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,null);gl.activeTexture(gl.TEXTURE0);gl.bindFramebuffer(gl.FRAMEBUFFER,rfb);gl.viewport(0,0,rw,rh);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.disable(gl.CULL_FACE);
      f1('uMirror',1);gl.uniform1i(u('uMode'),0);gl.bindVertexArray(ground.a);gl.drawElements(gl.TRIANGLES,ground.n,ground.t,0);
      if(architecture){
        gl.uniform1i(u('uMode'),3);gl.bindVertexArray(architecture.a);gl.drawElements(gl.TRIANGLES,architecture.n,architecture.t,0)
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,w,h);gl.enable(gl.CULL_FACE)}
    f1('uMirror',0);gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,rt);gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u('uMode'),0);gl.bindVertexArray(ground.a);gl.drawElements(gl.TRIANGLES,ground.n,ground.t,0);
    gl.disable(gl.CULL_FACE);gl.uniform1i(u('uMode'),1);gl.bindVertexArray(sides.a);gl.drawElements(gl.TRIANGLES,sides.n,sides.t,0);
    if(riceStand&&S.id!=='water'){
      gl.uniform1i(u('uMode'),4);gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D,riceStand.texture);gl.uniform1i(u('uRicePaint'),7);
      gl.bindVertexArray(riceStand.mesh.a);
      gl.drawElementsInstanced(gl.TRIANGLES,riceStand.mesh.n,riceStand.mesh.t,0,riceStand.count);
      gl.activeTexture(gl.TEXTURE0);
    }
    if(architecture){gl.uniform1i(u('uMode'),3);gl.bindVertexArray(architecture.a);gl.drawElements(gl.TRIANGLES,architecture.n,architecture.t,0)}
    if(coaches){
      gl.uniform1i(u('uMode'),3);f1('uMoving',1);
      forEachRailCoach(NOW,(i,pose)=>{
        const mesh=coaches[i];gl.uniform4fv(u('uCoach'),pose);
        gl.bindVertexArray(mesh.a);gl.drawElements(gl.TRIANGLES,mesh.n,mesh.t,0);
      });
      f1('uMoving',0);
    }
    if(water){gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ZERO);gl.uniform1i(u('uMode'),2);gl.bindVertexArray(water.a);gl.drawElements(gl.TRIANGLES,water.n,water.t,0);gl.disable(gl.BLEND)}gl.bindVertexArray(null);
    // the ink pass, onto the canvas the page sees
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,w,h);gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(pp);const v=n=>U(pp,n);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,ct);gl.uniform1i(v('uCol'),0);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,dt);gl.uniform1i(v('uDep'),1);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,nt);gl.uniform1i(v('uNrm'),2);
    gl.uniform1f(v('uCrease'),TR.crease??.88);gl.uniform1f(v('uCreaseA'),TR.creaseAlpha??.55);
    gl.uniform2f(v('uTx'),1/w,1/h);gl.uniform1f(v('uRange'),range);gl.uniform1f(v('uT0'),TR.edgeMetres??3);gl.uniform1f(v('uT1'),TR.edgePixels??2.2);gl.uniform1f(v('uMpp'),mpp);
    const cloud=S.clouds||S.wet||S.wx==='rain'?1:Math.min(1,S.cool*2+(S.shadowColour&&S.lightColour ? .6 : 0));
    gl.uniform4f(v('uAir'),focusDepth,S.night?1:0,filmFrame?diffuse:Math.max(0,cloud),filmFrame?1:0);
    gl.uniform3fv(v('uKey'),SUN);
    gl.uniform1f(v('uInkMix'),(TR.inkMix??.62)*(filmFrame?.73:1));gl.uniform3fv(v('uInk'),c3(TR.ink||'#6a2e24'));
    gl.drawArrays(gl.TRIANGLES,0,3);gl.activeTexture(gl.TEXTURE0);
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(cv,0,0);ctx.restore();
  }};
})();

const visitorLayer=NG||{
  vis:placeVisitors(heightAt,Float32Array.from(WD,(v,i)=>v?(v/8-.5)*GD:-(LD[i]/4-.5)*GD)),
  zg:heightAt,wlAt:heightAt
};
buildingOcclusion=!!(NG&&roofSurfaces.length);

/* ---------- drawing ---------- */
const SXV=new Float32Array(FN*FN),SYV=new Float32Array(FN*FN);
let NOW=0;
// On a 2D-only device retain the measured silhouette, including roofs clipped by the plot.
const surveyFaces=[];
if(!NG&&(SCENE.architecture||SCENE.life))emitBuildingSurfaces((pts,type)=>{
  const colours=['#f0d49c','#ba5c3e','#aa9682','#cec3a8','#64abb7','#9a8873','#ded4bb','#79583c','#44845d','#777','#515b4f'];
  for(const axis of [0,1])for(const sign of [-1,1]){
    const clipped=[];
    pts.forEach((p,i)=>{const q=pts[(i+1)%pts.length],a=sign*p[axis]<=HALF,b=sign*q[axis]<=HALF;
      if(a)clipped.push(p);
      if(a!==b){const t=(sign*HALF-p[axis])/(q[axis]-p[axis]);clipped.push(p.map((c,k)=>c+(q[k]-c)*t))}
    });pts=clipped;
  }
  if(pts.length<3)return;
  const mid=[0,1,2].map(i=>pts.reduce((sum,p)=>sum+p[i],0)/pts.length);
  const a=pts[1].map((x,i)=>x-pts[0][i]),b=pts[2].map((x,i)=>x-pts[0][i]);
  const n=norm([a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]);
  surveyFaces.push({tea:SCENE.tea&&type>=20+SCENE.tea.first,x:mid[0],y:mid[1],z:mid[2],pts,c:mix(type>=20?SCENE.life.colours[type-20]:colours[type],'#736675',.24*(1-Math.abs(dot3(n,SUN))))});
},true);
const STAIRS=NG?.stairs||buildStairs(heightAt);
const tour=(()=>{
  const cfg=CITY.visitors?.rockTour;if(!cfg)return null;
  const stair=STAIRS.find(({start})=>Math.hypot(start[0]-cfg.stepsStart[0],start[1]-cfg.stepsStart[1])<.25);
  const p=cfg.approach,c=[0];
  for(let i=1;i<p.length;i++)c.push(c[i-1]+Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]));
  const party=['#ce684c','#487f8a','#d5a240','#77719d','#7b9c68','#ac546c'].map((colour,i)=>({
    c:colour,t:['#4c484c','#384e60','#847461'][i%3],s:['#dbac85','#eac7a4','#9d7059'][i%3],hat:i===1?'#eadcb7':null,
    h:PERSON_HEIGHT,ph:i*1.7}));
  return {route:{p,c},stair,season:cfg.season,party,skipper:{c:'#476275',s:'#d9af8e',t:'#39465b',hat:'#f3e9ce',h:PERSON_HEIGHT,kind:'stand'}};
})();
function alongRoute(route,distance){
  const {p,c}=route;
  let lo=0,hi=c.length-1;
  while(lo+1<hi){const mid=(lo+hi)>>1;if(c[mid]<=distance)lo=mid;else hi=mid}
  const a=p[lo],b=p[hi],len=c[hi]-c[lo]||1;
  const u=Math.max(0,Math.min(1,(distance-c[lo])/len));
  return [a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,(b[0]-a[0])/len,(b[1]-a[1])/len];
}
function riverBoat(b,time){
  if(b.kind==='ferry'){
    const [a,e]=SCENE.ferryRoute,len=Math.hypot(e[0]-a[0],e[1]-a[1]),cycle=(time+7)%106;
    const out=cycle<=53,u=Math.max(0,Math.min(1,(out?cycle-9:103-cycle)/40));
    const f=u*u*(3-2*u),cx=a[0]+(e[0]-a[0])*f,cy=a[1]+(e[1]-a[1])*f;
    const turn=Math.PI*(cycle<=49?0:cycle<55?(cycle-49)/6:cycle<73?1:cycle<82?1+(cycle-73)/9:2);
    const angle=Math.atan2(e[1]-a[1],e[0]-a[0])+turn;
    return {cx,cy,dx:Math.cos(angle),dy:Math.sin(angle),z:visitorLayer.wlAt(cx,cy)+.06};
  }
  const len=b.f.c.at(-1),span=len+60,s=((b.u*span+b.v*time)%span)-30;
  if(s<0||s>len)return null;
  const [x,y,dx,dy]=alongRoute(b.f,s);
  let lat=b.lat;
  for(let n=0;n<6;n++){
    const grid=v=>Math.max(0,Math.min(GN-1.001,(v+HALF)/GD));
    if(bil(WD,grid(x-dy*lat),grid(y+dx*lat))/8*GD>=(b.kind==='raft'?7:4))break;
    lat*=.6;
  }
  const cx=x-dy*lat,cy=y+dx*lat;
  return Math.max(Math.abs(cx),Math.abs(cy))<HALF-6?{cx,cy,dx,dy,z:visitorLayer.wlAt(cx,cy)+.05}:null;
}
// Two independent trips use a single berth. The outbound boat backs into the basin
// on a separate arc while its relief closes the last few boat lengths.
const BERTH_ARRIVAL=55,BERTH_DEPARTURE=213,TRIP_SPACING=178;
function launchState(time,index){
  const clock=(time+92+index*TRIP_SPACING)%(2*TRIP_SPACING);
  if(clock>BERTH_DEPARTURE+55)return null;
  const outbound=Math.max(0,clock-BERTH_DEPARTURE);
  const travel=Math.min(1,clock/BERTH_ARRIVAL,1-outbound/55),len=tour.route.c.at(-1);
  const s=len*(1-(1-travel)**1.4),[x,y,fx,fy]=alongRoute(tour.route,s);
  const offset=outbound?-13*Math.sin(Math.PI*Math.min(1,outbound/42)):0;
  const angle=Math.PI*Math.min(1,Math.max(0,(outbound-6)/13)),cs=Math.cos(angle),sn=Math.sin(angle);
  return {clock,cx:x-fy*offset,cy:y+fx*offset,dx:fx*cs-fy*sn,dy:fy*cs+fx*sn};
}
function boatCamera(time,width,height){

  let target;
  if(tour){
    const near= [0,1].map(i=>launchState(time,i)).filter(Boolean);
    target=near.sort((a,b)=>Math.hypot(a.cx-9.7,a.cy-43)-Math.hypot(b.cx-9.7,b.cy-43))[0];
  }else{
    // Keep the same raft until it leaves the plot; near an edge another raft is available.
    for(const b of visitorLayer.vis.boats){
      if(!['raft','ferry','bamboo','yacht'].includes(b.kind))continue;
      const p=riverBoat(b,time);
      if(p&&Math.max(Math.abs(p.cx),Math.abs(p.cy))<HALF-19){
        if(b.kind==='yacht')return {x:p.cx,y:p.cy,z:p.z+5,yaw:-114,pitch:31,zoom:4.4};
        target=p;break
      }
    }
  }
  if(!target)return null;
  const {cx,cy,dx,dy}=target;
  const yaw=tour?140:Math.atan2(dy,dx)*180/Math.PI+68;
  const unit=Math.sqrt(1.5)*Math.min(width/302,height/202);
  const zoom=Math.min(18,Math.min(width*.72/(unit*12),height*.64/(unit*8)));
  // A low three-quarter view shows the seating and machinery. Raise it where
  // an intervening canyon wall would hide a mid-river raft.
  let pitch=tour?36:36;
  if(!tour){
    const a=yaw*Math.PI/180,base=visitorLayer.wlAt(cx,cy);
    for(let s=8;s<580;s+=8){
      const x=cx+s*Math.cos(a),y=cy+s*Math.sin(a);if(Math.max(Math.abs(x),Math.abs(y))>HALF)break;
      pitch=Math.max(pitch,Math.atan2(heightAt(x,y)-base+3,s)*180/Math.PI+2);
    }
  }
  return {yaw,pitch:Math.min(76,pitch),zoom,x:cx,y:cy,z:visitorLayer.wlAt(cx,cy)+.9};
}
// Smooth-water inflatable with an aluminium floor and transom; dimensions from
// Wilderness River Adventures (32 ft × 11 ft 6 in). Fittings are illustrative.
const raftMesh=(()=>{
  let layer=-2;
  const faces=[],lines=[];
  const face=(p,c)=>faces.push({p,c,layer});
  const line=(p,c,width)=>lines.push({p,c,width,layer});
  function box(x,y,z,l,w,h,top,side){
    const ring=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[x+a*l/2,y+b*w/2,z]);
    const up=ring.map(([a,b])=>[a,b,z+h]);
    for(let i=0;i<4;i++){const j=(i+1)%4;face([ring[i],ring[j],up[j],up[i]],side)}
    face(up,top);
  }
  box(-.12,0,.09,8.35,2.34,.27,'#b0b3aa','#788988');
  for(const side of [-1,1]){
    layer=side;
    const stations=[[-4.87,.09,.58],[-4.68,.32,.53],[-4.35,.46,.45],[-3.8,.49,.43],[-2,.49,.43],[0,.49,.43],[2,.49,.43],[3.65,.49,.45],[4.22,.44,.55],[4.65,.32,.68],[4.87,.07,.73]];
    const circumference=16;
    function ring(a,r,h){
      return Array.from({length:circumference},(_,i)=>{
        const theta=2*Math.PI*i/circumference;
        return [a,side*(1.26-Math.max(0,Math.abs(a)-3.8)*.23)+r*Math.cos(theta),h+r*.83*Math.sin(theta)];
      });
    }
    const rings=stations.map(s=>ring(...s));
    for(let i=1;i<rings.length;i++)for(let k=0;k<circumference;k++){
      const j=(k+1)%circumference,theta=(k+.5)*Math.PI*2/circumference,light=(1+Math.sin(theta))/2;
      face([rings[i-1][k],rings[i][k],rings[i][j],rings[i-1][j]],mix('#244354','#88a7aa',light*.94));
    }
    for(const a of [-3.8,-2,0,2,3.65]){
      const seam=ring(a,.496,.442);line([...seam,seam[0]],'#586d72',.024);
    }
    for(let i=-3;i<=3;i++){
      const a=i*1.0;
      box(a,side*1.53,.728,.17,.12,.026,'#667e80','#415c61');
      line([[a,side*1.55,.76],[a+.45,side*1.60,.68],[a+.98,side*1.55,.76]],'#dfceab',.028);
    }
  }
  layer=-3;
  for(let i=0;i<5;i++){
    const a=-2.35+i*1.20;
    box(a,0,.365,.37,2.13,.37,'#a1a49b','#82938f');
    box(a,0,.733,.44,2.2,.075,'#c2b39c','#8e8676');
    for(const b of [-1,1])line([[a-.15,b,.81],[a-.18,b,.97],[a+.14,b,.97],[a+.17,b,.81]],'#c7d3c8',.032);
    line([[a-.17,-1,.824],[a-.17,1,.824]],'#a49783',.018);
  }
  layer=0;
  for(const a of [3.26,3.61])box(a,0,.38,.30,1.94,.09,'#b5bbb4','#768581');
  // Cooler with a lid, straps and latch, guide console, transom-mounted outboard.
  box(3.91,0,.37,.65,1.12,.43,'#82a6a1','#708f8b');box(3.91,0,.80,.70,1.18,.09,'#e2ddc7','#c8c3b0');
  for(const b of [-.37,.37])line([[3.56,b,.62],[3.56,b,.91],[4.24,b,.91]],'#746f5b',.039);
  box(-3.04,-.66,.37,.50,.62,.70,'#bec4b6','#8c9a96');
  box(-3.05,-.66,1.065,.38,.46,.06,'#556d71','#506269');
  box(-4.23,0,.21,.19,1.9,.55,'#afbbb7','#808e90');
  box(-4.61,0,.13,.27,.30,.60,'#6c797a','#485b61');
  box(-4.62,0,.64,.67,.48,.38,'#566775','#394955');
  line([[-4.91,-.247,1.09],[-4.35,-.247,1.09]],'#e6996d',.046);
  for(const b of [-.79,.79])line([[-4.2,b,.64],[-4.18,b,.98],[-3.92,b,.98]],'#bdc8bd',.047);
  return {faces,lines};
})();

function paintSingaporeGround(ctx){                                            // the painter's canvas hook (named by the atlas)
  const R=CAM_R,D=CAM_D,ax=CAM_K*R[0],ay=CAM_K*R[1],bx=CAM_K*D[0],by=CAM_K*D[1],kz=CAM_K*D[2],S=SEASON;
  const vh=Math.hypot(CAM_V[0],CAM_V[1])||1;VUX=CAM_V[0]/vh;VUY=CAM_V[1]/vh;VTAN=Math.max(.12,CAM_V[2]/vh);
  const SX=(x,y)=>ax*x+ay*y+OX,SY=(x,y,z)=>bx*x+by*y+kz*z+OY,W=VIEW_BOX[0],H=VIEW_BOX[1];
  ctx.save();ctx.lineJoin=ctx.lineCap='round';
  if(NG)NG.draw(ctx);else{                                                  // no WebGL2: the canvas faces
  // detail: the finest faces that are still a pixel or two wide and that this device can draw in time (a phone gets a
  // smaller budget). Zoomed in, most of the plot is off screen, so fine faces cost no more than coarse ones did zoomed out
  const cellPx=FD*CAM_K/UPX,minQ=PHONE?2.2:1.6,budget=PHONE?42000:200000,onScreen=FIG_W*FIG_H/Math.max(.3,CAM_V[2]);
  let step=8;for(const st of [1,2,4]){const q=st*cellPx;if(q>=minQ&&Math.min((FN/st)**2,onScreen/(q*q))<=budget){step=st;break}}
  const L=look(step),Q=L.Q,col=L.col;
  const grassPattern=turfTile&&cellPx*step>7&&!S.snow?ctx.createPattern(turfTile,'repeat'):null;
  const LI=[];for(let k=0;k<Q;k++)LI.push(k*step);LI.push(FN-1);
  // the grid on the screen (only the samples this level of detail uses)
  for(const j of LI){const y=-HALF+j*FD,cx=ay*y+OX,cy=by*y+OY,o=j*FN;for(const i of LI){const x=-HALF+i*FD;SXV[o+i]=ax*x+cx;SYV[o+i]=bx*x+cy+kz*ZF[o+i]}}
  const flat=Math.sign(ax*by-ay*bx)||1,EP=.5*UPX,fx=VUX>=0,fy=VUY>=0;
  let cur=-1,path=null;
  const flush=()=>{if(path){ctx.fillStyle=css(cur);ctx.fill(path);path=null;cur=-1}};
  const face=(qi,qj)=>{const i0=LI[qi],i1=LI[qi+1],j0=LI[qj],j1=LI[qj+1],a=j0*FN+i0,b=j0*FN+i1,c=j1*FN+i1,d=j1*FN+i0;
    const x0=SXV[a],y0=SYV[a],x1=SXV[b],y1=SYV[b],x2=SXV[c],y2=SYV[c],x3=SXV[d],y3=SYV[d];
    if(((x2-x0)*(y3-y1)-(y2-y0)*(x3-x1))*flat<=0)return;                   // turned away from the viewer
    if((x0<0&&x1<0&&x2<0&&x3<0)||(x0>W&&x1>W&&x2>W&&x3>W)||(y0<0&&y1<0&&y2<0&&y3<0)||(y0>H&&y1>H&&y2>H&&y3>H))return;
    const q=col[qj*Q+qi];if(q!==cur){flush();cur=q;path=new Path2D()}
    const mxs=(x0+x1+x2+x3)*.25,mys=(y0+y1+y2+y3)*.25;                      // grown by half a pixel, so no hairline shows between neighbours
    let dx=x0-mxs,dy=y0-mys,f=EP/(Math.hypot(dx,dy)||1);path.moveTo(x0+dx*f,y0+dy*f);
    dx=x1-mxs;dy=y1-mys;f=EP/(Math.hypot(dx,dy)||1);path.lineTo(x1+dx*f,y1+dy*f);
    dx=x2-mxs;dy=y2-mys;f=EP/(Math.hypot(dx,dy)||1);path.lineTo(x2+dx*f,y2+dy*f);
    dx=x3-mxs;dy=y3-mys;f=EP/(Math.hypot(dx,dy)||1);path.lineTo(x3+dx*f,y3+dy*f);
    if(grassPattern){
      const ci=Math.min(GN-2,Math.floor((i0+i1)/2/F)),cj=Math.min(GN-2,Math.floor((j0+j1)/2/F)),v=cj*GN+ci;
      if(!WFRAC[cj*(GN-1)+ci]&&SLOPE[v]<STEEP[0]&&(!CLASS[COVER[v]]||['grass','wood','scrub','wetland'].includes(CLASS[COVER[v]]))){
        flush();
        const metre=LAWN_SPAN/turfTile.width,wx=-HALF+i0*FD,wy=-HALF+j0*FD;
        const xx=(x1-x0)/((i1-i0)*FD),yx=(y1-y0)/((i1-i0)*FD),xy=(x3-x0)/((j1-j0)*FD),yy=(y3-y0)/((j1-j0)*FD);
        grassPattern.setTransform(new DOMMatrix([xx*metre,yx*metre,xy*metre,yy*metre,x0-xx*wx-xy*wy,y0-yx*wx-yy*wy]));
        ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.lineTo(x2,y2);ctx.lineTo(x3,y3);ctx.closePath();
        ctx.fillStyle=grassPattern;ctx.fill();
      }
    }
  };
  if(step>=F){                                                               // one face per sample cell or coarser
    for(let qj=fy?0:Q-1;fy?qj<Q:qj>=0;qj+=fy?1:-1)for(let qi=fx?0:Q-1;fx?qi<Q:qi>=0;qi+=fx?1:-1){face(qi,qj);
      if(step===F){const ps=PIECES.get(qj*(GN-1)+qi);if(ps){flush();shore(ps)}}}
  }else{const B=F/step,C=GN-1;                                               // finer than the samples: each sample cell's faces, then the water lying on it
    for(let cj=fy?0:C-1;fy?cj<C:cj>=0;cj+=fy?1:-1)for(let ci=fx?0:C-1;fx?ci<C:ci>=0;ci+=fx?1:-1){
      for(let v=fy?0:B-1;fy?v<B:v>=0;v+=fy?1:-1)for(let u=fx?0:B-1;fx?u<B:u>=0;u+=fx?1:-1)face(ci*B+u,cj*B+v);
      const ps=PIECES.get(cj*C+ci);if(ps){flush();shore(ps)}}}
  flush();
  function shore(ps){for(const p of ps){const xy=p.xy,n=xy.length/2,w=new Path2D();w.moveTo(SX(xy[0],xy[1]),SY(xy[0],xy[1],p.z));
    for(let k=1;k<n;k++)w.lineTo(SX(xy[2*k],xy[2*k+1]),SY(xy[2*k],xy[2*k+1],p.z));ctx.fillStyle=css(p.dark?L.shoreDark:L.shore);ctx.fill(w)}}
  // bedding lines on the cliffs
  if(BAND>0&&step*cellPx<9){const B=beds(step),p=new Path2D(),V=CAM_V;
    for(let i=0;i<B.length;i+=8){if(B[i+5]*V[0]+B[i+6]*V[1]+B[i+7]*V[2]<=.03)continue;
      const z=B[i+4],xa=SX(B[i],B[i+1]),ya=SY(B[i],B[i+1],z);if(xa<-8||ya<-8||xa>W+8||ya>H+8)continue;
      if(hidden((B[i]+B[i+2])*.5,(B[i+1]+B[i+3])*.5,z)>1.2)continue;
      p.moveTo(xa,ya);p.lineTo(SX(B[i+2],B[i+3]),SY(B[i+2],B[i+3],z))}
    ctx.strokeStyle=css(pack(lit(hx(TR.bedLine||'#5a2f2c'),S.warm?.8:1,S)));ctx.globalAlpha=TR.bedAlpha??.26;ctx.lineWidth=Math.max(.75*UPX,.5*CAM_K);ctx.stroke(p);ctx.globalAlpha=1}
  // the cut sides of the block that face the viewer: the rock beds in section, down to a base below the lowest ground
  const SIDES=[[0,-1,k=>k],[1,0,k=>k*FN+FN-1],[0,1,k=>(FN-1)*FN+k],[-1,0,k=>k*FN]];
  for(const [nx,ny,at] of SIDES){if(nx*VUX+ny*VUY<=.02)continue;
    const p=new Path2D(),v0=at(0),v1=at(FN-1),foot=v=>SYV[v]+kz*(-SLAB-ZF[v]);
    for(const k of LI){const v=at(k);k?p.lineTo(SXV[v],SYV[v]):p.moveTo(SXV[v],SYV[v])}
    p.lineTo(SXV[v1],foot(v1));p.lineTo(SXV[v0],foot(v0));p.closePath();
    ctx.save();ctx.clip(p);const lam=Math.max(0,nx*SUN[0]+ny*SUN[1])/SUN[2]*.6+.42;
    const e0=M.low-SLAB/VX,b0=Math.floor(e0/BED),b1=Math.ceil(M.high/BED);
    for(let bd=b0;bd<=b1;bd++){const e=bd*BED,za=(e-M.low)*VX,zb=za+BED*VX+.5,under=e<M.low-BED*.5;
      let c=rockAt(Math.max(e+BED*.5,M.low));if(under)c=mx(c,[70,46,52],.16);if(S.wet)c=mx(c,[86,92,124],.2);
      ctx.fillStyle=css(pack(lit(c,lam,S)));ctx.beginPath();
      ctx.moveTo(SXV[v0],SYV[v0]+kz*(za-ZF[v0]));ctx.lineTo(SXV[v1],SYV[v1]+kz*(za-ZF[v1]));ctx.lineTo(SXV[v1],SYV[v1]+kz*(zb-ZF[v1]));ctx.lineTo(SXV[v0],SYV[v0]+kz*(zb-ZF[v0]));ctx.closePath();ctx.fill()}
    ctx.restore()}
  }
  // lines on the ground, broken where nearer ground hides them
  if(!NG&&SCENE.paving){
    for(const [kind,polys] of Object.entries(SCENE.paving)){
      const paved=new Path2D();
      for(const poly of polys)for(const ring of poly){
        ring.forEach(([x,y],i)=>{
          const px=SX(x,y),py=SY(x,y,heightAt(x,y)+.04);
          if(i)paved.lineTo(px,py);else paved.moveTo(px,py);
        });paved.closePath();
      }
      ctx.fillStyle={road:'#aaa69c',lane:'#d4c8ae',square:'#dcd1bc'}[kind];ctx.fill(paved,'evenodd');
    }
  }
  for(const l of LINES){
    if(!NG&&SCENE.paving&&(l.cls==='path'||l.cls==='road'))continue;
    if(!NG&&TR.pathWidth&&(l.cls==='path'||l.cls==='road')){
      const width=l.cls==='road'?4:TR.pathWidth,route=new Path2D();
      for(let i=1;i<l.x.length;i++){
        const x=l.x[i-1],y=l.y[i-1],dx=l.x[i]-x,dy=l.y[i]-y,d=Math.hypot(dx,dy);
        if(d<.001)continue;
        const nx=-dy*width/(2*d),ny=dx*width/(2*d),mx=x+dx*.5,my=y+dy*.5,mz=heightAt(mx,my);
        if(hidden(mx,my,mz)>.35||SLOPE[vAt(mx,my)]>1.4)continue;
        [[x+nx,y+ny],[x+dx+nx,y+dy+ny],[x+dx-nx,y+dy-ny],[x-nx,y-ny]].forEach(([px,py],k)=>{
          const sx=SX(px,py),sy=SY(px,py,heightAt(px,py)+.04);if(k)route.lineTo(sx,sy);else route.moveTo(sx,sy);
        });route.closePath();
      }
      ctx.fillStyle=l.cls==='road'?'#aaa69c':'#b5ae99';ctx.fill(route);continue;
    }
    if(NG&&TR.pathWidth&&(l.cls==='path'||l.cls==='road'))continue;
    if(NG&&RILLS&&l.cls==='stream')continue;
    const p=new Path2D(),n=l.x.length;let on=false;
    const channel=filmFrame&&(l.cls==='river'||l.cls==='stream');
    for(let i=0;i<n;i++){
      // When both a centreline and a wet polygon were mapped, leave the
      // water shader visible. Keep the line upstream of the mapped reach.
      if(channel&&NG){
        const col=Math.floor((l.x[i]+HALF)/GD),row=Math.floor((l.y[i]+HALF)/GD);
        if(col>=0&&col<GN-1&&row>=0&&row<GN-1&&WFRAC[row*(GN-1)+col]>128){
          on=false;continue;
        }
      }
      const vis=hidden(l.x[i],l.y[i],l.z[i])<.9;if(!vis){on=false;continue}
      const x=SX(l.x[i],l.y[i]),y=SY(l.x[i],l.y[i],l.z[i]);if(on)p.lineTo(x,y);else p.moveTo(x,y);on=true}
    if(l.cls==='road'){ctx.strokeStyle=mix(PALN.road,'#4a4048',.3);ctx.lineWidth=Math.max(2.4*UPX,7*CAM_K);ctx.stroke(p);ctx.strokeStyle=PALN.road;ctx.lineWidth=Math.max(1.5*UPX,5.4*CAM_K);ctx.stroke(p)}
    else if(l.cls==='path'){if(2*CAM_K>3*UPX){ctx.strokeStyle=mix(PALN.path,'#7a5040',.4);ctx.lineWidth=2.5*CAM_K;ctx.stroke(p);ctx.strokeStyle=mix(PALN.path,'#d9ae86',.5);ctx.lineWidth=2.5*CAM_K-1.4*UPX;ctx.stroke(p)}
      else{ctx.strokeStyle=PALN.path;ctx.lineWidth=Math.max(1.2*UPX,1.6*CAM_K);ctx.setLineDash([3.4*UPX,2.6*UPX]);ctx.stroke(p);ctx.setLineDash([])}}
    else if(l.cls==='wash'){ctx.strokeStyle=PALN.path;ctx.globalAlpha=.45;ctx.lineWidth=Math.max(1*UPX,3*CAM_K);ctx.stroke(p);ctx.globalAlpha=1}   // a dry wash: pale sand, never blue
    else if(l.cls==='stream'||l.cls==='river'){
      const pigment=S.water||PALN.water,width=Math.max(1.1*UPX,(l.cls==='river'?8:(RILLS?1.26:2.4))*CAM_K);
      ctx.strokeStyle=pigment;ctx.lineWidth=width;ctx.stroke(p);
      if(channel&&width>3*UPX&&!S.ice){
        ctx.save();
        ctx.lineWidth=width*.62;ctx.strokeStyle=mix(pigment,PALN.deep,.52);ctx.stroke(p);
        ctx.lineWidth=Math.min(width*.14,1.16*UPX);ctx.globalAlpha=.52;
        ctx.strokeStyle=mix(pigment,PALN.sky||'#cfe4e6',.72);
        ctx.setLineDash([1.8,7.2,.64,4,3.9,12,1.3,9]);ctx.stroke(p);
        ctx.restore();
      }
    }
    else{ctx.strokeStyle='#4a4a4a';ctx.lineWidth=.8*UPX;ctx.stroke(p)}}
  // The GPU draws these opaque solids with the ground's depth buffer. The
  // Canvas fallback paints each visible polygon individually, far to near.
  if(!NG){
    const faces=[],colours=['#c3bdad','#a59985','#9b9387','#526459'];
    for(const stair of STAIRS)for(const {v,mat} of stair.faces){
      const mid=v.reduce((p,q)=>p.map((val,i)=>val+q[i]/v.length),[0,0,0]);
      const [x,y,z]=mid;if(hidden(x,y,z)>.38)continue;
      const sx=SX(x,y),sy=SY(x,y,z);if(sx < -4||sx>W+4||sy < -4||sy>H+4)continue;
      faces.push({v,mat,d:dot3(mid,CAM_V)});
    }
    faces.sort((a,b)=>a.d-b.d);
    for(const {v,mat} of faces){
      ctx.beginPath();v.forEach(([x,y,z],i)=>{if(i)ctx.lineTo(SX(x,y),SY(x,y,z));else ctx.moveTo(SX(x,y),SY(x,y,z))});
      ctx.closePath();ctx.fillStyle=colours[mat-11];ctx.fill();
    }
  }
  // ripples on the water
  if(!NG&&RIPPLES.length&&!S.ice){const lt=new Path2D(),dk=new Path2D(),t=NOW;
    for(const r of RIPPLES){
      const dir=.28+.18*Math.sin(r.ph),dx=Math.cos(dir),dy=Math.sin(dir);
      const shift=Math.sin(t*.45+r.ph)*HALF*.0012;
      const x=r.x-dy*shift,y=r.y+dx*shift;
      const hl=r.len*(.56+.16*Math.sin(t*.6+r.ph));
      const reach=hl*CAM_K+3;
      if(SX(x,y)<-reach||SY(x,y,r.z)<-reach||SX(x,y)>W+reach||SY(x,y,r.z)>H+reach||hidden(x,y,r.z)>.5)continue;
      const p=r.k>.55?lt:dk;
      p.moveTo(SX(x-dx*hl,y-dy*hl),SY(x-dx*hl,y-dy*hl,r.z));
      const bx=x-hl*(.15*dx+.12*dy),by=y+hl*(.12*dx-.15*dy);
      p.quadraticCurveTo(SX(bx,by),SY(bx,by,r.z),SX(x+dx*hl,y+dy*hl),SY(x+dx*hl,y+dy*hl,r.z));
    }
    ctx.lineWidth=Math.max(.9*UPX,HALF*.001*CAM_K);
    ctx.strokeStyle=PALN.deep;ctx.globalAlpha=.3;ctx.stroke(dk);ctx.strokeStyle=mix(PALN.shallow,'#ffffff',.7);ctx.globalAlpha=.6;ctx.stroke(lt);ctx.globalAlpha=1}
  const LAND=[];let flushLand=null,bushCut=[],bushOutline=null;   // things on the ground drawn far to near with the plants: people, tents, railings
  // Three interlocking masses give thickets a broken skyline and a shaded foot.
  if(NG){
    const families=[...(SEASON.bushColours||TR.riparian?.bushColours||[['#617653','#829661','#a4b47c'],['#526e59','#779364','#a1b783']]),
      ['#85805b','#a29e70','#beb782'],['#758574','#96a38a','#b3bda4'],['#907c58','#a89670','#c7b587']];
    const layers=families.map(()=>[new Path2D(),new Path2D(),new Path2D()]);
    const transform=new DOMMatrix();
    function stamp(path,shape,x,y,w,h){
      transform.a=w;transform.d=h;transform.e=x;transform.f=y;
      path.addPath(BUSH_SHAPES[shape],transform);
    }
    function bushShape(bx,by,bz,r,kind,pick){
      const x=SX(bx,by),y=SY(bx,by,bz),rs=Math.max(.48*UPX,r*CAM_K);
      const seed=bx*3.7+by*1.9,variant=rnd(seed),shape=Math.floor(variant*8);
      const family=kind?2+Math.floor(variant*3):Math.floor(variant*2),p=pick(family);
      const h=rs*(kind?.72:1.04),cy=y-h*.63;
      stamp(p[0],shape,x,cy,rs,h*.77);
      if(rs<1.5*UPX)return family;
      const flip=variant>.5?1:-1;
      stamp(p[1],(shape+2)%8,x-rs*.29,cy-h*.19,rs*.73,h*.65);
      stamp(p[1],(shape+5)%8,x+rs*.48,cy-h*.07,rs*.56,h*.50);
      if(rs<3*UPX)return family;
      stamp(p[0],(shape+6)%8,x+flip*rs*.78,cy+h*.14,rs*.43,h*.4);
      stamp(p[2],(shape+1)%8,x+flip*rs*.25,cy-h*.51,rs*.49,h*.38);
      stamp(p[2],(shape+3)%8,x-rs*.68,cy-h*.17,rs*.36,h*.28);
      return family;
    }
    // a bush near a trail or where people stand can stand in front of a person: drawWho cuts that part of the person
    // away so the bush shows (all bushes stay in the batch below, so neighbouring thickets still merge tone by tone)
    bushCut=[];
    for(const [bx,by,bz,r,kind,nearPeople] of NG.bushes){
      const x=SX(bx,by),y=SY(bx,by,bz),rs=Math.max(.48*UPX,r*CAM_K);
      if(roofsAtGround[vAt(bx,by)]>bz+.5)continue;
      if(x+rs*1.5<0||x-rs*1.5>W||y+rs<0||y-rs*2>H||hidden(bx,by,bz)>r*.9)continue;
      if(nearPeople)bushCut.push({bx,by,bz,r,kind,x,y,rs});
      bushShape(bx,by,bz,r,kind,family=>layers[family]);
    }
    bushOutline=(b,path)=>bushShape(b.bx,b.by,b.bz,b.r,b.kind,()=>[path,path,path]);
    for(let tone=0;tone<3;tone++)families.forEach((col,i)=>{
      ctx.fillStyle=css(pack(lit(hx(col[tone]),1,S)));ctx.fill(layers[i][tone]);
    });
  }
  // visitors: boats with their wakes on the water, then everything on land far to near (people, railing, tents)
  if(visitorLayer.vis){const V=visitorLayer.vis,t=NOW,P2=(x,y,z)=>[SX(x,y),SY(x,y,z)],ink='#2b2420',lw=Math.max(.5*UPX,.0*UPX);
    const poly=(pts,z,fill,stroke)=>{ctx.beginPath();pts.forEach((q,i)=>{const [a,b]=P2(q[0],q[1],z);i?ctx.lineTo(a,b):ctx.moveTo(a,b)});ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=lw;ctx.stroke()}};
    // a person: legs, body, arms, head (and a hat); a dot pair when it is only a few pixels tall
    const DOTS=new Map(),dot=(c,x,y,r)=>{let p=DOTS.get(c);if(!p){p=new Path2D();DOTS.set(c,p)}p.moveTo(x+r,y);p.arc(x,y,r,0,6.283)};
    // Figure dimensions are in metres. On boats z is the bench top for a seated
    // figure and the deck for the skipper. All poses share the same head and torso.
    const person=(x,y,z,o,walk)=>{
      const seat=o.kind==='sit',climb=o.kind==='climb',photo=o.kind==='photo';
      const face=o.face||[1,0],length=Math.hypot(...face)||1,dx=face[0]/length,dy=face[1]/length;
      const hip=seat?.08:.90,lean=climb?.09:seat?.04:0;
      const point=(f,r,h)=>P2(x+dx*f-dy*r,y+dy*f+dx*r,z+h);
      const head=point(lean+.025,0,hip+.70),c=CAM_K;
      if(c/UPX<2.2){
        dot(o.c,...point(lean,0,hip+.34),.245*c);
        dot(o.hat||o.s,...head,.135*c);return;
      }
      const near=dx*VUY-dy*VUX>=0?1:-1;
      const shade=(col,v)=>mix(col,'#413744',v);
      const stroke=(pts,width,col)=>{
        ctx.beginPath();ctx.moveTo(...pts[0]);for(const p of pts.slice(1))ctx.lineTo(...p);
        ctx.strokeStyle=col;ctx.lineWidth=width*c;ctx.lineCap=ctx.lineJoin='round';ctx.stroke();
      };
      const ellipse=(p,rx,ry,col)=>{
        ctx.fillStyle=col;ctx.beginPath();ctx.ellipse(...p,rx*c,ry*c,0,0,Math.PI*2);ctx.fill();
      };
      const phase=climb?Math.sin(o.step):walk?Math.sin(o.ph+t*(o.v||1)*5.5):0;
      function leg(s){
        const ankle=o.feet?.[s===1?1:0];
        const foot=ankle?P2(...ankle):point(seat?.37:phase*s*.21,s*.115,seat?-.39:.045);
        const knee=point(seat?.38:climb?.19+.09*s*phase:.045+s*.14*phase,s*.11,seat?.02:.46+(climb?.08*s*phase:0));
        stroke([point(0,s*.095,hip),knee,foot],.133,shade(o.t,s===near?.08:.24));
        const toe=[foot[0]+(dx*CAM_R[0]+dy*CAM_R[1])*.125*c,foot[1]+(dx*CAM_D[0]+dy*CAM_D[1])*.125*c];
        stroke([foot,toe],.112,'#554b47');
      }
      function arm(s){
        const shoulder=point(lean,s*.182,hip+.46);
        const elbow=point(lean+(seat?.08:climb?.07:-phase*s*.09),s*.213,hip+.21);
        const wrist=point(lean+(o.kind==='worker'?.28+.04*Math.sin(t*1.4+o.ph):photo?.24:seat?.28:climb?.26:.045-phase*s*.16),s*(photo?.09:.205),hip+(o.kind==='worker'?.18:photo?.61:seat?.105:climb?.29:-.02));
        stroke([shoulder,elbow,wrist],.093,shade(o.c,s===near?.12:.30));ellipse(wrist,.049,.061,o.s);
      }
      if(PERSON_PART!==2){leg(-near);leg(near)}if(PERSON_PART===1)return;arm(-near);
      // A tapered jacket has shoulder width even when seen in profile.
      const chest=point(lean,0,hip+.49),waist=point(0,0,hip+.01);
      const shoulderWidth=(.115+.095*Math.abs(dx*VUX+dy*VUY))*c,waistWidth=shoulderWidth*.81;
      ctx.beginPath();ctx.moveTo(chest[0]-shoulderWidth*.68,chest[1]-.025*c);
      ctx.quadraticCurveTo(chest[0]-shoulderWidth*1.12,chest[1],chest[0]-shoulderWidth,chest[1]+.12*c);
      ctx.lineTo(waist[0]-waistWidth,waist[1]);ctx.quadraticCurveTo(waist[0],waist[1]+.05*c,waist[0]+waistWidth,waist[1]);
      ctx.lineTo(chest[0]+shoulderWidth,chest[1]+.11*c);ctx.quadraticCurveTo(chest[0]+shoulderWidth,chest[1]-.035*c,chest[0]+shoulderWidth*.48,chest[1]-.025*c);
      ctx.closePath();ctx.fillStyle=o.c;ctx.fill();ctx.strokeStyle=shade(o.c,.48);ctx.lineWidth=Math.max(.29*UPX,.015*c);ctx.stroke();
      if(o.pfd){
        ctx.fillStyle='#364747';ctx.fillRect(chest[0]-waistWidth,chest[1]+(waist[1]-chest[1])*.61,2*waistWidth,.042*c);
        stroke([point(lean+.09,-.08,hip+.46),point(lean+.10,-.065,hip+.34)],.039,'#f3dbc0');
      }
      if(o.pack){
        const back=point(-.17,0,hip+.30);
        ellipse(back,.135,.195,'#9e6548');
        stroke([point(.08,near*.135,hip+.49),point(.075,near*.145,hip+.20)],.044,'#d3af79');
        const hand=point(.045-phase*near*.16,near*.205,hip-.02);
        stroke([hand,point(.16-phase*near*.28,near*.31,.02)],.027,'#51575c');
      }
      arm(near);stroke([point(lean,0,hip+.49),head],.12,o.s);
      ellipse(head,.116,.135,o.s);
      ctx.beginPath();ctx.ellipse(head[0],head[1]-.033*c,.121*c,.104*c,0,Math.PI*.98,Math.PI*2.02);ctx.fillStyle=o.hat||'#54433c';ctx.fill();
      if(c/UPX>17){
        const profile=dx*CAM_R[0]+dy*CAM_R[1],front=dx*VUX+dy*VUY;
        if(front>-.5){
          ellipse([head[0]+profile*.096*c,head[1]+.012*c],.032,.028,o.s);
          ellipse([head[0]+profile*.069*c,head[1]-.016*c],.010,.010,'#5f4c40');
        }
      }
      if(CITY.life==='rice'&&o.kind==='worker'){
        const x=head[0],y=head[1]-.095*c;
        ctx.fillStyle='#e8c982';ctx.beginPath();ctx.moveTo(x-.24*c,y+.065*c);
        ctx.lineTo(x-.015*c,y-.14*c);ctx.lineTo(x+.24*c,y+.065*c);ctx.closePath();ctx.fill();
      }else if(o.hat)ellipse([head[0]+.024*c*(dx*CAM_R[0]+dy*CAM_R[1]),head[1]-.055*c],.163,.032,o.hat);
      if(photo)stroke([point(.19,-.07,hip+.61),point(.19,.07,hip+.61)],.082,'#464c4a');
    };
    // boats
    const foam=mix(PALN.foam||'#e2f3ea','#ffffff',.3),onScreen=(x,y)=>{const [a,b]=P2(x,y,0);return a>-40&&b>-60&&a<W+40&&b<H+60};
    for(const B of V.boats){
      const loc=riverBoat(B,t);if(!loc)continue;
      const {cx,cy,dx,dy,z}=loc,px=-dy,py=dx;
      const [sx,sy]=P2(cx,cy,z);
      if(sx< -25||sy< -25||sx>W+25||sy>H+25||hidden(cx,cy,z)>1)continue;
      if(B.kind==='yacht'||B.kind==='caique'){
        // a sailing catamaran or a small wooden fishing boat: flat faces sorted far to near, a wake behind
        const jobs=[],yacht=B.kind==='yacht';
        const depth=([a,b,h])=>(dx*a+px*b)*CAM_V[0]+(dy*a+py*b)*CAM_V[1]+h*CAM_V[2];
        const at=(a,b,h)=>P2(cx+dx*a+px*b,cy+dy*a+py*b,z+h);
        const face=(p,col,bias=0,ink='#3a4650')=>jobs.push([bias+p.reduce((n,v)=>n+depth(v),0)/p.length,()=>{
          ctx.beginPath();p.forEach((v,i)=>i?ctx.lineTo(...at(...v)):ctx.moveTo(...at(...v)));ctx.closePath();
          ctx.fillStyle=col;ctx.fill();ctx.lineWidth=.4*UPX;ctx.strokeStyle=mix(col,ink,.45);ctx.stroke()}]);
        const shade=(col,n)=>{const k=Math.max(0,n[0]*SUN[0]+n[1]*SUN[1]+n[2]*SUN[2]);return mix(col,'#43506a',.32*(1-k))};
        const nrm=(nb)=>[px*nb,py*nb,0];
        const Lw=yacht?13:7.2;
        ctx.save();
        for(const side of [-1,1])for(let i=0;i<14;i++){
          const u=(i+(t*.8+B.ph)%1)/14,back=u*Lw*1.6,f=-Lw*.48-back,edge=side*((yacht?3.4:1.1)+back*.24);
          const p=at(f,edge,.02),q=at(f-1.1,edge+side*.5,.02);
          ctx.globalAlpha=(1-u)**1.5*.5;ctx.strokeStyle=foam;ctx.lineWidth=Math.max(.5*UPX,(1-u*.6)*.16*CAM_K);
          ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(...q);ctx.stroke();
        }
        ctx.globalAlpha=.26;ctx.fillStyle=foam;
        for(let i=0;i<10;i++){const u=(rnd(i*3.7+B.ph)+t*.25)%1,q=at(-Lw*.5-u*Lw*.9,(rnd(i+1.3)-.5)*(yacht?5:1.4)*(1+u),.02);
          ctx.beginPath();ctx.ellipse(...q,(.10+.14*u)*CAM_K,(.06+.06*u)*CAM_K,0,0,Math.PI*2);ctx.fill()}
        ctx.restore();
        if(yacht){
          const W='#f6f5f0',G='#dcdfe0';
          for(const b0 of [-2.65,2.65]){
            const o=b0+(b0>0?.48:-.48),i=b0-(b0>0?.48:-.48),so=Math.sign(b0);
            face([[-6.2,o,0],[3,o,0],[3,o,1.15],[-6.2,o,1.15]],shade(W,nrm(so)),-1);
            face([[3,o,0],[6.6,b0,.25],[6.6,b0,1.3],[3,o,1.15]],shade(W,[dx*.6+px*so*.8,dy*.6+py*so*.8,0]),-1);
            face([[-6.2,i,0],[3,i,0],[3,i,1.15],[-6.2,i,1.15]],shade(G,nrm(-so)),-2);
            face([[-6.2,b0-.48,1.15],[3,b0-.48,1.15],[6.6,b0,1.3],[3,b0+.48,1.15],[-6.2,b0+.48,1.15]],W,0);
            face([[-6.2,b0-.48,0],[-6.2,b0+.48,0],[-6.2,b0+.48,1.15],[-6.2,b0-.48,1.15]],shade(G,[-dx,-dy,0]),-1);
          }
          face([[1.4,-2.2,1.05],[5.7,-2.2,1.05],[5.7,2.2,1.05],[1.4,2.2,1.05]],'#66747c',.5);
          const cab=[[-4.6,-2.2],[1.4,-2.2],[1.4,2.2],[-4.6,2.2]];
          for(let k=0;k<4;k++){const a=cab[k],e=cab[(k+1)%4],n=[(e[1]-a[1]),-(e[0]-a[0])],l=Math.hypot(...n);
            const nw=[(dx*n[0]+px*n[1])/l,(dy*n[0]+py*n[1])/l,0];
            face([[a[0],a[1],1.15],[e[0],e[1],1.15],[e[0],e[1],2.35],[a[0],a[1],2.35]],shade(W,nw),1);
            face([[a[0]+(e[0]-a[0])*.1,a[1]+(e[1]-a[1])*.1,1.6],[a[0]+(e[0]-a[0])*.9,a[1]+(e[1]-a[1])*.9,1.6],[a[0]+(e[0]-a[0])*.9,a[1]+(e[1]-a[1])*.9,2.0],[a[0]+(e[0]-a[0])*.1,a[1]+(e[1]-a[1])*.1,2.0]],'#34424c',1.2)}
          face(cab.map(([a,b])=>[a,b,2.35]),W,2);
          const sb=Math.sin(B.ph)>0?1.3:-1.3;
          const rig=(a,b,col,width,layer)=>jobs.push([layer,()=>{
            ctx.beginPath();ctx.moveTo(...at(...a));ctx.lineTo(...at(...b));
            ctx.lineWidth=Math.max(.38*UPX,width*CAM_K);ctx.strokeStyle=col;ctx.stroke();
          }]);
          const mast=[.9,0,15.6];
          rig([.9,0,2.35],mast,'#68777b',.085,3);
          rig(mast,[6.4,0,1.3],'#77858a',.038,3);
          for(const side of [-1,1])rig(mast,[-2.7,side*2.55,1.15],'#869093',.032,3);
          // Cross-seams and a bowed middle panel give each sail a leech, luff and belly.
          function sail(head,tack,clew,belly){
            const point=(v,u)=>head.map((h,i)=>h*v+(1-v)*(tack[i]*(1-u)+clew[i]*u)+(i===1?belly*(1-v)*Math.sin(u*Math.PI):0));
            for(const [u,end,col] of [[0,.48,'#fff9e9'],[.48,1,'#e8e3d3']])
              face([point(0,u),point(0,end),head],col,4,'#c1c0b3');
            for(const v of [.23,.48,.7]){
              rig(point(v,0),point(v,.48),'#c7c6be',.027,4.4);
              rig(point(v,.48),point(v,1),'#ceccc2',.027,4.4);
            }
          }
          sail([.9,0,15.1],[.9,0,2.95],[-4.85,sb,3.18],sb*.56);
          sail([1.12,0,13.95],[6.18,0,1.64],[1.7,sb*.83,2.48],sb*.32);
          rig([.9,0,2.9],[-4.85,sb,3.12],'#696f70',.08,4.6);
          for(let k=0;k<B.crew.length;k++){const a=[3.2,4.4,-3.6,-4.2,2.6,4.9][k%6],b=[-1.1,.9,-1.6,1.4,1.5,-1.6][k%6];
            jobs.push([depth([a,b,1.1])+.6,()=>person(cx+dx*a+px*b,cy+dy*a+py*b,z+(a>1?1.05:2.35),{kind:k%3?'sit':'stand',face:[dx,dy],...B.crew[k]},false)])}
        }else{
          const top=[[-3.4,-.75,1.0],[-2,-1.08,.9],[1.5,-1.08,.95],[3.6,0,1.4],[1.5,1.08,.95],[-2,1.08,.9],[-3.4,.75,1.0]];
          const bot=top.map(([a,b,h])=>[a*.96,b*.8,.05]);
          for(let k=0;k<top.length;k++){const j=(k+1)%top.length,a=top[k],e=top[j];
            const n=[(e[1]-a[1]),-(e[0]-a[0])],l=Math.hypot(...n)||1,nw=[(dx*n[0]+px*n[1])/l,(dy*n[0]+py*n[1])/l,0];
            face([bot[k],bot[j],e,a],shade('#f4f1e8',nw),0);
            face([[a[0],a[1],a[2]-.2],[e[0],e[1],e[2]-.2],e,a],shade(B.c||'#2f6db5',nw),.1);
            face([bot[k],bot[j],[e[0]*.98,e[1]*.86,.22],[a[0]*.98,a[1]*.86,.22]],shade('#b8453a',nw),.05)}
          face(top.map(([a,b])=>[a*.94,b*.86,.55]),'#b98b5c',.2);
          for(const [a,b,e,f] of [[-1.7,-.62,-.3,-.62],[-.3,-.62,-.3,.62],[-.3,.62,-1.7,.62],[-1.7,.62,-1.7,-.62]]){
            const n=[(f-b),-(e-a)],l=Math.hypot(...n)||1,nw=[(dx*n[0]+px*n[1])/l,(dy*n[0]+py*n[1])/l,0];
            face([[a,b,.55],[e,f,.55],[e,f,1.75],[a,b,1.75]],shade('#f4f1e8',nw),.4)}
          face([[-1.85,-.72,1.75],[-.15,-.72,1.75],[-.15,.72,1.75],[-1.85,.72,1.75]],B.c||'#2f6db5',.6);
          jobs.push([depth([-2.6,0,.6])+.5,()=>person(cx-dx*2.6,cy-dy*2.6,z+.55,{kind:'stand',face:[dx,dy],...B.crew[0]},false)]);
        }
        jobs.sort((a,b)=>a[0]-b[0]);for(const [,draw] of jobs)draw();
        continue;
      }
      if(B.kind==='bamboo'){drawYulongRaft(ctx,P2,person,B,loc,t);continue}
      if(B.kind==='ferry'){
        const jobs=[];
        function face(p,col,order=0){
          const d=p.reduce((n,[a,b,h])=>n+(dx*a+px*b)*CAM_V[0]+(dy*a+py*b)*CAM_V[1]+h*CAM_V[2],0)/p.length;
          jobs.push([order+d,()=>{
            ctx.beginPath();p.forEach(([a,b,h],i)=>{const q=P2(cx+dx*a+px*b,cy+dy*a+py*b,z+h);i?ctx.lineTo(...q):ctx.moveTo(...q)});ctx.closePath();
            ctx.fillStyle=col;ctx.fill();ctx.lineWidth=.36*UPX;ctx.strokeStyle=mix(col,'#38494f',.28);ctx.stroke();
          }]);
        }
        for(let k=0;k<9;k++){
          const b=(k-4)*.238;
          face([[-3.8,b-.11,.25],[2.8,b-.11,.25],[3.7,b-.11,.53],[3.7,b+.11,.53],[2.8,b+.11,.25],[-3.8,b+.11,.25]],k%2?'#b6ba9c':'#d0cdac',-18);
        }
        for(const a of [-1.48,.47]){
          face([[a-.28,-.83,.63],[a+.25,-.83,.63],[a+.25,.83,.63],[a-.28,.83,.63]],'#ae7956',-10);
          for(const b of [-.48,.48]){
            const i=(a>0?2:0)+(b>0?1:0);
            jobs.push([a*(dx*VUX+dy*VUY)+b*(px*VUX+py*VUY),()=>person(cx+dx*a+px*b,cy+dy*a+py*b,z+.63,
              {kind:'sit',face:[dx,dy],pfd:true,c:['#e8a151','#dc7850','#efae5a','#db7355'][i],t:'#4f6671',s:'#ddb492',hat:i===2?'#ead4a0':null},false)]);
          }
        }
        jobs.push([-1,()=>person(cx-2.98*dx,cy-2.98*dy,z+.29,{kind:'stand',face:[dx,dy],c:'#577e90',t:'#435a65',s:'#be926d',hat:'#ddd1a6'},false)]);
        for(const a of [-2.2,1.74])for(const b of [-.95,.95])
          face([[a,b,.26],[a+.06,b,.26],[a+.06,b,2.07],[a,b,2.07]],'#657977',b*(px*VUX+py*VUY)>0?7:-7);
        for(let k=0;k<6;k++){
          const a=-2.48+k*.75;
          for(const b of [-1.11,1.11])face([[a,0,2.37],[a+.75,0,2.37],[a+.75,b,2.05],[a,b,2.05]],k%2?'#edcf8c':'#4b9996',14);
        }
        jobs.sort((a,b)=>a[0]-b[0]);for(const [,draw] of jobs)draw();
        continue;
      }
      const Lb=B.kind==='raft'?9.75:3.6,Wb=B.kind==='raft'?3.50:.7;
      const at=(a,b,zz)=>P2(cx+dx*a+px*b,cy+dy*a+py*b,zz);
      // Low, broken curling shoulders and a narrow churn trail behind the propeller.
      // The wake spreads and dissolves with distance; the bow stays in clean water.
      const raft=B.kind==='raft',wakeScale=raft?1:.39;
      ctx.save();
      for(const side of [-1,1])for(let i=0;i<18;i++){
        const u=(i+(t*.70+B.ph)%1)/18,back=(u*14+.35)*wakeScale;
        const f=-Lb*.41-back,edge=side*(Wb*.46+back*.18),w=(.17+.20*(1-u))*wakeScale;
        const phase=i*1.73+side+B.ph,offset=Math.sin(phase)*w;
        const p=at(f,edge+offset,z),m=at(f-.34*wakeScale,edge+side*w,z),q=at(f-(.48+.22*Math.sin(phase))*wakeScale,edge+side*w*.75,z);
        ctx.globalAlpha=(1-u)**1.4*(.24+.12*Math.sin(phase));ctx.strokeStyle=foam;
        ctx.lineWidth=Math.max(.42*UPX,(1-u*.68)*.095*wakeScale*CAM_K);
        ctx.beginPath();ctx.moveTo(...p);ctx.quadraticCurveTo(...m,...q);ctx.stroke();
      }
      if(raft)for(let i=0;i<36;i++){
        const u=(rnd(i*2.9)+t*.18)%1,noise=rnd(i+4)-.5;
        const q=at(-4.82-u*7.8,noise*(.40+u*2),z+.015);
        ctx.globalAlpha=(1-u)**1.55*(.12+.13*rnd(i));ctx.fillStyle=i%3?foam:'#83c9c8';
        ctx.beginPath();ctx.ellipse(...q,(.11+.16*u)*CAM_K,(.042+.081*u)*CAM_K,0,0,Math.PI*2);ctx.fill();
      }
      ctx.restore();
      if(B.kind==='raft'){
        const jobs=[],depth=([a,b,h])=>(dx*a+px*b)*CAM_V[0]+(dy*a+py*b)*CAM_V[1]+h*CAM_V[2];
        const projected=v=>at(v[0],v[1],z+v[2]);
        const nearTube=px*VUX+py*VUY>0?1:-1;
        const order=layer=>layer===-2?-100:layer===-3?-15:layer===nearTube?25:layer===-nearTube?-25:0;
        for(const {p,c,layer} of raftMesh.faces){
          jobs.push({d:order(layer)+p.reduce((n,v)=>n+depth(v),0)/p.length,draw(){
            ctx.beginPath();p.forEach((v,i)=>i?ctx.lineTo(...projected(v)):ctx.moveTo(...projected(v)));
            ctx.closePath();ctx.fillStyle=c;ctx.fill();ctx.lineWidth=.39*UPX;ctx.strokeStyle=c;ctx.stroke();
          }});
        }
        if(CAM_K/UPX>2.4)for(const {p,c,width,layer} of raftMesh.lines){
          // Sort individual sections so a rope on the far side stays behind the tube.
          for(let i=1;i<p.length;i++){
            const a=p[i-1],b=p[i];jobs.push({d:order(layer)+(depth(a)+depth(b))/2+.065,draw(){
              ctx.beginPath();ctx.moveTo(...projected(a));ctx.lineTo(...projected(b));ctx.strokeStyle=c;ctx.lineWidth=Math.max(.33*UPX,width*CAM_K);ctx.stroke();
            }});
          }
        }
        function occupant(a,b,seat,i){
          const skin=['#c88f70','#aa745c','#e8ba90','#dba485'];
          jobs.push({d:depth([a,b,seat?1.18:1.03]),draw:()=>person(cx+dx*a+px*b,cy+dy*a+py*b,z+(seat?.81:.37),
            {kind:seat?'sit':'stand',face:[dx,dy],pfd:true,c:['#d97745','#bd563e','#d49a46','#50858d'][i%4],
             t:['#47606c','#5f635b','#787165'][i%3],s:skin[i%4],hat:i%3===0?'#e3d4af':null,ph:i},false)});
        }
        for(let i=0;i<5;i++)for(const b of [-.63,.64])occupant(-2.35+i*1.2,b,true,i+(b>0?2:0));
        occupant(-3.69,-.52,false,6);
        jobs.sort((a,b)=>a.d-b.d);for(const j of jobs)j.draw();
      }
      else{const hull=[[1.8,0],[1,.33],[-1,.33],[-1.8,0],[-1,-.33],[1,-.33]].map(([a,b])=>[cx+dx*a+px*b,cy+dy*a+py*b]);poly(hull,z,mix(B.c,'#000000',.25),ink);poly(hull,z+.22,B.c,ink);
        const pa=Math.sin(B.ph+t*2.6)*.6,e1=at(Math.sin(pa)*1.1,1.1*Math.cos(pa),z+.75+.3*Math.sin(B.ph+t*2.6)),e2=at(-Math.sin(pa)*1.1,-1.1*Math.cos(pa),z+.75-.3*Math.sin(B.ph+t*2.6));
        person(cx,cy,z+.22,{...B,face:[dx,dy],kind:'sit',h:PERSON_HEIGHT,c:B.c==='#ffd60a'?'#e63946':'#ffd60a'},false);ctx.strokeStyle='#2b2420';ctx.lineWidth=Math.max(.6*UPX,.09*CAM_K);ctx.beginPath();ctx.moveTo(e1[0],e1[1]);ctx.lineTo(e2[0],e2[1]);ctx.stroke()}}
    if(tour && tour.stair && SEASON_ID===tour.season)for(const index of [0,1]){
      // A compressed visit: approach, passengers leave in order, the party climbs,
      // retraces the same steps, boards, then the launch backs clear before turning.
      const state=launchState(t,index);if(!state)continue;
      const {clock,cx,cy,dx,dy}=state,arrive=BERTH_ARRIVAL,depart=BERTH_DEPARTURE,px=-dy,py=dx;
      const z=visitorLayer.wlAt(cx,cy),hullPoint=(a,b,h=0)=>P2(cx+dx*a+px*b,cy+dy*a+py*b,z+h);
      const boatFace=(verts,fill)=>{
        ctx.beginPath();verts.forEach(([a,b,h],i)=>{const q=hullPoint(a,b,h);i?ctx.lineTo(...q):ctx.moveTo(...q)});
        ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle='#69593c';ctx.lineWidth=.58*UPX;ctx.stroke();
      };
      const line=(a,b,colour,width)=>{
        ctx.beginPath();ctx.moveTo(...hullPoint(...a));ctx.lineTo(...hullPoint(...b));
        ctx.strokeStyle=colour;ctx.lineWidth=width;ctx.stroke();
      };
      const flight=tour.stair.stops,last=flight.length-1;
      const riders=tour.party.map((p,i)=>{
        const leave=arrive+2+i*3.9,returnAt=135+(tour.party.length-1-i)*2.8;
        const u=clock<returnAt?(clock-leave)/58:1-(clock-returnAt)/58;
        return {...p,u:Math.max(0,Math.min(1,u)),aboard:u<0,goingUp:clock<returnAt};
      });
      if(Math.abs(cx)<HALF-6 && hidden(cx,cy,z)<1.5){
        const moving=clock<arrive||clock>depart,sgn=px*VUX+py*VUY>=0?1:-1;
        if(moving)for(const side of [-1,1]){
          ctx.beginPath();ctx.moveTo(...hullPoint(-4.8,side*1.45));ctx.quadraticCurveTo(...hullPoint(-8,side*2),...hullPoint(-12,side*3.15));
          ctx.strokeStyle='#c3e5dc';ctx.lineWidth=Math.max(.55*UPX,.12*CAM_K);ctx.stroke();
        }
        const rim=[[-5.6,-1.18],[-3.8,-1.62],[3.55,-1.58],[5.4,-.92],[6.05,0],[5.4,.92],[3.55,1.58],[-3.8,1.62],[-5.6,1.18]];
        boatFace(rim.map(([a,b])=>[a,b,.55]),'#c79b4c');
        const sidePanels=rim.map(([a,b],i)=>{const [c,d]=rim[(i+1)%rim.length];
          return {depth:((a+c)*dx+(b+d)*px)*VUX+((a+c)*dy+(b+d)*py)*VUY,
            pts:[[a*.93,b*.84,.04],[c*.93,d*.84,.04],[c,d,.63],[a,b,.63]]}});
        sidePanels.sort((a,b)=>a.depth-b.depth).forEach(f=>boatFace(f.pts,'#edb93c'));
        boatFace(rim.map(([a,b])=>[a*.95,b*.84,.65]),'#d9c29a');
        const closeBoat=CAM_K/UPX>4;
        if(closeBoat){
          for(let b=-1.02;b<=1.03;b+=.17)line([-5.04,b,.658],[3.14,b,.658],'#b39975',.42*UPX);
          for(const side of [-1,1])for(let i=0;i<rim.length;i++){
            const [a,b]=rim[i],[c,d]=rim[(i+1)%rim.length];
            if((b+d)*side<=0||side!==sgn)continue;
            line([a*.98,b*.96,.48],[c*.98,d*.96,.48],'#866a39',Math.max(.58*UPX,.065*CAM_K));
          }
          for(const a of [-4.75,4.7])for(const b of [-.72,.72]){
            line([a,b,.67],[a,b,.76],'#605e53',.09*CAM_K);
            line([a-.13,b,.77],[a+.13,b,.77],'#888678',.066*CAM_K);
          }
        }
        // Grab rails, seat backs and gunwales give the little launch a readable silhouette.
        for(const side of [-1,1]){
          line([-4.7,side*1.45,.72],[3.45,side*1.45,.72],'#8b693b',Math.max(.45*UPX,.08*CAM_K));
          for(let a=-4.5;a<3.45;a+=2.4)line([a,side*1.43,.73],[a,side*1.43,1.15],'#796d58',Math.max(.45*UPX,.045*CAM_K));
          line([-4.5,side*1.43,1.15],[2.7,side*1.43,1.15],'#b2b6a9',Math.max(.5*UPX,.055*CAM_K));
        }
        for(let row=0;row<4;row++){
          const a=-3.8+row*1.65;boatFace([[a,-1.18,1.09],[a+.37,-1.18,1.09],[a+.37,1.18,1.09],[a,1.18,1.09]],'#bb8c5c');
          if(closeBoat){
            for(const b of [-.86,.86])boatFace([[a,b,.66],[a+.24,b,.66],[a+.24,b,1.08],[a,b,1.08]],'#836850');
            for(let j=1;j<3;j++)line([a+j*.115,-1.18,1.095],[a+j*.115,1.18,1.095],'#805d3f',.50*UPX);
          }
          boatFace([[a,-1.18,1.075],[a,1.18,1.075],[a-.12,1.18,1.39],[a-.12,-1.18,1.39]],'#947552');
        }
        riders.forEach((p,i)=>{if(!p.aboard)return;
          const a=-3.6+Math.floor(i/2)*1.65,b=i%2?.64:-.64;
          person(cx+dx*a+px*b,cy+dy*a+py*b,z+1.09,{...p,face:[dx,dy],kind:'sit'},false);
        });
        for(const [a,b,colour] of [[1.32,-.73,'#657a99'],[1.32,.73,'#c37b52']])
          person(cx+dx*a+px*b,cy+dy*a+py*b,z+1.09,{...tour.party[1],face:[dx,dy],c:colour,kind:'sit'},false);
        person(cx+dx*3.55,cy+dy*3.55,z+.68,{...tour.skipper,face:[dx,dy]},false);
        boatFace([[3,-1.25,.64],[4.7,-1,.64],[4.45,-.85,1.46],[3.1,-1.12,1.58]],'#79a6ab');
        boatFace([[3.1,-1.12,1.58],[4.45,-.85,1.46],[4.45,.85,1.46],[3.1,1.12,1.58]],'#bdd4d0');
        for(const side of [-1,1])for(const a of [2.8,4.5])
          line([a,side*1.12,1.23],[a,side*1.12,2.42],'#7a827c',Math.max(.55*UPX,.07*CAM_K));
        for(const a of [-3.8,-.6,2.4])for(const b of [-1.27,1.27]){
          line([a,b,.76],[a,b,2.50],'#737d71',Math.max(.55*UPX,.055*CAM_K));
        }
        const canopyStart=-4.12,canopyEnd=4.8;
        for(const side of [-sgn,sgn]){
          boatFace([[canopyStart,0,2.68],[canopyEnd,0,2.68],[canopyEnd,side*1.22,2.51],[canopyStart,side*1.32,2.51]],side===sgn?'#f2c342':'#ffdb62');
          if(closeBoat)for(const a of [-3.72,-1.6,.52,2.64]){
            line([a,0,2.687],[a,side*1.27,2.52],'#d6a734',Math.max(.38*UPX,.018*CAM_K));
          }
        }
        boatFace([[canopyStart,sgn*1.32,2.51],[canopyEnd,sgn*1.22,2.51],[canopyEnd,sgn*1.22,2.43],[canopyStart,sgn*1.32,2.43]],'#c89832');
        if(closeBoat){
          for(const a of [-3.9,-.45,2.55]){
            const top=hullPoint(a,sgn*1.53,.76),bottom=hullPoint(a-.08,sgn*1.61,.26);
            ctx.beginPath();ctx.moveTo(...top);ctx.lineTo(...bottom);ctx.strokeStyle='#514d44';ctx.lineWidth=.115*CAM_K;ctx.lineCap='round';ctx.stroke();
            line([a-.015,sgn*1.57,.56],[a-.06,sgn*1.61,.32],'#8a8c7c',.058*CAM_K);
          }
          for(let ring=0;ring<3;ring++){
            ctx.beginPath();
            for(let j=0;j<=18;j++){
              const theta=Math.PI*2*j/18,p=hullPoint(-4.8+(.18+.045*ring)*Math.cos(theta),.44+(.11+.03*ring)*Math.sin(theta),.67);
              if(j)ctx.lineTo(...p);else ctx.moveTo(...p);
            }
            ctx.strokeStyle='#9c794b';ctx.lineWidth=Math.max(.4*UPX,.025*CAM_K);ctx.stroke();
          }
        }
        const life=hullPoint(-3,sgn*1.53,.74);ctx.beginPath();ctx.ellipse(...life,.27*CAM_K,.30*CAM_K,0,0,Math.PI*2);
        ctx.strokeStyle='#c5613d';ctx.lineWidth=Math.max(.55*UPX,.11*CAM_K);ctx.stroke();
        if(closeBoat)for(let j=0;j<4;j++){
          ctx.beginPath();ctx.ellipse(...life,.27*CAM_K,.30*CAM_K,0,j*Math.PI/2+.12,j*Math.PI/2+.47);
          ctx.strokeStyle='#f5dfb3';ctx.stroke();
        }
        for(let a=-4.6;a<3;a+=2.45)line([a,sgn*1.46,.65],[a,sgn*1.46,1.05],'#806b4e',.52*UPX);
        line([-4.6,sgn*1.46,1.05],[2.8,sgn*1.46,1.05],'#7d6848',.65*UPX);
      }
      const climbers=[];
      riders.forEach((p,i)=>{
        if(p.aboard)return;
        const waiting=p.u>=1;
        const k=p.u*Math.max(0,last-i*3),j=Math.floor(k),u=k-j,a=flight[j],b=flight[Math.min(last,j+1)];
        const sign=p.goingUp?1:-1,face=[sign*a.dx,sign*a.dy];
        const tread=(index,side)=>{
          const station=flight[Math.max(0,Math.min(last,index))];
          return [station.x-sign*station.dy*side*.10,station.y+sign*station.dx*side*.10,station.z+.044];
        };
        const z=a.z+u*(b.z-a.z);
        if(hidden(a.x,a.y,z)>p.h*.66) return;
        const stance=j%2?1:-1,feet=[-1,1].map(side=>{
          if(side===stance||waiting)return tread(j,side);
          const m=tread(j-1,side),n=tread(j+1,side),f=u*u*(3-2*u);
          return m.map((v,axis)=>v+(n[axis]-v)*f+(axis===2?.11*Math.sin(Math.PI*u):0));
        });
        climbers.push({x:(feet[0][0]+feet[1][0])/2,y:(feet[0][1]+feet[1][1])/2,z,p:{...p,kind:waiting?'stand':'climb',face,feet,step:k*Math.PI}});
      });
      climbers.sort((a,b)=>a.x*VUX+a.y*VUY-b.x*VUX-b.y*VUY);
      for(const o of climbers)person(o.x,o.y,o.z,o.p,false);
    }
    for(const [c,p] of DOTS){ctx.fillStyle=c;ctx.fill(p)}DOTS.clear();
    // the viewing area at the main viewpoint: a pale paved apron
    if(V.pad&&!(hidden(V.pad[0][0],V.pad[0][1],V.pad[0][2])>2)){ctx.beginPath();V.pad.forEach((q,i)=>{const [a,b]=P2(q[0],q[1],q[2]+.05);i?ctx.lineTo(a,b):ctx.moveTo(a,b)});ctx.closePath();ctx.fillStyle=PALN.pad||'#e8d8bf';ctx.fill();ctx.strokeStyle=mix(PALN.pad||'#e8d8bf','#5a3a2a',.35);ctx.lineWidth=lw;ctx.stroke()}
    // land items far to near
    const LI2=[];
    if(SCENE.tea)drawTeaActivity(ctx,LI2,P2,person,t);
    if(SCENE.park)drawSnowpark(ctx,LI2,P2,t);
    function paintVisitor(x,y,z,o,walking){
      if(!NG||!RICE_CROP||o.kind!=='worker'||S.id==='water'){person(x,y,z,o,walking);return}
      const c=CAM_K,u=SX(x,y),v=SY(x,y,z+(S.id==='gold'?.56:.43));
      ctx.save();ctx.beginPath();ctx.moveTo(u-c,v-3*c);ctx.lineTo(u+c,v-3*c);
      for(let i=0;i<=18;i++)ctx.lineTo(u+c*(1-i/9),v+(.065*Math.sin(i*2.1+o.ph)+.035*Math.cos(i*4.8))*c);
      ctx.closePath();ctx.clip();person(x,y,z,o,walking);ctx.restore();
    }
    for(const o of V.people){if(o.terrace&&SEASON_ID==='winter')continue;if(SEASON.crowd!=null&&rnd(o.x*.731+o.y*1.377)>SEASON.crowd)continue;let x=o.x,y=o.y,walk=false;if(o.kind==='stroll'){const q=(1-Math.cos(o.ph+t*o.v*.35))/2;x=o.x+(o.x1-o.x)*q;y=o.y+(o.y1-o.y)*q;walk=Math.abs(Math.sin(o.ph+t*o.v*.35))>.15}if(V.inland)[x,y]=V.inland(x,y);{const zz=o.fixedZ?o.z:visitorLayer.zg(x,y);LI2.push({d:x*VUX+y*VUY,f:()=>paintVisitor(x,y,zz,o,walk),x,y,z:o.z,h:o.h,who:1,zz,seated:o.kind==='sit',face:o.face})}}
    for(const w of V.walkers){if(w.pack&&w.winterQuiet&&SEASON_ID==='winter')continue;if(SEASON.crowd!=null&&rnd(w.u*13.17+w.side*7.71+w.v)>SEASON.crowd)continue;const q=(w.u*w.len+w.v*t)%(2*w.len),sv=w.s0+(q<w.len?q:2*w.len-q),c=w.cum,l=w.l;let i=1;while(i<c.length-1&&c[i]<sv)i++;
      const u=(sv-c[i-1])/((c[i]-c[i-1])||1),dx=l.x[i]-l.x[i-1],dy=l.y[i]-l.y[i-1],dl=Math.hypot(dx,dy)||1;let x=l.x[i-1]+dx*u-dy/dl*w.side,y=l.y[i-1]+dy*u+dx/dl*w.side;
      if(V.inland)[x,y]=V.inland(x,y);
      LI2.push({d:x*VUX+y*VUY,f:()=>person(x,y,visitorLayer.zg(x,y),{...w,face:q<w.len?[dx,dy]:[-dx,-dy]},true),x,y,z:visitorLayer.zg(x,y),h:w.h,who:1,face:q<w.len?[dx,dy]:[-dx,-dy]})}
    if(V.rail)for(let i=0;i<V.rail.length-1;i++){const a=V.rail[i],b=V.rail[i+1];LI2.push({d:(a[0]+b[0])/2*VUX+(a[1]+b[1])/2*VUY,x:a[0],y:a[1],z:a[2],h:1.1,f:()=>{
      const pa=P2(a[0],a[1],a[2]),pb=P2(b[0],b[1],b[2]),ta=SY(a[0],a[1],a[2]+1.05),tb=SY(b[0],b[1],b[2]+1.05),ma=SY(a[0],a[1],a[2]+.55),mb=SY(b[0],b[1],b[2]+.55);
      ctx.strokeStyle='#4a4038';ctx.lineWidth=Math.max(.6*UPX,.09*CAM_K);ctx.beginPath();ctx.moveTo(pa[0],pa[1]);ctx.lineTo(pa[0],ta);ctx.moveTo(pa[0],ta);ctx.lineTo(pb[0],tb);ctx.moveTo(pa[0],ma);ctx.lineTo(pb[0],mb);ctx.stroke()}})}
    for(const o of V.tents){LI2.push({d:o.x*VUX+o.y*VUY,x:o.x,y:o.y,z:o.z,h:1.2,f:()=>{
      if(o.kind==='kayak'){const hull=[[1.8,0],[1,.33],[-1,.33],[-1.8,0],[-1,-.33],[1,-.33]].map(([a,b])=>[o.x+o.fx*a-o.fy*b,o.y+o.fy*a+o.fx*b]);poly(hull,o.z+.05,mix(o.c,'#000',.25),ink);poly(hull,o.z+.25,o.c,ink);return}
      const r=o.r,base=[];for(let k=0;k<12;k++){const a=k/12*6.283;base.push([o.x+Math.cos(a)*r,o.y+Math.sin(a)*r*.8])}
      const [cx2,cy2]=P2(o.x,o.y,o.z),top=SY(o.x,o.y,o.z+r*1.05);ctx.fillStyle='rgba(60,30,20,.2)';ctx.beginPath();ctx.ellipse(cx2+r*CAM_K*.3,cy2+r*CAM_K*.1,r*CAM_K*1.2,r*CAM_K*.5,0,0,6.283);ctx.fill();
      const pts=base.map(q=>P2(q[0],q[1],o.z)),xs=pts.map(q=>q[0]),lft=Math.min(...xs),rgt=Math.max(...xs);
      ctx.beginPath();ctx.moveTo(lft,cy2);ctx.quadraticCurveTo(lft,top,cx2,top);ctx.quadraticCurveTo(rgt,top,rgt,cy2);ctx.closePath();ctx.fillStyle=o.c;ctx.fill();ctx.strokeStyle=ink;ctx.lineWidth=lw;ctx.stroke();
      ctx.beginPath();ctx.moveTo(cx2,top);ctx.quadraticCurveTo(rgt,top,rgt,cy2);ctx.lineTo(cx2,cy2);ctx.closePath();ctx.fillStyle=mix(o.c,'#3a2440',.3);ctx.fill();
      ctx.beginPath();ctx.moveTo(cx2-(rgt-lft)*.12,cy2);ctx.lineTo(cx2,cy2-(cy2-top)*.55);ctx.lineTo(cx2+(rgt-lft)*.12,cy2);ctx.closePath();ctx.fillStyle='#2b2420';ctx.fill()}})}
    for(const it of LI2)LAND.push(it);   // drawn far to near with the plants below: a nearer tree hides a person, a nearer person a tree
    flushLand=()=>{if(DOTS.size){for(const [c,p] of DOTS){ctx.fillStyle=c;ctx.fill(p)}DOTS.clear()}};
    ctx.lineCap='round'}
  // spray at the foot of a falls: soft white puffs that rise, swell and fade, drawn like the clouds (a pale body and a few
  // fine horizontal hatch lines, heavier low down); fewer and smaller when the river runs low (a season's flow)
  if(NG&&NG.mist&&NG.mist.length){const fl=SEASON.flow??1,body=mix(PALN.foam||'#e2f3ea','#ffffff',.5),hat=mix(PALN.foam||'#e2f3ea','#6f8794',.6),wd=(CITY.mist||{}).drift||[.6,.4];
    ctx.lineCap='round';
    for(const [mx,my,mz,i] of NG.mist){if(rnd(i*2.7+.3)>.3+.7*fl)continue;
      // Droplets rise on short arcs at the collision, then fall back to the pool.
      if(CAM_K>1.4*UPX&&hidden(mx,my,mz+1)<1.6){
        ctx.fillStyle=SCENE.spillways&&SEASON.cool?'#c1dbe4':'#f5fffa';ctx.beginPath();
        for(let a=0;a<(PHONE?6:18);a++){
          const seed=i*73+a*3.91,ph=(NOW*(.65+.38*rnd(seed))+rnd(seed+.31))%1;
          const angle=rnd(seed+.61)*6.283,reach=(.4+2.5*rnd(seed+.91))*ph;
          const x=mx+Math.cos(angle)*reach,y=my+Math.sin(angle)*reach;
          const z=mz+.12+4*ph*(1-ph)*(.35+1.5*rnd(seed+.44))*fl;
          const u=SX(x,y),v=SY(x,y,z),r=Math.max(.32*UPX,CAM_K*(SCENE.spillways?.035+.075*rnd(seed+.28):.056)*(1-ph*.48));
          ctx.moveTo(u+r,v);ctx.ellipse(u,v,r,r*(1.12+.74*Math.abs(1-2*ph)),0,0,6.283);
        }
        ctx.globalAlpha=.67*fl;ctx.fill();ctx.globalAlpha=1;
      }
      if(SCENE.spillways&&i%5)continue;
      for(let k=0;k<2;k++){const ph=(NOW*.1*(.8+.4*rnd(i+k*.7))+k/2+rnd(i*1.3+k))%1,r=(2+5*ph)*(.65+.35*fl),z=mz+.8+ph*12*fl,x=mx+wd[0]*ph*7,y=my+wd[1]*ph*7;
        const cx=SX(x,y),cy=SY(x,y,z),R=r*CAM_K;if(cx<-R||cy<-R||cx>W+R||cy>H+R||hidden(x,y,z)>r)continue;
        const a=Math.sin(ph*Math.PI)*(.3+.2*fl)*(CITY.life==='furong'?.29:1);ctx.globalAlpha=a;ctx.save();ctx.translate(cx,cy);ctx.scale(1,.6);        // soft-edged: a white middle fading out
        const gr=ctx.createRadialGradient(0,0,0,0,0,R);gr.addColorStop(0,body);gr.addColorStop(.55,body+'8c');gr.addColorStop(1,body+'00');
        ctx.fillStyle=gr;ctx.beginPath();ctx.arc(0,0,R,0,6.283);ctx.fill();ctx.restore()}}
    ctx.globalAlpha=1}
  // plants and buildings, far to near; each loses the part a nearer rise hides
  const fog=CITY.life==='yulong'&&S.wx==='mist'?yulongMistItems(NOW):[];
  const litter=SCENE.railway?railLitter(NOW,S,SX,SY,W,H):[];
  const items=TREES.concat(litter,SCENE.architecture?.length||surveyFaces.length?surveyFaces:BUILDINGS,SCENE.railway&&!NG?railFallback(NOW):[],fog,LAND).sort((p,q)=>(p.x*VUX+p.y*VUY)-(q.x*VUX+q.y*VUY));
  const cosP=Math.abs(kz)/CAM_K*CAM_K,dots=[new Path2D(),new Path2D(),new Path2D()],dotCol=[];
  const roofProfiles=[];
  if(buildingOcclusion)for(const [roof,...v] of SCENE.facades?.roofs||roofSurfaces){
    if(!roof)continue;
    const points=[];
    for(let i=0;i<9;i+=3){
      const x=v[i],y=v[i+1],z=v[i+2];
      points.push([x*R[0]+y*R[1],x*VUX+y*VUY,z]);
    }
    const xs=points.map(p=>p[0]),ds=points.map(p=>p[1]);
    // Project each roof onto the screen's vertical axis in world metres.
    const crest=Math.max(...points.map(([right,depth,z])=>z-depth*VTAN));
    roofProfiles.push({min:Math.min(...xs),max:Math.max(...xs),front:Math.max(...ds),crest,points});
  }
  function crownMask(tree,radius,hd){
    const right=tree.x*R[0]+tree.y*R[1],depth=tree.x*VUX+tree.y*VUY;
    // Roofs below the mask's lowest sampled horizon cannot clip this tree.
    const foot=tree.z-1-depth*VTAN;
    const near=roofProfiles.filter(t=>t.crest>foot&&t.max>right-radius&&t.min<right+radius&&t.front>depth);
    if(!near.length&&hd<.02)return null;
    const segments=[];
    for(const t of near){
      const clipped=[];
      for(let i=0;i<3;i++){
        const a=t.points[i],b=t.points[(i+1)%3];
        if(a[1]>=depth)clipped.push(a);
        if((a[1]>depth)!==(b[1]>depth)){
          const u=(depth-a[1])/(b[1]-a[1]);clipped.push(a.map((n,j)=>n+u*(b[j]-n)));
        }
      }
      for(let i=0;i<clipped.length;i++){
        const a=clipped[i],b=clipped[(i+1)%clipped.length];
        if(Math.abs(a[0]-b[0])>.0001)segments.push([a[0],a[2]-(a[1]-depth)*VTAN,b[0],b[2]-(b[1]-depth)*VTAN]);
      }
    }
    // Bound work by the visible width of the crown. Project each eave into
    // the columns it spans once, instead of testing every roof against the
    // endpoints of every other one. Sub-pixel roofs still get one sample.
    const width=radius*2;
    const columns=Math.max(6,Math.min(160,Math.ceil(width*CAM_K/UPX*(segments.length?1.35:.5))));
    const step=width/columns,base=right-radius,profile=new Float32Array(columns+1);
    profile.fill(tree.z-1);
    for(const [a,za,b,zb] of segments){
      const left=Math.min(a,b),rightEdge=Math.max(a,b);
      if(left>base+width||rightEdge<base)continue;
      const i0=Math.max(0,Math.round((left-base)/step));
      const i1=Math.min(columns,Math.round((rightEdge-base)/step));
      const slope=(zb-za)/(b-a);
      for(let i=i0;i<=i1;i++){
        const q=Math.max(left,Math.min(rightEdge,base+i*step));
        profile[i]=Math.max(profile[i],za+slope*(q-a));
      }
    }
    const mask=new Path2D(),top=tree.z+tree.h*1.9;
    const leftX=tree.x-R[0]*radius,leftY=tree.y-R[1]*radius;
    const start=SX(leftX,leftY);
    mask.moveTo(start,SY(leftX,leftY,top));
    let previous;
    for(let i=0;i<=columns;i++){
      const x=leftX+R[0]*step*i,y=leftY+R[1]*step*i;
      let horizon=profile[i];
      for(let d=GD;d<(ZMAX-horizon)/VTAN;d+=GD){
        const xx=x+VUX*d,yy=y+VUY*d;if(Math.max(Math.abs(xx),Math.abs(yy))>HALF)break;
        horizon=Math.max(horizon,heightAt(xx,yy)-d*VTAN);
      }
      const sx=start+step*CAM_K*i,sy=SY(x,y,Math.min(top,horizon));
      if(i&&Math.abs(sy-previous)>2.5*UPX){
        mask.lineTo(sx-step*CAM_K*.5,previous);
        mask.lineTo(sx-step*CAM_K*.5,sy);
      }
      mask.lineTo(sx,sy);
      previous=sy;
      if(i===columns)mask.lineTo(sx,SY(x,y,top));
    }
    mask.closePath();return mask;
  }
  // a person drawn on its own and cut where a nearer hand-built face (a table top, a wall, a roof) or bush stands in front
  // of it. A seated figure is drawn in two layers, legs then the rest, each cut by the faces in front of that part.
  function drawWho(it){
    const h=(it.h||1.7)*(it.seated?.8:1),hh=h*1.3,z=it.zz??it.z,big=CAM_K>2.5*UPX;
    const u=SX(it.x,it.y),top=SY(it.x,it.y,z+h*1.3),bot=SY(it.x,it.y,z),pad=CAM_K*1.2,depth=it.x*VUX+it.y*VUY;
    // faces in front whose outline reaches the person on screen
    const body=big?bodyPoints(it.x,it.y,z,it.h||1.7,it.face,it.seated):null;
    const occ=(big?occluders(it.x,it.y,z,hh,body.spine,body.legs)||[]:[]).filter(o=>{let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9;
      for(const q of o.f.p){const a=SX(q[0],q[1]),b=SY(q[0],q[1],q[2]);a0=Math.min(a0,a);a1=Math.max(a1,a);b0=Math.min(b0,b);b1=Math.max(b1,b)}
      return a1>u-pad&&a0<u+pad&&b1>top-pad*.4&&b0<bot+pad*.6});
    // bushes nearer than the person whose outline overlaps it on screen
    const bushes=big&&bushOutline?bushCut.filter(b=>b.bx*VUX+b.by*VUY>depth+.2&&Math.abs(b.x-u)<b.rs*1.6+pad&&b.y>top&&b.y-b.rs*2.2<bot):[];
    if(!occ.length&&!bushes.length){ctx.save();it.f();ctx.restore();return}
    const T=ctx.getTransform();
    const x0=Math.floor((u-pad)*T.a+T.e),x1=Math.ceil((u+pad)*T.a+T.e),y0=Math.floor((top-pad*.4)*T.d+T.f),y1=Math.ceil((bot+pad*.6)*T.d+T.f);
    if(x1-x0<2||y1-y0<2||x1-x0>3000||y1-y0>3000){ctx.save();it.f();ctx.restore();return}
    if(!OFF_PERSON)OFF_PERSON=new OffscreenCanvas(1,1);
    const layer=(part,cuts)=>{OFF_PERSON.width=x1-x0;OFF_PERSON.height=y1-y0;
      const oc=OFF_PERSON.getContext('2d');oc.setTransform(T.a,T.b,T.c,T.d,T.e-x0,T.f-y0);
      const main=ctx;ctx=oc;PERSON_PART=part;try{it.f()}finally{ctx=main;PERSON_PART=0}
      oc.globalCompositeOperation='destination-out';oc.fillStyle=oc.strokeStyle='#000';oc.lineWidth=1/Math.hypot(T.a,T.b);oc.lineJoin='round';   // the stroke closes the seam between neighbouring faces
      for(const o of cuts){oc.save();
        if(part!==1&&!o.full){const ya=o.s1>=hh?top-pad:SY(it.x,it.y,z+o.s1),yb=o.s0<=0?bot+pad:SY(it.x,it.y,z+o.s0);oc.beginPath();oc.rect(u-pad*2,ya,pad*4,yb-ya);oc.clip()}
        oc.beginPath();o.f.p.forEach((q,i)=>{const a=SX(q[0],q[1]),b=SY(q[0],q[1],q[2]);i?oc.lineTo(a,b):oc.moveTo(a,b)});oc.closePath();oc.fill();oc.stroke();oc.restore()}
      for(const b of bushes){const path=new Path2D();bushOutline(b,path);oc.fill(path)}
      oc.globalCompositeOperation='source-over';
      ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(OFF_PERSON,x0,y0);ctx.restore()};
    if(it.seated){layer(1,occ.filter(o=>o.lower));layer(2,occ.filter(o=>o.upper))}else layer(0,occ);
  }
  for(const it of items){
    if(it.f){const a=SX(it.x,it.y),b=SY(it.x,it.y,it.z);if(a<-20||b<-20||a>W+20||b>H+30)continue;if(hidden(it.x,it.y,it.z)>it.h*.8)continue;
      if(it.who)drawWho(it);else{ctx.save();it.f();ctx.restore()}continue}
    if(flushLand)flushLand();
    if(it.flutter!==undefined){
      const px=SX(it.x,it.y),py=SY(it.x,it.y,it.z);
      if(px>=0&&px<W&&py>=0&&py<H&&hidden(it.x,it.y,it.z)<.12)drawRailLitter(ctx,it,px,py);
      continue;
    }
    if(it.mist){drawYulongMist(ctx,it,SX,SY,NOW);continue}
    if(it.pts){
      if(hidden(it.x,it.y,it.z)>.8)continue;
      ctx.beginPath();it.pts.forEach(([x,y,z],i)=>{const u=SX(x,y),v=SY(x,y,z);i?ctx.lineTo(u,v):ctx.moveTo(u,v)});
      ctx.closePath();ctx.fillStyle=it.tea&&S.id==='winter'?mix(it.c,'#eef5e9',.74):it.c;ctx.fill();continue;
    }
    const x=SX(it.x,it.y),y=SY(it.x,it.y,it.z);
    if(it.K?.form==='round'){
      // The crown has a finite diameter in scene metres. A fixed margin of
      // dozens of metres wastes more work than a close shot actually shows.
      const width=it.h*(TREE_FORM[it.style]?.w||.4);
      const reach=width*CAM_K*1.85+2*UPX;
      if(x< -reach||x>W+reach||y< -reach||y>H+it.h*cosP*1.35+reach)continue;
    }else if(x<-30||y<-30||x>W+30||y>H+80)continue;
    if((!it.ring||buildingOcclusion)&&roofsAtGround[vAt(it.x,it.y)]>it.z+1)continue;
    const hd=hidden(it.x,it.y,it.z),HT=it.h;if(hd>=HT*.85&&(!buildingOcclusion||it.K?.form!=='round'))continue;
    if(it.ring){const r=it.ring,n=r.length,cols=[mix(CITY.buildingColour||'#e9dcc4','#705f81',.3),CITY.buildingColour||'#e9dcc4'];   // a small building: walls toward the viewer, then the roof
      for(let i=0;i<n;i++){const p=r[i],q=r[(i+1)%n],ex=q[0]-p[0],ey=q[1]-p[1];if((ey*VUX-ex*VUY)*Math.sign(ringArea(r))<=0)continue;
        ctx.fillStyle=cols[(ey*SUN[0]-ex*SUN[1])*Math.sign(ringArea(r))>0?1:0];ctx.beginPath();ctx.moveTo(SX(p[0],p[1]),SY(p[0],p[1],it.z));ctx.lineTo(SX(q[0],q[1]),SY(q[0],q[1],it.z));
        ctx.lineTo(SX(q[0],q[1]),SY(q[0],q[1],it.z+HT));ctx.lineTo(SX(p[0],p[1]),SY(p[0],p[1],it.z+HT));ctx.closePath();ctx.fill()}
      ctx.fillStyle=CITY.roofColour||'#b8aea2';ctx.beginPath();r.forEach((p,i)=>i?ctx.lineTo(SX(p[0],p[1]),SY(p[0],p[1],it.z+HT)):ctx.moveTo(SX(p[0],p[1]),SY(p[0],p[1],it.z+HT)));ctx.closePath();ctx.fill();continue}
    const hs=HT*cosP,rs=Math.max(it.r*CAM_K,.9*UPX),cut=hd/HT;                // screen height and half-width; cut = the share hidden from the foot up
    if(TR.karst&&rs/UPX<2.2){
      if(cut>.55)continue;
      ctx.beginPath();ctx.ellipse(x,y-hs*.65,rs*1.25,Math.max(.5*UPX,hs*.32),0,0,Math.PI*2);
      ctx.fillStyle=it.c;ctx.fill();continue;
    }
    if(it.K.form==='dot'){if(NG)continue;const b=it.i%3;dotCol[b]=it.c;dots[b].moveTo(x+rs,y-hs*.5);dots[b].ellipse(x,y-Math.max(hs*.5,.6*UPX),rs,Math.max(hs*.55,.8*UPX),0,0,6.283);continue}
    if(it.K.form==='cone'){const w=rs*(1-cut),yt=y-hs,yb=Math.min(y-hs*cut,y-hs*.12);
      if(cut<.12){ctx.strokeStyle='#7a5a44';ctx.lineWidth=Math.max(.8*UPX,rs*.22);ctx.beginPath();ctx.moveTo(x,y-hs*cut);ctx.lineTo(x,y-hs*.2);ctx.stroke()}
      ctx.fillStyle=it.c;ctx.beginPath();ctx.moveTo(x-w,yb);ctx.lineTo(x,yt);ctx.lineTo(x+w*.1,yb);ctx.closePath();ctx.fill();
      ctx.fillStyle=mix(it.c,'#2f3f4a',.3);ctx.beginPath();ctx.moveTo(x+w*.1,yb);ctx.lineTo(x,yt);ctx.lineTo(x+w,yb);ctx.closePath();ctx.fill();continue}
    {const bare=S.leaves==='bare',hx6=c=>'#'+pack(lit(hx(c),1,S)).toString(16).padStart(6,'0');
      const maskTree=(buildingOcclusion||cut>.02)&&crownMask(it,it.h*(TREE_FORM[it.style]?.w||.4)*1.65,hd);
      if(maskTree){ctx.save();ctx.clip(maskTree)}

      // Below about 50 pixels, group subpixel sprays into three lobes lit
      // from the same world direction. Use the species height for a stable
      // level of detail across a forest. Always keep the measured occlusion.
      const distant=filmFrame&&!bare&&!S.blossoms&&TREES.length>150&&it.K.h*CAM_K/UPX<52;
      if(distant){
        if(it.far?.season!==S){
          const leaves=S.leafColours&&(S.leafColours[it.K.name]||S.leafColours['*']);
          const leaf=hx6(leaves?leaves[it.i%leaves.length]:it.m.l);
          const light=mix(leaf,S.night?'#fcb758':'#fff6ce',S.night?.32:.19);
          const dark=mix(leaf,S.night?'#222946':'#44485a',S.night?.66:.37);
          const exposure=.39+.61*rnd(it.i*5.7+4),offset=rnd(it.i*11.41)-.5;
          it.far={season:S,dark,mid:mix(dark,light,.54*exposure),
            light:mix(dark,light,exposure),offset};
        }
        const w=it.h*CAM_K*(TREE_FORM[it.style]?.w||.38)*1.16;
        const h=Math.hypot(.36*hs,w*CAM_V[2]);
        const daylightX=dot3(SUN,R),daylightY=dot3(SUN,D);
        ctx.save();
        ctx.lineWidth=.85*UPX;ctx.strokeStyle=it.K.bark||'#916d54';
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,y-.52*hs);ctx.stroke();
        ctx.translate(x,y-.67*hs);ctx.scale(w,h);
        ctx.fillStyle=it.far.dark;ctx.fill(BUSH_SHAPES[it.i%8]);
        ctx.translate(.25*daylightX+.19*it.far.offset,.25*daylightY);ctx.scale(.88,.85);
        ctx.fillStyle=it.far.mid;ctx.fill(BUSH_SHAPES[(it.i+3)%8]);
        ctx.translate(.43*daylightX,.43*daylightY-.34*it.far.offset);
        ctx.scale(.67+.18*it.far.offset,.66-.16*it.far.offset);
        ctx.fillStyle=it.far.light;ctx.fill(BUSH_SHAPES[(it.i+5)%8]);
        ctx.restore();
        if(maskTree)ctx.restore();
        continue;
      }
      // Draw detailed branches for close views and trees without leaves.
      if(!it.geo){
        const {segs,twigs}=makeTree(it.style,{x:it.x,y:it.y,z0:it.z,H:it.h,seed:it.i+1,m:it.m,lod:.2});
        it.geo={segs,twigs}; // Leaves are provided by natSprays.
      }
      const geo=it.geo,segs=bare?geo.segs.concat(geo.twigs):geo.segs,rMax=Math.max(...segs.map(q=>q[2])),G=[new Path2D(),new Path2D(),new Path2D()],GR=[0,0,0],GC=[0,0,0];
      for(const [a,b,r] of segs){const k=r>=rMax*.99?0:r>rMax*.3?1:2;G[k].moveTo(SX(a[0],a[1]),SY(a[0],a[1],a[2]));G[k].lineTo(SX(b[0],b[1]),SY(b[0],b[1],b[2]));GR[k]+=r;GC[k]++}
      const bark=it.K.bark||'#9b795d',edge=mix(bark,'#24182a',.45);ctx.lineCap='round';
      for(let k=0;k<3;k++){if(!GC[k])continue;const wd=Math.max(.45*UPX,2*GR[k]/GC[k]*CAM_K);ctx.strokeStyle=edge;ctx.lineWidth=wd+.5*UPX;ctx.stroke(G[k]);ctx.strokeStyle=bark;ctx.lineWidth=wd;ctx.stroke(G[k])}
      // the crown (kit foliage.js paintCrown)
      if(!bare){const sprays=it.sprays||(it.sprays=natSprays(it)),order=sprays.slice().sort((a,b)=>dot3(a.c,CAM_V)-dot3(b.c,CAM_V));
        for(const q of order){
          if(q.season!==S){
            const SL=S.leafColours&&(S.leafColours[it.K.name]||S.leafColours['*']);
            const pal=SL?softC(SL[(q.j<.22?it.i*7+3:it.i)%SL.length]):q.j<.22?it.m2:it.m,light=dot3(q.n,SUN)+.19*(q.j-.5);
            q.fill=hx6(light>.4?mix(pal.l,'#fff1c4',.15):light>-.05?pal.l:light>-.43?mix(pal.m,'#766a82',.18):mix(pal.d,'#5f5d72',.25));
            if(S.blossoms && it.K.springLeaf){
              const tones=it.K.springLeaf,base=tones[it.i%tones.length];
              q.fill=mix(base,light>.16?'#fff4e7':'#544457',light>.16?.12+.16*q.j:.12+.24*(-light));
              q.flowers=it.K.flowering?railBloomSpray(base,light>.24?0:light>-.19?1:2,Math.floor(q.k*5)):null;
            }else q.flowers=false;
            if(SCENE.tea&&it.K===KIND.margin){
              if(S.id==='autumn')q.fill=mix(q.fill,it.i%3?'#d88c32':'#b9553f',.63+.18*q.j);
              if(S.id==='winter')q.fill=mix(q.fill,'#d7e6da',light>.1?.67:.18);
            }
            if(CITY.life==='furong'&&S.cool)q.fill=mix(q.fill,'#233d53',S.cool*.64);
            if(S.night){
              const warm=Math.max(0,Math.min(1,light*1.55+.1));
              q.fill=mix(mix(q.fill,'#24274a',.66),mix(q.fill,'#ffae54',.29),.75*warm);
            }
            q.edge=mix(q.fill,'#51504f',.27);
            q.flick=mix(q.fill,light<0?'#756c68':'#fff4c7',.23);
            q.season=S;
          }
          const rx=q.r*CAM_K,ry=q.ry*CAM_K;
          const px=SX(q.c[0],q.c[1]),py=SY(q.c[0],q.c[1],q.c[2]),reach=Math.max(rx,ry)*1.6;
          if(px< -reach||py< -reach||px>W+reach||py>H+reach)continue;
          ctx.save();ctx.translate(px,py);ctx.rotate(q.tilt);ctx.scale(rx,ry);
          if(q.flowers){
            ctx.drawImage(q.flowers,-1.28,-1.25,2.56,2.5);
            ctx.restore();continue;
          }
          ctx.fillStyle=q.fill;ctx.fill(q.outline);
          if(rx/UPX>4.5){ctx.strokeStyle=q.edge;ctx.lineWidth=.46*UPX/Math.max(rx,ry);ctx.stroke(q.outline)}
          if(rx/UPX>5){ctx.fillStyle=q.flick;ctx.fill(q.accent)}
          ctx.restore()}}
      if(maskTree)ctx.restore()}
  }
  if(flushLand)flushLand();
  for(let b=0;b<3;b++)if(dotCol[b]){ctx.fillStyle=css(pack(lit(hx(dotCol[b]),1,S)));ctx.fill(dots[b])}   // small plants take the season's light too
  const wx=S.wx||(S.wet?'rain':S.snow===true?'snow':null);
  {const C=SEASON.clouds??CITY.clouds,CL=C?cloudsAt(NOW).filter(c=>c.a>.01).sort((p,q)=>(p.x*VUX+p.y*VUY)-(q.x*VUX+q.y*VUY)):[];
    const base=C&&(C.colour||'#fffdf8'),hat=C&&(C.shade||'#b8b0c8');
    if(wx==='rain'&&CL.length){const p=new Path2D(),t=NOW,rl=Math.hypot(CAM_R[0],CAM_R[1])||1,rx=CAM_R[0]/rl,ry=CAM_R[1]/rl,wd=C.wind||[1,.4],wl=Math.hypot(wd[0],wd[1])||1;
      for(const c of CL){const n=Math.round(c.r*(PHONE?.55:1.1)*c.a);
        for(let k=0;k<n;k++){const q=c.i*131+k*1.618,u=(rnd(q)*2-1)*c.r*.8*Math.sqrt(1-Math.pow(rnd(q+.3)*.7,2)),d=(rnd(q+.6)-.5)*c.r*.3;
          let x=c.x+rx*u+VUX*d,y=c.y+ry*u+VUY*d;const g=heightAt(Math.max(-HALF,Math.min(HALF,x)),Math.max(-HALF,Math.min(HALF,y))),top=c.z-c.r*.05,span=top-g;if(span<=4)continue;
          const f=((t*HALF*.5*(.8+rnd(q+.9)*.4)+rnd(q+1.2)*span)%span),z=top-f;x+=wd[0]/wl*f*.12;y+=wd[1]/wl*f*.12;
          if(Math.abs(x)>HALF||Math.abs(y)>HALF)continue;const sx=SX(x,y),sy=SY(x,y,z);if(sx<-6||sy<-6||sx>W+6||sy>H+6)continue;
          p.moveTo(sx,sy);p.lineTo(sx+3*UPX,sy+13*UPX)}}
      ctx.strokeStyle='#5f7bb0';ctx.globalAlpha=.5;ctx.lineWidth=.9*UPX;ctx.stroke(p);ctx.globalAlpha=1}
    for(const c of CL){
      const cx=SX(c.x,c.y),cy=SY(c.x,c.y,c.z),w=c.r*CAM_K*2.55,h=w*(.28+.19*rnd(c.i*3.1+1));
      if(cx+w*.5<0||cx-w*.5>W||cy+h*.24<0||cy-h*.76>H)continue;
      // A cloud crossing a close view can cover the entire subject. Keep
      // its moving ground shadow, and thin the cloud by projected footprint.
      const coverage=Math.min(1,w/W)*Math.min(1,h/H);
      const cover=typeof C==='number'?Math.min(1,Math.max(0,C)):1;
      ctx.globalAlpha=c.a*(C.alpha??1)*(filmFrame?cover/(1+coverage*16):1);
      ctx.drawImage(cloudPainting(c.i,base,hat),cx-w*.5,cy-h*.76,w,h);
    }
    ctx.globalAlpha=1;
  }
  // rain or snow over the whole block, sized for kilometres (rain only when there are no clouds to fall from)
  if((wx==='rain'&&!((SEASON.clouds??CITY.clouds)&&cloudsAt(NOW).some(c=>c.a>.01)))||wx==='snow'){const n=PHONE?260:(wx==='rain'?620:520),span=HALF*.55,p=new Path2D(),t=NOW,rain=wx==='rain';
    for(let i=0;i<n;i++){const x=(rnd(i*1.31+.7)-.5)*2*HALF,y=(rnd(i*2.77+3.1)-.5)*2*HALF,g=heightAt(x,y);
      const z=g+span-((t*(rain?HALF*.9:HALF*.07)*(.8+rnd(i*5.3)*.4)+rnd(i*9.1)*span)%span),sx=SX(x,y)+(rain?0:Math.sin(t*.7+i)*HALF*.004*CAM_K),sy=SY(x,y,z);
      if(sx<-6||sy<-6||sx>W+6||sy>H+6)continue;
      if(rain){p.moveTo(sx,sy);p.lineTo(sx+3*UPX,sy+13*UPX)}else{p.moveTo(sx+1.5*UPX,sy);p.arc(sx,sy,1.5*UPX,0,6.283)}}
    if(rain){ctx.strokeStyle='#5f7bb0';ctx.globalAlpha=.55;ctx.lineWidth=.9*UPX;ctx.stroke(p)}else{ctx.fillStyle='#ffffff';ctx.globalAlpha=.95;ctx.fill(p);ctx.strokeStyle='#9aa7c4';ctx.lineWidth=.4*UPX;ctx.globalAlpha=.6;ctx.stroke(p)}
    ctx.globalAlpha=1}
  // named points: a small mark and a hand-lettered name, unless a nearer rise hides the spot
  const px=UPX,fs=Math.max(9,Math.min(16,(LABELS.size||12.5)))*px;
  ctx.font='italic '+fs+'px "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif';ctx.textBaseline='middle';
  if(!filmFrame)for(const p of POINTS){if(hidden(p.x,p.y,p.z)>3)continue;const x=SX(p.x,p.y),y=SY(p.x,p.y,p.z);
    ctx.fillStyle=PALN.label;ctx.strokeStyle=PALN.paper;ctx.lineWidth=2.6*px;
    if(p.kind==='peak'){ctx.beginPath();ctx.moveTo(x-4*px,y+1*px);ctx.lineTo(x,y-6*px);ctx.lineTo(x+4*px,y+1*px);ctx.closePath();ctx.stroke();ctx.fill()}
    else{ctx.beginPath();ctx.arc(x,y-2*px,2.6*px,0,6.283);ctx.stroke();ctx.fill();ctx.fillStyle=PALN.paper;ctx.beginPath();ctx.arc(x,y-2*px,1*px,0,6.283);ctx.fill();ctx.fillStyle=PALN.label}
    const label=[p.text,p.ele?Math.round(+p.ele).toLocaleString('en')+' m':''].filter(Boolean).join('  ');if(!label)continue;
    ctx.lineWidth=3*px;ctx.lineJoin='round';ctx.strokeText(label,x+7*px,y-3*px);ctx.fillText(label,x+7*px,y-3*px)}
  ctx.restore();
}
function ringArea(r){let a=0;for(let i=0;i<r.length;i++){const p=r[i],q=r[(i+1)%r.length];a+=p[0]*q[1]-q[0]*p[1]}return a}

/* ---------- the frame ---------- */
function scene(t){NOW=t;return '<pavementink/>'}
setSeason(SEASON_Q||SEASONS[0].id);
