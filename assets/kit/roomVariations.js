// All dimensions in plan are fractions of the source footprint. Heights
// stay in metres. Both illustration and first-person passes build this mesh.
function roomVariation(tag, tools) {
  const {variant, p, rect, box, mat, pottery, leaves, stack, tea, colour, smallLamp,
    wood, trim, brass, paper, ink, accent, detail, glaze, fabric, floor, height,
    kit, print, registerLamp, table, seat} = tools;
  const {face, at, emitters, vessel} = kit;
  const light=mix(paper,wood,.27);
  const surface=(x,y,a,b,h,c)=>face(at(rect(x,y,a,b),floor+h),c);
  const plate=(x,y,z,r,c)=>vessel(p(x,y),floor+z,floor+z+.023,r*.89,r,c);
  const mural=(x,a,y,v,lo,hi,n)=>{
    print([[...p(x,y),floor+lo],[...p(a,y),floor+lo],
           [...p(a,v),floor+hi],[...p(x,v),floor+hi]],n);
  };
  const picture=[0,1,2,3,6,7][variant%6];
  const stand=(h,body=wood)=>{
    box(.051,.094,.949,.906,0,.084,ink);
    box(.027,.056,.973,.944,.084,h-.036,body,true);
    box(.009,.023,.991,.977,h-.036,h,trim,true);
    for(const y of [.046,.934])for(let i=0;i<3;i++){
      const x=.048+i*.303;
      box(x,y,x+.291,y+.021,.123,h-.052,mix(body,paper,.11),true);
      box(x+.116,y-.009,x+.19,y+.031,h-.14,h-.112,brass);
    }
  };
  switch(tag){
    case 'recordPlayer': {
      // Low open rack, record spines, speakers, platter and a brass tone arm.
      for(const x of [.06,.891])box(x,.111,x+.049,.889,0,.712,trim,true);
      for(const h of [.154,.69])box(.019,.042,.981,.958,h,h+.046,wood,true);
      for(let i=0;i<13;i++){
        const x=.132+i*.034;
        box(x,.124,x+.03,.876,.204,.534+.022*(i%3),colour(i));
      }
      for(const x of [.055,.727]){
        box(x,.107,x+.218,.893,.736,1.118,trim,true);
        for(const y of [.093,.894]){
          box(x+.013,y,x+.205,y+.016,.751,1.101,ink);
          for(const [r,z] of [[.077,.857],[.038,1.024]]){
            const disk=(radius,depth)=>Array.from({length:14},(_,j)=>{
              const a=Math.PI*j/7;
              return [...p(x+.109+radius*Math.cos(a)/1.38,y+(y>.5?1:-1)*depth),floor+z+radius*Math.sin(a)];
            });
            face(disk(r,y>.5?.02:.005),wood);
            face(disk(r*.8,y>.5?.026:.011),ink);
            face(disk(r*.29,y>.5?.033:.018),brass);
          }
        }
      }
      box(.302,.062,.698,.938,.736,.816,wood,true);
      vessel(p(.469,.5),floor+.816,floor+.832,.161,.161,ink);
      vessel(p(.469,.5),floor+.833,floor+.838,.045,.045,detail);
      box(.627,.136,.658,.247,.816,.862,trim);
      box(.573,.193,.648,.231,.864,.881,brass);
      box(.561,.194,.579,.618,.858,.875,brass);
      return true;
    }
    case 'bookConsole':case 'linenChest': {
      const books=tag==='bookConsole', h=books?.854:.734;
      for(const x of [.035,.925])box(x,.047,x+.04,.953,0,h,trim,true);
      for(const z of [.092,h*.53,h])box(.018,.019,.982,.981,z,z+.036,wood,true);
      for(let j=0;j<2;j++){
        const z=(j?h*.53:.092)+.036;
        if(books){
          for(let i=0;i<10;i++){
            const x=.093+i*.054,high=z+.207+((variant+i+j)%5)*.018;
            box(x,.108,x+.047,.892,z,high,colour(i+j));
            box(x,.099,x+.047,.901,high-.068,high-.05,paper);
          }
          box(.657,.092,.902,.908,z,z+.244,glaze,true);
          box(.735,.082,.824,.918,z+.147,z+.185,trim);
        }else for(let i=0;i<3;i++)for(let k=0;k<3-(i%2);k++){
          const x=.104+i*.269,lo=z+.067*k;
          box(x,.126,x+.241,.874,lo,lo+.062,colour(k%2?i+1:i),'cloth');
          box(x+.047,.116,x+.072,.884,lo+.003,lo+.06,paper,'cloth');
        }
      }
      if(books){
        smallLamp(p(.173,.5),h+.036); stack(.438,.323,h+.036,3);
        pottery(.821,.5,h+.036,.231,glaze);
      }else{
        for(let j=0;j<3;j++)box(.073,.097,.553,.903,h+.036+j*.072,h+.104+j*.072,j===1?glaze:paper,'cloth');
        leaves(.792,.5,h+.036,.223);
      }
      return true;
    }
    case 'printChest':case 'mailSlots': {
      const mail=tag==='mailSlots';
      stand(.677);
      if(mail){
        for(let j=0;j<3;j++)box(.042,.146,.768,.854,.688+j*.226,.714+j*.226,wood,true);
        for(let i=0;i<5;i++){
          const x=.05+i*.172;
          box(x,.156,x+.021,.844,.686,1.161,trim,true);
          if(i<4)for(let j=0;j<2;j++)if((i+j+variant)%3){
            box(x+.028,.12,x+.165,.88,.714+j*.226,.821+j*.226,colour(i+j));
            box(x+.068,.11,x+.127,.89,.745+j*.226,.772+j*.226,paper);
          }
        }
        pottery(.869,.496,.677,.197,accent);
      }else{
        for(const [x,w,z,k] of [[.08,.303,1.059,picture],[.404,.264,1.226,3]]){
          box(x,.323,x+w,.677,.677,z,trim,true);
          for(const y of [.315,.685])mural(x+.021,x+w-.021,y,y,.723,z-.03,k);
        }
        smallLamp(p(.844,.5),.677);
      }
      return true;
    }
    case 'teaService':case 'coffeeTray':case 'flowerTable': {
      const flower=tag==='flowerTable';
      if(flower){
        for(const x of [.073,.889])box(x,.107,x+.038,.893,0,.752,wood,true);
        box(.054,.116,.946,.884,.209,.26,trim,true);
        box(.021,.017,.979,.983,.741,.798,wood,true);
        pottery(.175,.51,.799,.265,detail);leaves(.492,.508,.799,.225);
        pottery(.796,.5,.799,.329,glaze);
      }else{
        stand(.806);
        box(.075,.046,.66,.954,.807,.843,trim,true);
        tea(.182,.5,.843,.065);tea(.541,.51,.843,.067);
        if(tag==='coffeeTray'){
          box(.712,.098,.95,.902,.806,1.152,accent,true);
          box(.689,.077,.976,.923,1.132,1.186,ink);
          for(let i=0;i<3;i++)box(.754+i*.058,.085,.78+i*.058,.915,1.042,1.086,brass);
          vessel(p(.362,.511),floor+.844,floor+.987,.084,.073,trim);
        }else{
          pottery(.366,.5,.843,.231,glaze);
          smallLamp(p(.823,.5),.806);
        }
      }
      return true;
    }
    case 'slattedSeat':case 'cushionSeat': {
      for(const x of [.071,.868])box(x,.07,x+.061,.93,0,.389,trim,true);
      box(.012,.033,.988,.967,.37,.423,wood,true);
      if(tag==='slattedSeat'){
        for(let i=0;i<5;i++)box(.016,.042+i*.186,.984,.196+i*.186,.421,.451,i%2?wood:trim,true);
        for(const x of [.037,.931])box(x,.063,x+.032,.937,.447,.599,trim,true);
      }else{
        for(const x of [.02,.507])box(x,.053,x+.474,.947,.42,.52,glaze,'cloth');
        box(.032,.04,.968,.18,.50,.817,fabric,'cloth');
      }
      return true;
    }
    case 'artStand': {
      stand(.493);
      box(.141,.379,.859,.621,.491,height,wood,true);
      for(const y of [.357,.642]){
        mural(.18,.82,y,y,.542,height-.053,picture);
        box(.084,y-.061,.916,y+.061,.496,.567,trim,true);
      }
      box(.133,.21,.867,.79,height-.034,height,brass);
      emitters.face(at(rect(.177,.216,.823,.777),floor+height-.036),'#ffe6ac');
      registerLamp([...p(.5,.63),floor+height-.058],true,.47);
      return true;
    }
    case 'loom': {
      stand(.344);
      for(const x of [.042,.925])box(x,.318,x+.033,.682,.344,height,trim,true);
      box(.031,.431,.969,.569,height-.107,height-.054,brass);
      for(let i=0;i<4;i++){
        const x=.101+i*.203,low=.392+.082*((variant+i)%3);
        const c=colour(i+1);
        box(x,.357,x+.185,.643,low,height-.039,c,'cloth');
        for(const y of [.342,.648]){
          if((i+variant)%2)mural(x+.004,x+.181,y,y,low+.06,height-.095,4+i%2);
          else for(let k=0;k<3;k++)
            box(x,y-.01,x+.185,y+.019,low+.041+k*.06,low+.065+k*.06,paper);
        }
      }
      return true;
    }
    case 'rolls': {
      stand(.558,trim);
      for(let i=0;i<7;i++){
        const x=.093+.135*i,z=floor+.558,h=.51+((i+variant)%4)*.152;
        vessel(p(x,.5),z,z+h,.087,.087,colour(i));
        vessel(p(x,.5),z+.152,z+.222,.089,.089,paper);
        vessel(p(x,.5),z+h,z+h+.012,.043,.043,ink);
      }
      for(const y of [.183,.789])box(.047,y,.953,y+.028,.628,.671,brass);
      return true;
    }
    case 'ceramics':case 'potting': {
      const plants=tag==='potting';
      stand(.483,plants?wood:light);
      for(let i=0;i<4;i++){
        const x=.042+i*.232,h=.6+.133*((i+variant)%4);
        box(x,.097,x+.212,.903,.483,h,i%2?wood:trim,true);
        if(plants)leaves(x+.106,.5,h,.202);
        else pottery(x+.106,.5,h,.244+.046*((variant+i)%3),colour(i));
      }
      return true;
    }
    case 'periodicals': {
      stand(.299);
      for(let i=0;i<3;i++){
        const h=.301+i*.396;
        box(.038,.448,.962,.552,h,h+.399,wood,true);
        for(const side of [-1,1]){
          const y=.5+side*.36;
          box(.017,Math.min(y,.5),.983,Math.max(y,.5),h,h+.042,trim,true);
          for(let j=0;j<4;j++){
            const x=.063+j*.224;
            mural(x,x+.196,y-side*.045,.5+side*.059,h+.044,h+.356,[0,1,2,3,6,7][(j+i+variant)%6]);
          }
        }
      }
      return true;
    }
    case 'provisions':case 'bottles': {
      const jars=tag==='provisions';
      stand(.442);
      for(const x of [.011,.959])box(x,.102,x+.03,.898,.442,height,wood,true);
      for(let j=0;j<3;j++){
        const z=.446+j*.367;
        box(.008,.035,.992,.965,z,z+.035,wood,true);
        for(let k=0;k<6;k++){
          const pos=p(.127+.149*k,.5),b=floor+z+.035;
          const c=jars?['#d09245','#a4523b','#82965c'][(j+k+variant)%3]:k%2?'#344c46':'#764831';
          vessel(pos,b,b+.172,.075,.078,c);
          vessel(pos,b+.172,b+.205,.078,jars?.073:.031,c);
          vessel(pos,b+.205,b+(jars?.237:.294),jars?.076:.029,jars?.076:.029,jars?brass:trim);
          vessel(pos,b+.045,b+.12,.079,.08,paper);
        }
      }
      return true;
    }
    case 'booth': {
      // Two padded banquettes form a booth around a stone top.
      for(const y of [.038,.716]){
        box(.073,y,.927,y+.249,0,.357,wood,true);
        box(.067,y,.933,y+.235,.351,.46,glaze,'cloth');
        const back=y>.5?.914:.032;
        for(let i=0;i<4;i++){
          const x=.067+i*.218;
          box(x,back,x+.21,back+.056,.422,.946,fabric,'cloth');
        }
        box(.059,back,.941,back+.056,.947,.976,trim,true);
      }
      for(const x of [.264,.702])box(x,.371,x+.04,.629,.01,.718,trim,true);
      box(.125,.294,.875,.706,.704,.76,light,true);
      for(const x of [.276,.722]){
        surface(x-.092,.332,x+.092,.668,.763,accent);
        plate(x,.5,.764,.122,paper);
      }
      leaves(.5,.49,.764,.205);
      return true;
    }
    case 'teaRound': {
      const centre=p(.5,.5);
      vessel(centre,floor,floor+.081,.25,.195,trim);
      vessel(centre,floor+.081,floor+.632,.097,.154,wood);
      vessel(centre,floor+.632,floor+.696,.431,.44,wood);
      for(const x of [.114,.886]){
        vessel(p(x,.5),floor,floor+.386,.16,.176,trim);
        vessel(p(x,.5),floor+.382,floor+.46,.183,.179,fabric);
        vessel(p(x,.5),floor+.225,floor+.253,.176,.176,brass);
      }
      box(.341,.392,.659,.608,.696,.72,ink,true);
      pottery(.5,.486,.723,.242,detail);
      tea(.397,.52,.721);tea(.597,.502,.721);
      return true;
    }
    case 'pastryTable': {
      table(.116,.266,.884,.734,.754,light);
      for(const y of [.032,.761])seat(.326,y,.674,y+.207,y>.5);
      surface(.395,.274,.605,.726,.757,fabric);
      for(const [i,r] of [.195,.14].entries()){
        const z=.777+.134*i;
        plate(.5,.5,z,r,paper);
        for(let j=0;j<5;j++){
          const a=j*1.2566,pos=p(.5+r*.37*Math.cos(a),.5+r*.39*Math.sin(a));
          vessel(pos,floor+z+.023,floor+z+.082,.051,.037,i?detail:'#c37339');
        }
      }
      vessel(p(.5,.5),floor+.754,floor+1.035,.013,.013,brass);
      tea(.246,.47,.755);tea(.747,.598,.755);
      return true;
    }
    case 'alcove': {
      mat(.039,.038,.959,.958);
      // A low bookcase doubles as the back of an asymmetrical chaise.
      box(.034,.044,.966,.216,0,.223,trim,true);
      for(const x of [.044,.348,.648,.925])box(x,.059,x+.027,.202,.215,.85,wood,true);
      for(const h of [.49,.832])box(.032,.046,.968,.217,h,h+.026,wood,true);
      for(const x of [.086,.389,.72])stack(x,.062,.518,2+variant%3);
      smallLamp(p(.861,.134),.859);
      pottery(.136,.133,.859,.279,accent);
      box(.064,.218,.636,.619,.05,.268,wood,true);
      box(.046,.21,.644,.63,.266,.437,fabric,'cloth');
      box(.042,.193,.14,.635,.38,.695,glaze,'cloth');
      box(.137,.273,.247,.561,.431,.584,paper,'cloth');
      box(.46,.209,.565,.64,.43,.457,detail,'cloth');
      table(.675,.494,.925,.838,.474);
      tea(.802,.652,.474);leaves(.762,.759,.474,.161);
      return true;
    }
    case 'floorSalon': {
      mat(.019,.025,.981,.972);
      for(const x of [.092,.722])for(const y of [.175,.566]){
        box(x,y,x+.181,y+.249,.012,.126,glaze,'cloth');
        box(x+.029,y+.03,x+.152,y+.219,.125,.136,fabric,'cloth');
      }
      table(.304,.125,.697,.875,.347,trim);
      surface(.34,.29,.658,.711,.351,light);
      for(const [x,y] of [[.381,.377],[.62,.595],[.407,.679]])tea(x,y,.353);
      pottery(.51,.49,.353,.235,detail);
      smallLamp(p(.811,.855),.022);
      return true;
    }
    case 'writingDesk':case 'drawingDesk':case 'draftRoom': {
      const group=tag==='draftRoom',drawing=tag!=='writingDesk';
      if(group)mat(.023,.038,.977,.958);
      const left=group?.07:.032,right=group?.93:.968;
      table(left,group?.219:.035,right,.635,.755,light);
      if(group){
        for(const x of [.19,.61])seat(x,.676,x+.19,.891,true,false);
        for(const x of [.089,.278,.586,.825])box(x,.102,x+.062,.172,0,.617,wood,true);
        box(.082,.076,.918,.199,.607,.672,trim,true);
        for(const x of [.133,.372,.632])stack(x,.084,.672,3);
      }else seat(.308,.66,.691,.968,true);
      if(drawing){
        const base=group?.292:.095,top=group?1.368:1.223;
        for(const x of [.163,.521])box(x,base,x+.028,base+.049,.755,top-.019,trim,true);
        const panel=(a,b,y,v,h,t,c)=>face([[...p(a,y),floor+h],[...p(b,y),floor+h],
          [...p(b,v),floor+t],[...p(a,v),floor+t]],c);
        panel(.103,.582,.565,base,.774,top,wood);
        mural(.131,.554,.557,base+.023,.803,top-.034,picture);
        box(.098,.553,.584,.596,.755,.804,trim,true);
        surface(.64,base+.017,.829,.564,.758,paper);
        for(let i=0;i<4;i++){
          const x=.67+i*.032;
          box(x,.369,x+.014,.547,.76,.778,colour(i));
        }
        if(group)smallLamp(p(.865,.345),.757);
      }else{
        surface(.243,.181,.737,.527,.76,ink);
        surface(.349,.202,.667,.512,.764,paper);
        for(let i=0;i<5;i++){
          const y=.243+i*.044;
          surface(.374,y,.613,y+.009,.765,trim);
        }
        smallLamp(p(.153,.201),.756);stack(.777,.151,.756,3);
      }
      return true;
    }
    case 'roundMeeting': {
      mat(.1,.01,.9,.99);
      vessel(p(.5,.5),floor,floor+.064,.465,.424,trim);
      vessel(p(.5,.5),floor+.064,floor+.713,.216,.184,wood);
      vessel(p(.5,.5),floor+.711,floor+.771,.752,.762,wood);
      for(let i=0;i<6;i++){
        const t=i*Math.PI/3,x=.5+.316*Math.cos(t),y=.5+.404*Math.sin(t);
        vessel(p(x,y),floor,floor+.39,.166,.144,trim);
        vessel(p(x,y),floor+.391,floor+.475,.192,.191,glaze);
        const a=.5+.16*Math.cos(t),b=.5+.22*Math.sin(t);
        if(i%2)tea(a,b,.772);
        else surface(a-.045,b-.061,a+.045,b+.061,.774,paper);
      }
      leaves(.5,.5,.771,.245);
      return true;
    }
    case 'projectTable': {
      mat(.031,.065,.959,.921);
      table(.065,.251,.935,.749,.781,light);
      for(const x of [.12,.406,.69]){
        seat(x,.058,x+.183,.234,false);
        seat(x,.764,x+.183,.941,true);
      }
      // A shared scale model, tracing paper and samples.
      box(.238,.312,.667,.699,.781,.813,trim,true);
      surface(.248,.326,.657,.685,.814,glaze);
      for(let j=0;j<3;j++)for(let i=0;i<4;i++){
        const a=.261+i*.096,b=.351+j*.11,h=.864+((i*2+j+variant)%5)*.052;
        box(a,b,a+.077,b+.075,.815,h,j===1?detail:paper);
      }
      stack(.736,.318,.782,3);
      for(let j=0;j<3;j++)surface(.714+j*.051,.519,.758+j*.051,.66,.786,colour(j));
      tea(.144,.529,.782);tea(.824,.469,.782);
      return true;
    }
    case 'partners': {
      mat(.027,.036,.966,.967);
      table(.064,.25,.936,.75,.769,light);
      for(const [j,x] of [.209,.603].entries()){
        const far=j===1;
        seat(x,far?.042:.752,x+.19,far?.234:.954,!far);
        const y=far?.492:.508;
        box(x-.024,y-.031,x+.221,y+.031,.769,.797,ink);
        box(x+.083,y-.017,x+.111,y+.017,.785,.957,brass);
        box(x-.038,y-.013,x+.228,y+.013,.926,1.341,ink);
        const z=y+(far?-.016:.016);
        box(x-.031,z-.002,x+.221,z+.002,.947,1.315,glaze);
        const a=far?.369:.608;
        box(x,a-.025,x+.198,a+.025,.769,.792,trim);
      }
      leaves(.109,.356,.77,.219);leaves(.872,.65,.77,.221);
      stack(.432,.417,.77,3);
      return true;
    }
  }
  return false;
}
