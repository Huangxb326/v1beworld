// Paint a clump once, at botanical scale. Face it in two intersecting world
// planes per planting point, so a turn of the camera reveals a different side.
function makeRiceStand(gl,program,vao){
  const positions=[],uv=[],indices=[];
  for(let plane=0;plane<2;plane++){
    const first=positions.length/3;
    for(const [side,up] of [[-1,0],[1,0],[1,1],[-1,1]]){
      positions.push(plane?0:side,plane?side:0,up);
      uv.push((side+1)*.5,1-up,0,0);
    }
    indices.push(first,first+1,first+2,first,first+2,first+3);
  }
  const mesh=vao(Float32Array.from(positions),new Float32Array(16),Float32Array.from(uv),null,Uint16Array.from(indices));
  const roots=[];
  const spacing=.68;
  for(let j=0;j*spacing<2*HALF;j++)for(let i=0;i*spacing<2*HALF;i++){
    const seed=j*331+i+7, x=-HALF+(i+.50+.29*Math.sin(j*.22+i*.11)+.30*(rnd(seed)-.5))*spacing;
    const y=-HALF+(j+.5+.32*Math.sin(i*.145+j*.21)+.30*(rnd(seed+.31)-.5))*spacing;
    if(Math.max(Math.abs(x),Math.abs(y))>=HALF-.58)continue;
    const coverage=bil(RICE_CROP,(x+HALF)/GD,(y+HALF)/GD)/255;
    if(coverage<.59+.22*rnd(seed+22.4))continue;
    roots.push(x,y,heightAt(x,y)-.025,rnd(seed+4.6));
  }
  gl.bindVertexArray(mesh.a);
  const loc=gl.getAttribLocation(program,'aRiceRoot');
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,Float32Array.from(roots),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,4,gl.FLOAT,false,0,0);gl.vertexAttribDivisor(loc,1);
  gl.bindVertexArray(null);
  const atlas=new OffscreenCanvas(512,256),g=atlas.getContext('2d');
  for(let stage=0;stage<2;stage++)for(let variant=0;variant<4;variant++){
    g.save();g.translate((variant%2+stage*2)*128,Math.floor(variant/2)*128);
    g.beginPath();g.rect(0,0,128,128);g.clip();
    for(let k=0;k<28;k++){
      const seed=variant*207+k*7.1;
      const x=36+56*rnd(seed+.2),y=126-11*rnd(seed+2.3);
      const dx=(rnd(seed+.4)-.47)*66, top=19+43*rnd(seed+2.7);
      const side=k%2?1:-1, tip=x+dx+.18*side*(100-top);
      g.fillStyle=(stage?['#ab963a','#c5a23c','#e1b947','#e2c452','#c2b147']:['#3c782e','#438930','#649b34','#78a747','#508c30'])[k%5];
      g.beginPath();g.moveTo(x-2,y);g.quadraticCurveTo(x+dx*.4,top+4,tip,top+9);
      g.quadraticCurveTo(x+dx*.39,top+18,x+2,y);g.fill();
      if(k%2===0){
        const endX=x+dx+9,endY=top-3, bendX=x+dx*.67,bendY=top-22;
        g.strokeStyle=stage?'#b59e3c':'#87ae49';g.lineWidth=1.5;
        g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+dx*.21,top+8,bendX,bendY);
        g.quadraticCurveTo(bendX+8,bendY-4,endX,endY);g.stroke();
        g.fillStyle=(stage?['#f7d25d','#e5b33f','#ffdf79']:['#9abf59','#b6cb67','#88b34e'])[k%3];
        for(let h=0;h<6;h++){
          const t=(h+.4)/6,px=bendX+(endX-bendX)*t,py=bendY+(endY-bendY)*t*t;
          g.beginPath();g.ellipse(px+(h%2?1.4:-1.4),py+1.3,1.5,3.1,h%2?-.45:.43,0,Math.PI*2);g.fill();
        }
      }
    }
    g.restore();
  }
  const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,atlas);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  return {mesh,texture,count:roots.length/4};
}
