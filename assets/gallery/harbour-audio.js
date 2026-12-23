// All sources are generated locally. Only a user gesture creates the audio graph.
function harbourAudio() {
  let ctx, output, rain, water, drops, room, buffer, enabled = false;
  let lastEnvironment = '', lastStep = 0, nextDrop = 0;
  function filtered(type, hz, q) {
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    return filter;
  }
  function gain(parent) {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(parent);
    return g;
  }
  function noise(hz, type) {
    const source = ctx.createBufferSource(), level = gain(room);
    source.buffer = buffer;
    source.loop = true;
    source.connect(filtered(type,hz,.57)).connect(level);
    source.start(0,Math.random()*4);
    return level;
  }
  function setup() {
    ctx = new AudioContext();
    output = gain(ctx.destination);
    room = filtered('lowpass',13000,.7);
    room.connect(output);
    buffer = ctx.createBuffer(2,ctx.sampleRate*6,ctx.sampleRate);
    for (let i=0;i<2;i++) {
      const data = buffer.getChannelData(i);
      for (let j=0;j<data.length;j++) data[j]=Math.random()*2-1;
    }
    rain = noise(2400,'bandpass');
    drops = noise(6700,'highpass');
    water = noise(360,'lowpass');
    const swell=ctx.createOscillator(), depth=gain(water.gain);
    swell.frequency.value=.18;
    depth.gain.value=.045;
    swell.connect(depth);
    swell.start();
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) ctx.suspend();
      else if (enabled) ctx.resume();
    });
  }
  function tap(foot, indoors) {
    const t=ctx.currentTime, level=gain(foot ? output : room);
    const source=ctx.createBufferSource();
    source.buffer=buffer;
    const hz=foot ? (indoors ? 290 : 185) : 920+Math.random()*1800;
    source.connect(filtered('bandpass',hz,foot?1.2:8)).connect(level);
    level.gain.setValueAtTime(.0001,t);
    level.gain.exponentialRampToValueAtTime(foot?.48:.071,t+.008);
    level.gain.exponentialRampToValueAtTime(.0001,t+(foot?.19:.087));
    source.start(t,Math.random()*5);
    source.stop(t+.24);
  }
  return {
    get enabled(){return enabled;},
    async toggle() {
      if (!ctx) setup();
      if (enabled) {
        enabled=false;
        output.gain.setTargetAtTime(0,ctx.currentTime,.025);
        setTimeout(()=>{ if (!enabled) ctx.suspend(); },180);
      } else {
        await ctx.resume();
        enabled=true;
        output.gain.setTargetAtTime(.72,ctx.currentTime,.13);
      }
    },
    update(state, player, indoors, active) {
      if (!enabled) return;
      const t=ctx.currentTime, key=[state.id,state.wx,indoors].join('/');
      if (lastEnvironment!==key) {
        lastEnvironment=key;
        const wet=state.wet ? (state.wx==='drizzle'?.62:1) : 0;
        rain.gain.setTargetAtTime(wet*.106,t,.35);
        drops.gain.setTargetAtTime(wet*.018,t,.28);
        water.gain.setTargetAtTime(indoors?.064:.22,t,.4);
        room.frequency.setTargetAtTime(indoors?520:13000,t,.14);
      }
      if (state.wet && active && t>nextDrop) {
        tap(false,indoors);
        nextDrop=t+.13+Math.random()*.6;
      }
      const distance=player?.walked || 0;
      if (distance<lastStep) lastStep=distance;
      if (distance-lastStep>.74) {
        tap(true,indoors);
        lastStep=distance;
      }
    }
  };
}
