// Freestanding groups are usable from either side. The footprint includes
// seats and solid joinery. Only a flat weave extends into the clear aisle.
function roomIsland(tag, tools) {
  const {variant, p, rect, box, mat, pottery, leaves, stack, tea, colour, smallLamp,
    wood, trim, brass, paper, ink, accent, detail, glaze, fabric, floor,
    kit, print, registerLamp} = tools;
  const {face, circle, at, emitters, vessel} = kit;
  const top=(x,y,a,b,h,c)=>face(at(rect(x,y,a,b),floor+h),c);
  const disk=(x,y,r,h,c)=>face(at(circle(p(x,y),r),floor+h),c);
  const finish=mix(paper,wood,.22);
  // Compact groups have their own seats, displays and lights. Fit them to
  // the actual smaller envelope instead of shrinking the full-size islands.
  if(tag==='leafSeat'){
    mat(-.07,-.11,1.07,1.11);
    box(.043,.07,.957,.94,.018,.348,wood,true);
    box(.028,.038,.972,.954,.322,.382,trim,true);
    for(const x of [.041,.506]){
      box(x,.427,x+.452,.946,.383,.468,fabric,'cloth');
      box(x,.36,x+.452,.445,.455,.721,glaze,'cloth');
    }
    box(.03,.033,.97,.37,.374,.545,wood,true);
    top(.055,.054,.945,.346,.547,ink);
    for(const x of [.17,.5,.829]){
      const h=x===.5?.435:.326;
      leaves(x,.21,.483,h);
    }
    return;
  }
  if(tag==='folioStand'){
    for(const x of [.06,.876])box(x,.126,x+.064,.874,0,.844,trim,true);
    for(const z of [.122,.476,.829])box(.024,.065,.976,.935,z,z+.042,wood,true);
    for(let j=0;j<2;j++){
      const z=.164+j*.354;
      for(let i=0;i<7;i++){
        const x=.157+i*.064, hi=z+.206+.021*((variant+i+j)%5);
        box(x,.165,x+.057,.835,z,hi,colour(i+j));
        box(x,.153,x+.057,.846,hi-.07,hi-.046,paper);
      }
      stack(.662,.29,z,5);stack(.673,.54,z,4);
    }
    smallLamp(p(.19,.48),.871);
    for(let i=0;i<2;i++){
      const x=.374+i*.254,hi=1.219-i*.072;
      box(x,.38,x+.224,.62,.871,hi,trim,true);
      for(const y of [.374,.626])print([[...p(x+.011,y),floor+.892],[...p(x+.213,y),floor+.892],
        [...p(x+.213,y),floor+hi-.012],[...p(x+.011,y),floor+hi-.012]],[0,1,2,3,6,7][(variant+i)%6]);
    }
    return;
  }
  if(tag==='teaBooth'){
    mat(-.051,-.07,1.051,1.07);
    for(const x of [.014,.737]){
      box(x,.12,x+.249,.88,0,.36,wood,true);
      box(x,.106,x+.249,.894,.36,.458,glaze,'cloth');
      const back=x<.5?x:x+.187;
      box(back,.1,back+.062,.9,.45,.872,fabric,'cloth');
      for(const y of [.13,.842])box(x,y,x+.246,y+.038,.458,.586,wood,true);
    }
    vessel(p(.5,.5),floor,floor+.065,.234,.178,ink);
    vessel(p(.5,.5),floor+.064,floor+.741,.048,.041,brass);
    vessel(p(.5,.5),floor+.706,floor+.773,.399,.401,wood);
    disk(.5,.5,.348,.775,finish);
    tea(.403,.521,.778);tea(.597,.488,.778);
    pottery(.5,.348,.778,.247,glaze);
    return;
  }
  if(tag==='pinDesk'){
    for(const x of [.042,.9])box(x,.057,x+.058,.679,0,.772,trim,true);
    box(.019,.019,.981,.717,.736,.79,wood,true);
    box(.235,.081,.861,.14,.79,1.361,trim,true);
    for(const y of [.073,.15])for(let i=0;i<3;i++){
      const x=.26+i*.193,hi=1.314-(i+variant)%2*.071;
      const quad=(a,b,lo,h)=>[[...p(a,y),floor+lo],[...p(b,y),floor+lo],[...p(b,y),floor+h],[...p(a,y),floor+h]];
      print(quad(x,x+.17,.883,hi),[0,2,3,6][(variant+i)%4]);
    }
    top(.298,.274,.69,.644,.792,paper);
    for(let i=0;i<5;i++)top(.336,.3+i*.061,.544,.306+i*.061,.794,trim);
    smallLamp(p(.14,.37),.79);stack(.782,.443,.79,3);
    for(const x of [.31,.69]){
      vessel(p(x,.811),floor,floor+.404,.141,.09,trim);
      vessel(p(x,.811),floor+.4,floor+.477,.212,.209,fabric);
    }
    return;
  }
  if(tag==='clothRail'){
    box(.044,.103,.956,.897,0,.146,wood,true);
    for(const x of [.081,.89])box(x,.439,x+.029,.562,.146,1.555,trim,true);
    box(.058,.432,.943,.568,1.489,1.55,brass);
    for(let i=0;i<3;i++){
      const x=.148+i*.239,z=.362+(i%2)*.163;
      box(x,.437,x+.215,.563,z,1.555,colour(i),'cloth');
      for(const y of [.433,.567]){
        print([[...p(x,y),floor+z+.038],[...p(x+.215,y),floor+z+.038],
               [...p(x+.215,y),floor+1.469],[...p(x,y),floor+1.469]],4+(i+variant)%2);
      }
    }
    return;
  }
  if(tag==='artPier'||tag==='potteryBar'){
    const tall=tag==='artPier';
    box(.039,.133,.961,.867,0,.061,ink);
    box(.021,.095,.979,.905,.061,.487,wood,true);
    box(.011,.067,.989,.933,.487,.536,finish);
    for(const [i,x] of [.194,.5,.806].entries()){
      const h=tall&&i===1?.988:.68+.089*((variant+i)%3);
      box(x-.131,.236,x+.131,.764,.536,h,i===1?trim:paper);
      if(i===1&&tall){
        // An open arch silhouetted against the wall, on a low stone podium.
        const arc=(j,r,y)=>[...p(.5+r*Math.cos(j*Math.PI/12),y),
                          floor+h+.306+r*1.56*Math.sin(j*Math.PI/12)];
        for(const sign of [-1,1]){
          const a=.5+sign*.124;
          box(a-.033,.379,a+.033,.621,h,h+.307,accent);
        }
        for(let j=0;j<12;j++){
          for(const y of [.379,.621])face([arc(j,.091,y),arc(j,.157,y),arc(j+1,.157,y),arc(j+1,.091,y)],accent);
          for(const r of [.091,.157])face([arc(j,r,.379),arc(j,r,.621),arc(j+1,r,.621),arc(j+1,r,.379)],brass);
        }
      }else pottery(x,.5,h,i===1?.398:.28,i===1?glaze:colour(i+2));
    }
    return;
  }
  function bench(y,far) {
    for(const x of [.115,.826])box(x,y+.02,x+.059,y+.18,0,.385,trim,true);
    box(.055,y,.945,y+.2,.375,.426,wood,true);
    for(let i=0;i<4;i++){
      const x=.066+i*.218;
      box(x,y+.009,x+.213,y+.191,.425,.49,(i+variant)%3?fabric:glaze,'cloth');
    }
    if(!far)return;
    box(.085,y+.01,.915,y+.033,.46,.76,wood,true);
    box(.103,y+.033,.897,y+.054,.5,.742,fabric,'cloth');
  }
  if(tag==='longTable'||tag==='readingBench'){
    const reading=tag==='readingBench';
    mat(-.054,-.12,1.054,1.12);
    bench(.015,reading);bench(.785,false);
    for(const x of [.134,.809]){
      box(x,.29,x+.057,.71,0,.74,trim,true);
      box(x-.016,.277,x+.073,.723,.026,.097,wood,true);
    }
    box(.171,.463,.84,.537,.21,.28,wood,true);
    box(.018,.25,.982,.75,.738,.805,wood,true);
    top(.018,.436,.982,.564,.808,reading?trim:detail);
    if(reading){
      for(const x of [.21,.79])smallLamp(p(x,.5),.81);
      stack(.346,.417,.81,4);
      stack(.527,.45,.81,2);
      for(const [x,y] of [[.14,.607],[.53,.279],[.7,.602]]){
        top(x,y,x+.15,y+.12,.81,paper);
        top(x+.073,y,x+.077,y+.12,.812,wood);
        for(let j=0;j<4;j++)top(x+.01,y+.022+j*.02,x+.059,y+.026+j*.02,.813,trim);
      }
      tea(.365,.67,.81);
    }else{
      for(const y of [.345,.655])for(const x of [.194,.49,.801]){
        disk(x,y,.149,.811,paper);disk(x,y,.116,.813,glaze);disk(x,y,.104,.815,paper);
        top(x-.067,y-.045,x-.063,y+.045,.812,brass);
      }
      tea(.332,.43,.81);tea(.658,.62,.81);
      pottery(.566,.5,.81,.225,glaze);
      leaves(.419,.5,.81,.19);
    }
    return;
  }
  if(tag==='winterGarden'){
    // A planter is also the common back of two upholstered seats.
    box(.035,.27,.965,.73,0,.69,trim,true);
    for(const y of [.018,.741]){
      box(.035,y,.965,y+.241,0,.34,wood,true);
      for(let i=0;i<5;i++){
        const x=.04+i*.185;
        box(x,y,x+.179,y+.241,.34,.46,(variant+i)%4?fabric:detail,'cloth');
      }
      const back=y>.5?.69:.248;
      box(.041,back,.959,back+.062,.43,.76,glaze,'cloth');
    }
    box(.015,.272,.985,.728,.757,.828,wood,true);
    top(.04,.307,.96,.693,.831,ink);
    for(let i=0;i<5;i++)leaves(.12+.19*i,.45+(i%2)*.11,.808,.29+((variant+i)%3)*.086);
    return;
  }
  box(.043,.064,.957,.936,0,.127,ink);
  box(.026,.039,.974,.961,.127,.586,wood,true);
  for(const y of [.032,.961]){
    for(let i=0;i<6;i++){
      const x=.034+i*.156;
      box(x,y,x+.149,y+.007,.163,.543,i%2?wood:mix(trim,wood,.73),true);
      box(x+.065,y-.006,x+.085,y+.013,.455,.474,brass);
    }
  }
  box(.009,.009,.991,.991,.585,.642,finish,true);
  if(tag==='buffet'){
    // A food counter has stacked dishes, a lit serving rail and two tall urns.
    for(const x of [.089,.894])box(x,.451,x+.017,.549,.642,1.52,brass);
    box(.054,.353,.946,.647,1.475,1.539,wood,true);
    emitters.face(at(rect(.11,.406,.89,.594),floor+1.473),'#ffedba');
    registerLamp([...p(.5,.5),floor+1.47],true,.83);
    for(const x of [.164,.838]){
      vessel(p(x,.5),floor+.642,floor+.725,.14,.115,ink);
      vessel(p(x,.5),floor+.725,floor+1.131,.135,.168,accent);
      vessel(p(x,.5),floor+1.131,floor+1.18,.176,.071,brass);
      for(const y of [.18,.82])for(let k=0;k<4;k++){
        const z=floor+.642+.022*k;
        vessel(p(x,y),z,z+.023,.108,.123,paper);
      }
    }
    for(const y of [.069,.551]){
      box(.268,y,.733,y+.38,.642,.692,wood,true);
      top(.281,y+.027,.718,y+.353,.695,trim);
      for(let i=0;i<6;i++)for(let j=0;j<2;j++){
        const pos=p(.322+i*.071,y+.112+j*.157);
        const tint=y>.5?'#b3612c':'#d39041';
        vessel(pos,floor+.696,floor+.774,.086,.096,tint);
        vessel(pos,floor+.774,floor+.807,.096,.057,mix(tint,paper,.26));
        if(j===0)vessel(pos,floor+.807,floor+.823,.029,.018,'#9f4535');
      }
    }
    leaves(.056,.213,.643,.186);leaves(.946,.762,.643,.184);
    return;
  }
  if(tag==='market'){
    for(let j=0;j<3;j++){
      const y=.026+j*.309,z=j===1?.884:.665;
      box(.026,y,.974,y+.285,.642,z,trim,true);
      for(let i=0;i<5;i++){
        const x=.044+i*.184,h=.09+.043*((i+j+variant)%3);
        box(x,y+.016,x+.177,y+.27,z,z+h,colour(i+j),'cloth');
        box(x+.074,y+.011,x+.105,y+.277,z+.022,z+h+.005,paper);
      }
    }
    leaves(.109,.5,1.061,.188);leaves(.886,.5,1.061,.175);
    return;
  }
  if(tag==='bookBank'){
    box(.023,.456,.977,.544,.642,1.46,trim,true);
    for(const x of [.017,.49,.96])box(x,.099,x+.023,.901,.643,1.46,wood,true);
    for(const h of [.65,1.04]){
      box(.008,.073,.992,.927,h,h+.041,wood,true);
      for(const side of [.135,.564])for(let i=0;i<16;i++){
        const x=.062+i*.055+(i>7?.021:0),z=h+.285+.023*((variant+i)%4);
        box(x,side,x+.048,side+.298,h+.042,z,colour(i));
        box(x,side-.003,x+.048,side+.301,z-.093,z-.076,paper);
      }
    }
    box(.008,.078,.992,.922,1.45,1.51,wood,true);
    return;
  }
  if(tag==='boltStand'){
    for(const x of [.062,.917])box(x,.456,x+.021,.544,.642,1.842,trim,true);
    box(.041,.48,.959,.52,1.775,1.826,brass);
    for(let i=0;i<5;i++){
      const x=.103+i*.161,h=.779+.065*((i+variant)%3);
      box(x,.461,x+.15,.539,h,1.839,colour(i),'cloth');
      for(const y of [.458,.54]){
        print([[...p(x,y),floor+h],[...p(x+.15,y),floor+h],
               [...p(x+.15,y),floor+1.78],[...p(x,y),floor+1.78]],4+(i+variant)%2);
      }
      for(const y of [.217,.785])for(let k=0;k<=i%3;k++)
        box(x,y-.099,x+.15,y+.099,.642+k*.052,.694+k*.052,colour(i+k),'cloth');
    }
    return;
  }
  // Open-sided, internally lit display. Vary the plinth heights and the
  // object silhouettes. Keep clear sight through to the next bay.
  for(const x of [.061,.914])for(const y of [.125,.839])
    box(x,y,x+.025,y+.036,.642,1.703,brass);
  box(.039,.093,.961,.907,1.696,1.76,trim,true);
  emitters.face(at(rect(.13,.29,.87,.71),floor+1.694),'#ffedb9');
  registerLamp([...p(.5,.5),floor+1.69],true,.91);
  for(let i=0;i<3;i++){
    const x=.228+i*.272,h=.818+((variant+i)%3)*.106;
    box(x-.106,.211,x+.106,.789,.642,h,i===1?trim:paper);
    if(i===1&&variant%2){
      for(let k=0;k<4;k++)vessel(p(x,.5),floor+h+k*.128,floor+h+(k+1)*.128,
        k%2?.152:.056,k%2?.056:.152,k%2?brass:accent);
    }else pottery(x,.5,h,.37+(i%2)*.19,i===1?glaze:colour(i+1));
  }
}
