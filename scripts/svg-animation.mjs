import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { mountRide } from '../web/ride/motion.js'

// <img> cannot execute scripts. Sample the same rig as the responsive HTML
// preview and use native SVG interpolation for a self-contained image.
export function animateSvg(source) {
  const doc = new DOMParser().parseFromString(source,'image/svg+xml')
  const rig = mountRide(doc,null)
  const root = doc.documentElement
  root.setAttribute('preserveAspectRatio','xMidYMid meet')
  root.setAttribute('viewBox','-560 -37 1120 628')
  const $ = name => doc.getElementById(name)
  const el = name => doc.createElementNS(root.namespaceURI,name)
  const tidy = str => String(str).replace(/-?\d+\.\d+(?:e[+-]?\d+)?/ig,x=>String(+Number(x).toFixed(2)))
  function play(element,attr,seconds,values,type) {
    const a=el(type ? 'animateTransform' : 'animate')
    a.setAttribute('attributeName',attr)
    if (type) a.setAttribute('type',type)
    a.setAttribute('dur',seconds.toFixed(5)+'s')
    a.setAttribute('repeatCount','indefinite')
    a.setAttribute('values',values.map(tidy).join(';'))
    element.appendChild(a)
    return a
  }
  function transform(node,type,duration,values) {
    node.setAttribute('transform',type+'('+tidy(values[0])+')')
    play(node,'transform',duration,values,type)
  }
  const {period,radius,gear,chainRadius} = rig.drive
  const samples=[]
  const poseIds=['near-thigh','near-calf','near-boot','far-thigh','far-calf','far-boot','flap','upper',
    'ear-near','ear-far','braid','locks-back','cowlick','forelock','band-bow','head-back','head','passenger','tail']
  const parts = poseIds.map(id=>[id,$(id)])
  // 32 samples per pedal cycle, with an extra cycle for the head and tail.
  for (let i=0;i<64;i++) {
    rig.frame(i*period/32)
    samples.push(Object.fromEntries(parts.map(([key,node])=>[key,node.getAttribute('transform')])))
  }
  rig.frame(0)
  for (const key of poseIds) {
    const count=key==='head'||key==='head-back'||key==='tail'?64:32
    const values=samples.slice(0,count).map(s=>s[key])
    values.push(values[0])
    let target=$(key)
    const tokens=values.map(v=>[...v.matchAll(/(\w+)\(([^)]+)\)/g)])
    for (let n=tokens[0].length-1; n>=0; --n) {
      if (n<tokens[0].length-1) {
        const group=el('g')
        // A <use> drawing the silhouette must inherit both transforms.
        // Preserve the public ID on the outermost group.
        target.removeAttribute('id')
        group.setAttribute('id',key)
        target.parentNode.replaceChild(group,target)
        group.appendChild(target)
        target=group
      }
      transform(target,tokens[0][n][1],period*count/32,tokens.map(row=>row[n][2]))
    }
  }
  for (const key of ['rear-wheel','front-wheel','cog','rear-crank']) {
    const node=$(key)
    const angle=Number(node.getAttribute('transform').match(/\(([^ ]+)/)[1])
    transform(node,'rotate',key.endsWith('wheel')?period/gear:period,[angle,angle+360])
  }
  const offset=Number($('links').getAttribute('stroke-dashoffset'))
  play($('links'),'stroke-dashoffset',period,[offset,offset-2*Math.PI*chainRadius])
  const {period:blinkPeriod,times,weights,lids}=rig.blink
  const keyTimes=times.map(t=>+(t/blinkPeriod).toFixed(6)).join(';')
  for (const {el:node,shape} of lids) {
    node.removeAttribute('data-closed')
    play(node,'d',blinkPeriod,weights.map(shape)).setAttribute('keyTimes',keyTimes)
  }
  play($('lower-lash'),'opacity',blinkPeriod,weights.map(k=>1-k)).setAttribute('keyTimes',keyTimes)
  play($('eyes'),'opacity',blinkPeriod,weights.map(rig.blink.opacity)).setAttribute('keyTimes',keyTimes)
  play($('sparks'),'opacity',1.1,[.3,1,.3])
  for (const {el:node,step,ratio} of rig.layers) {
    transform(node,'translate',step*period/(Math.PI*2*radius*gear*ratio),['0 0',-step+' 0'])
  }
  for (const {el:node,x,k} of rig.rotors) transform(node,'rotate',15*k,[x,x+360])
  rig.glints.forEach((g,i)=>play(g,'opacity',1.5+(i%8)*.3,[.25,.88,.25]))
  for (const [i,g] of rig.birds.entries()) {
    const d=g.getAttribute('d')
    play(g,'d',1.6+i*.08,[d,'M-18 -13Q-7 -6 0 2Q8 -7 18 -15',d])
  }
  rig.petals.forEach(({el:node,u,v,r,f},i)=>{
    const y=v*430-10
    const a=play(node,'transform',1250/(f*r),['640 '+y,'-640 '+(y+160)],'translate')
    a.setAttribute('begin',(-u*1250/(f*r)).toFixed(3)+'s')
    play(node,'transform',3+i%4,[0,360],'rotate').setAttribute('additive','sum')
    play(node,'transform',2,[r,.35,r],'scale').setAttribute('additive','sum')
  })
  return new XMLSerializer().serializeToString(doc)
}
