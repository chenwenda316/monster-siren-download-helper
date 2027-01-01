export function mountRide(document,window) {
  const $ = name => document.getElementById(name)
  const scene = $('coast')
  const ns = 'http://www.w3.org/2000/svg'
  function add(parent,type,attrs={}) {
    const item = document.createElementNS(ns,type)
    for (const [key,value] of Object.entries(attrs)) item.setAttribute(key,value)
    parent.appendChild(item)
    return item
  }
  const use = (parent,href,transform='') => add(parent,'use',{href:'#'+href,transform})
  const tr = (el,transform) => (typeof el === 'string' ? $(el) : el).setAttribute('transform',transform)
  const path = (el,d) => (typeof el === 'string' ? $(el) : el).setAttribute('d',d)
  const move = (x,y) => 'translate('+x+' '+y+')'
  const rot = (a,x=0,y=0) => ' rotate('+a+' '+x+' '+y+')'
  const scale = (x,y=x) => ' scale('+x+' '+y+')'
  const {sin,cos,atan2,hypot,acos,PI} = Math
  const deg = 180/PI
  let seed=44
  const rnd = () => ((seed = seed * 16807 % 2147483647) / 2147483647)
  const mod = (x,n) => (x%n+n)%n
  let width=1100, height=600, top=0
  const layers=[], rotors=[]
  function repeat(id,symbol,step,ratio,base=0) {
    layers.push({el:$(id),symbol,step,ratio,base})
  }
  repeat('clouds','cloudscape',1750,.011)
  repeat('hills','shoreline',1440,.029)
  repeat('railings','fence',282,.73)
  repeat('stripes','markings',276,1)
  repeat('foreground','grass',480,1.18)
  const stars=Array.from({length:115},()=>use($('starlight'),'star'))
  const glints=Array.from({length:90},()=>add($('sea-shimmer'),'rect',{rx:1.5,height:1.2+rnd()*2}))
  const petals=Array.from({length:29},(_,i)=>({el:use($(i<20?'petals-back':'petals-front'),'petal'),u:rnd(),v:rnd(),
    r:i<20?.35+rnd()*.5:.8+rnd()*.45,f:70+rnd()*80}))
  // The lid and its lashes share corresponding Bézier points in both poses.
  // Keep the iris stationary and move only its clipping path.
  const points=/-?\d+(?:\.\d+)?/g
  const lids=['lid','upper-lash','lash-tip','lash-shine','lid-fold'].map(id=>{
    const el=$(id), open=el.getAttribute('d'), shut=el.getAttribute('data-closed')
    if (open.replace(points,'#')!==shut.replace(points,'#')) throw new Error('Mismatched lid paths: '+id)
    const target=shut.match(points).map(Number)
    function shape(k) {
      if (k===0) return open
      if (k===1) return shut
      let i=0
      return open.replace(points,v=>(Number(v)*(1-k)+target[i++]*k).toFixed(2))
    }
    return {el,shape}
  })
  // Fade the last sliver of white only when the lashes meet.
  const blink={
    period:3.9, times:[0,1.14,1.212,1.23,1.27,1.296,1.40,3.9],
    weights:[0,0,.8,1,1,.8,0,0], lids, opacity:k=>Math.min(1,5-5*k)
  }
  let lastBlink=-1
  function blinkAt(seconds) {
    const {period,times,weights}=blink
    const s=seconds%period
    const i=times.findIndex(t=>t>s)
    const k=weights[i-1]+(weights[i]-weights[i-1])*(s-times[i-1])/(times[i]-times[i-1])
    if (k===lastBlink) return
    lastBlink=k
    for (const {el,shape} of lids) path(el,shape(k))
    $('eyes').setAttribute('opacity',blink.opacity(k))
    $('lower-lash').setAttribute('opacity',1-k)
  }
  const birds=Array.from({length:5},()=>add($('gulls'),'path'))
  const boats=Array.from({length:4},()=>use($('boats'),'boat'))
  function resize() {
    const aspect = window ? scene.clientWidth/Math.max(1,scene.clientHeight) : 1120 / 628
    width=Math.max(608,628*aspect)
    height=width/aspect
    top=-37-(height-628)*.58
    scene.setAttribute('viewBox',[-width/2,top,width,height].join(' '))
    $('sky-plane').setAttribute('y',Math.min(-55,top))
    $('sky-plane').setAttribute('height',303-Math.min(-55,top))
    tr('sun',move(-Math.min(width*.3,430),105+top*.55))
    seed=71
    for (const star of stars) tr(star,move(width*(rnd()-.5),top+rnd()*(235-top))+scale(.09+rnd()*.26))
    for (const item of glints) {
      item.setAttribute('x',width*(rnd()-.5))
      item.setAttribute('y',306+rnd()*130)
      item.setAttribute('width',3+rnd()*50)
    }
    rotors.length=0
    for (const layer of layers) {
      const {el,symbol,step}=layer
      while (el.firstChild) el.removeChild(el.firstChild)
      const edge=Math.ceil(width/(2*step))+1
      for (let i=-edge;i<=edge+1;i++) {
        const tile=add(el,'g',{transform:move(i*step,0)})
        if (symbol==='shoreline') {
          for (const [x,y,k] of [[290,166,.85],[367,191,.68],[800,198,.77],[899,152,1],[1310,185,.82]]) {
            const mount=add(tile,'g',{transform:move(x,y)+scale(k)})
            use(mount,'mast')
            rotors.push({el:use(mount,'prop'),x,k})
          }
        }
        use(tile,symbol, symbol==='grass'?move(0,606):'')
      }
    }
    draw()
  }

  // Measurements in the 1254-unit drawing. Angular travel of the wheels,
  // chain and crank also drives the distance covered by the scenery.
  const drive={period:1.5,gear:2,radius:215*.47,chainRadius:67}
  // Two rigid links, with both shoes locked to opposite ends of the same crank.
  function leg(side,angle,bob) {
    const px=588+90*cos(angle),py=1063+90*sin(angle)
    const tilt=sin(angle-1.1)*.165+.025
    const ankleX=px-36*cos(tilt)+104*sin(tilt), ankleY=py-36*sin(tilt)-104*cos(tilt)
    const hipX=side==='near'?490:508,hipY=716+bob
    const dx=ankleX-hipX,dy=ankleY-hipY,d=hypot(dx,dy)
    const femur=174,shin=193
    const thigh=atan2(dy,dx)-acos(Math.min(1,(femur*femur+d*d-shin*shin)/(2*femur*d)))
    const kx=hipX+femur*cos(thigh), ky=hipY+femur*sin(thigh)
    tr(side+'-thigh',move(hipX,hipY)+rot(thigh*deg))
    tr(side+'-calf',move(kx,ky)+rot(atan2(ankleY-ky,ankleX-kx)*deg))
    tr(side+'-boot',move(px,py)+rot(tilt*deg))
  }
  let t=0, rate=1, running=!window || window.self===window.top || !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let last=0,raf=0,visible=true
  function draw() {
    const a=t*2*PI/drive.period+1.23, wheel=a*drive.gear, distance=wheel*drive.radius
    const bob=sin(2*a)*3.5
    for (const layer of layers) tr(layer.el, move(-mod(distance*layer.ratio,layer.step),0))
    for (const {el,x,k} of rotors) tr(el,rot(t*24/k+x))
    glints.forEach((el,i)=>el.setAttribute('opacity',.48+.38*sin(2.1*t+i*91)))
    birds.forEach((el,i)=>{
      const wing=7*sin(t*3.8+i)
      path(el,'M-18 '+(-6-wing)+'Q-7 -6 0 2Q8 -7 18 '+(-8-wing))
      tr(el,move(mod(width*.85-30*t-i*54,width+100)-width/2-50,108+top*.33+sin(t+i)*8+cos(i*2)*27)+scale(.4+(i%3)*.2))
    })
    boats.forEach((el,i)=>tr(el,move(mod(220+i*530-t*19,2120)-1060,316+(i%2)*14+sin(t*2+i)*1.3)+rot(sin(t+i)*2)+scale(.65+(i%2)*.25)))
    petals.forEach(({el,u,v,r,f},i)=>{
      const x=mod(u*(width+100)-t*f*r,width+100)-width/2-50
      const y=top-45+mod(v*(height+90)+t*(25+r*16),height+90)+20*sin(t*1.8+i)
      tr(el,move(x,y)+rot(i*57+t*85)+scale(r,r*cos(t*3+i)))
    })
    tr('rider',move(sin(.8*t)*4,532))
    tr('front-wheel',rot(wheel*deg))
    tr('rear-wheel',rot(wheel*deg))
    tr('cog',rot(a*deg))
    tr('rear-crank',rot(a*deg+180))
    $('links').setAttribute('stroke-dashoffset',-a*drive.chainRadius)
    leg('far',a+PI,bob)
    leg('near',a,bob)
    // Rock about the grips, keeping the wrists fixed and hips on the saddle.
    tr('upper',rot(-bob*.2,770,617))
    tr('flap',rot(sin(2*a+.3)*2,499,587))
    // Hinge points are in the same 1536 × 1024 coordinates as the profile.
    // Rock with the torso and counter its tilt slightly at the jaw, without sliding the collar.
    const nod=rot(.75*sin(a*.5)+.4*sin(2*a),1006,862)
    tr('head-back',nod)
    tr('head',nod)
    tr('ear-near',rot(sin(2*a-.8)*2,896,165))
    tr('ear-far',rot(-sin(2*a)*2.3,1110,169))
    tr('braid',rot(4.6*sin(a-.6)+1.6*cos(2*a),598,635))
    tr('locks-back',rot(1.7*sin(2*a-.7),730,278))
    tr('cowlick',rot(3.5*sin(2*a+.6),1075,153))
    tr('forelock',rot(.8*sin(a-.9),1040,265))
    tr('band-bow',rot(2*sin(2*a-.5),1321,374))
    blinkAt(t)
    tr('passenger',move(0,sin(2*a-.5)*3)+rot(2.7*sin(a),1009,629))
    tr('tail',rot(6*sin(a*.5-.6)+1.6*sin(2*a),395,691))
    $('sparks').setAttribute('opacity',.25+.75*Math.pow(sin(3.1*t+.2),2))
    tr('sparks',move(sin(t*4)*4,cos(t*3)*6))
  }
  // The build also samples the same poses for a script-free, embeddable SVG.
  if (!window) {
    resize()
    return { layers,rotors,glints,petals,birds,boats,blink,drive,frame:seconds=>{ t=seconds; draw() } }
  }
  function loop(now) {
    if (last) t+=Math.min((now-last)/1000,.06)*rate
    last=now
    draw()
    raf=requestAnimationFrame(loop)
  }
  function sync() {
    cancelAnimationFrame(raf)
    last=0
    if (running && visible && !document.hidden) raf=requestAnimationFrame(loop)
    if ($('pause')) {
      $('pause').setAttribute('aria-label',running?'暂停':'播放')
      $('pause').title=running?'暂停':'播放'
      $('pause').classList.toggle('paused',!running)
    }
  }
  if ($('pause')) {
    $('pause').onclick=()=>{running=!running;sync()}
    $('speed').onclick=()=>{
      rate=rate===1?1.5:rate===1.5?.5:1
      $('speed').textContent=rate+'×'
    }
    $('light').onclick=()=>{
      const dusk=scene.classList.toggle('dusk')
      $('light').classList.toggle('sunny',dusk)
      $('light').title=dusk?'切换日景':'切换晚霞'
      $('light').setAttribute('aria-label',$('light').title)
    }
    document.addEventListener('keydown',e=>{
      if (e.code==='Space' && e.target===document.body) {e.preventDefault();$('pause').click()}
    })
  }
  window.addEventListener('resize',resize)
  document.addEventListener('visibilitychange',sync)
  if ('IntersectionObserver' in window) new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()}).observe(scene)
  resize()
  sync()
}
