// A viewport-sized damped height field. Its slopes drive both the background
// reflections and the thin, transparent highlights above opaque photos.
const LiquidArt={
 template:`<canvas ref="water" class="water" aria-hidden="true"></canvas>
 <canvas ref="glints" class="glints" aria-hidden="true"></canvas>
 <button type="button" class="motion" @click="toggle" :aria-label="paused?'播放动画':'暂停动画'" :title="paused?'播放动画':'暂停动画'">{{paused?'▶':'Ⅱ'}}</button>`,
 setup(){
  const water=Vue.ref(),glints=Vue.ref(),paused=Vue.ref(matchMedia('(prefers-reduced-motion: reduce)').matches)
  let dispose=()=>{},wake=()=>{}
  Vue.onMounted(()=>{
   const surface=water.value,overlay=glints.value,ctx=overlay.getContext('2d')
   const gl=surface.getContext('webgl',{alpha:false,antialias:false})
   let render
   try{if(gl)render=reflections(gl)}catch(e){console.warn(e)}
   if(!render)surface.classList.add('software')
   let w,h,z,prev,next,pixels,slopes,step,frame=0,last=0,time=0,point,energy=0
   function resize(){
    const width=surface.clientWidth||innerWidth||1,height=surface.clientHeight||innerHeight||1
    step=Math.max(4,Math.max(width,height)/360)
    w=overlay.width=Math.ceil(width/step);h=overlay.height=Math.ceil(height/step)
    const density=Math.min(devicePixelRatio,1.25,1350/Math.max(width,height))
    surface.width=Math.round(width*density);surface.height=Math.round(height*density)
    z=new Float32Array(w*h);prev=z.slice();next=z.slice()
    pixels=ctx.createImageData(w,h);slopes=new Uint8Array(w*h*2).fill(128)
    point=null;energy=0
    render?.(w,h,slopes,time)
    wake()
   }
   function impulse(x,y,r,strength){
    const radius=Math.ceil(r*2)
    for(let j=Math.max(1,Math.floor(y)-radius);j<=Math.min(h-2,y+radius);j++)
     for(let i=Math.max(1,Math.floor(x)-radius);i<=Math.min(w-2,x+radius);i++){
      const d=((i-x)**2+(j-y)**2)/(r*r)
      const amount=strength*(1-d)*Math.exp(-d)
      z[j*w+i]+=amount
     }
    energy=135
   }
   function move(e){
    if(paused.value||!surface.clientWidth||!surface.clientHeight)return
    const x=e.clientX*w/surface.clientWidth,y=e.clientY*h/surface.clientHeight
    const d=point?Math.hypot(x-point.x,y-point.y):0
    if(e.type==='pointerdown')impulse(x,y,32/step,4.3)
    else if(!point||d>65)impulse(x,y,23/step,1.1)
    else{
     const count=Math.max(1,Math.ceil(d/3))
     for(let n=1;n<=count;n++)impulse(point.x+(x-point.x)*n/count,point.y+(y-point.y)*n/count,21/step,Math.min(1.25,d*.35/count))
    }
    point={x,y}
   }
   function leave(){point=null}
   function solve(){
    for(let j=1;j<h-1;j++)for(let k=j*w+1;k<(j+1)*w-1;k++){
     const lap=z[k-1]+z[k+1]+z[k-w]+z[k+w]-4*z[k]
     next[k]=.998*z[k]+.957*(z[k]-prev[k])+.41*lap
    }
    const tmp=prev;prev=z;z=next;next=tmp
   }
   function ripple(){
    solve();solve()
    const rgba=pixels.data
    for(let j=1;j<h-1;j++)for(let k=j*w+1;k<(j+1)*w-1;k++){
     const dx=z[k+1]-z[k-1],dy=z[k+w]-z[k-w]
     slopes[k*2]=128+Math.max(-127,Math.min(127,dx*126))
     slopes[k*2+1]=128+Math.max(-127,Math.min(127,dy*126))
     const light=dx+.65*dy
     rgba[4*k]=light>0?255:31;rgba[4*k+1]=light>0?253:89;rgba[4*k+2]=light>0?233:78
     rgba[4*k+3]=Math.min(66,Math.abs(light)*100)
    }
    if(!--energy){z.fill(0);prev.fill(0);slopes.fill(128);rgba.fill(0)}
    ctx.putImageData(pixels,0,0)
   }
   function tick(now){
    frame=0
    if(document.hidden||paused.value)return
    if(now-last>=1000/55){
     time+=Math.min(.06,(now-last)*.001);last=now
     if(energy)ripple()
     render?.(w,h,slopes,time)
    }
    wake()
   }
   wake=()=>{if(!frame&&!paused.value)frame=requestAnimationFrame(tick)}
   const events=[[window,'resize',resize],[window,'pointermove',move],[window,'pointerdown',move],[document,'pointerleave',leave],[document,'visibilitychange',wake]]
   events.forEach(([target,name,fn])=>target.addEventListener(name,fn,{passive:true,capture:true}))
   resize()
   dispose=()=>{cancelAnimationFrame(frame);events.forEach(([target,name,fn])=>target.removeEventListener(name,fn,true));gl?.getExtension('WEBGL_lose_context')?.loseContext()}
  })
  Vue.onBeforeUnmount(()=>dispose())
  return {water,glints,paused,toggle(){paused.value=!paused.value;wake()}}
 }
}
function reflections(gl){
 const program=gl.createProgram()
 function compile(kind,src){
  const sh=gl.createShader(kind);gl.shaderSource(sh,src);gl.compileShader(sh)
  if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh))
  gl.attachShader(program,sh);gl.deleteShader(sh)
 }
 compile(gl.VERTEX_SHADER,`attribute vec2 p;varying vec2 uv;
 void main(){uv=vec2(.5+.5*p.x,.5-.5*p.y);gl_Position=vec4(p,0.,1.);}`)
 compile(gl.FRAGMENT_SHADER,`
 precision highp float;
 varying vec2 uv;
 uniform float aspect,t;
 uniform sampler2D field;
 float silk(vec2 p){
   float a=sin(2.6*p.x+1.5*p.y+t);
   float b=sin(3.2*p.y-1.8*p.x+.85*a-t*.68);
   float c=sin(3.6*p.x+3.5*p.y+1.4*b+t*.52);
   return .57*a+.48*b+.28*c+.095*sin(6.*p.y+2.6*c-1.2*a-t);
 }
 void main(){
   vec2 slope=texture2D(field,uv).ra-vec2(128./255.);
   vec2 p=(uv-.5)*vec2(aspect,1.)*1.55+vec2(.36,-.2)+slope*.36;
   float v=silk(p);
   vec2 grad=vec2(silk(p+vec2(.004,0.)),silk(p+vec2(0.,.004)))-v;
   vec3 n=normalize(vec3(grad*38.+slope*3.,1.));
   vec3 r=reflect(vec3(0.,0.,-1.),n);
   float h=r.y+.38*r.x+.29*sin(v*3.+t);
   vec3 linen=vec3(.968,.959,.919);
   vec3 sage=vec3(.726,.806,.754);
   vec3 color=mix(linen,sage,smoothstep(-1.,1.,v*.76+.46*r.x));
   color=mix(color,vec3(.47,.64,.59),.38*smoothstep(.22,1.1,h));
   color+=vec3(.105,.099,.083)*exp(-6.*abs(h-.76));
   color+=vec3(.085,.081,.078)*exp(-12.*abs(h+.58));
   color+=vec3(.132,.104,.078)*pow(1.-n.z,2.);
   color=mix(color,linen,.32*(1.-smoothstep(.06,.65,uv.x)));
   color-=vec3(.17,.11,.10)*min(1.,length(slope)*2.);
   gl_FragColor=vec4(color,1.);
 }`)
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program)
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
 const a=gl.getAttribLocation(program,'p')
 gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0)
 const aspect=gl.getUniformLocation(program,'aspect'),clock=gl.getUniformLocation(program,'t')
 gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
 for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE)
 gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
 return (w,h,data,t)=>{
  gl.viewport(0,0,gl.canvas.width,gl.canvas.height)
  gl.uniform1f(aspect,gl.canvas.width/gl.canvas.height);gl.uniform1f(clock,t*.24)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE_ALPHA,w,h,0,gl.LUMINANCE_ALPHA,gl.UNSIGNED_BYTE,data)
  gl.drawArrays(gl.TRIANGLES,0,3)
 }
}

