import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DOMParser } from '@xmldom/xmldom'
import { mountRide } from '../web/ride/motion.js'
import { animateSvg } from '../scripts/svg-animation.mjs'

const source = readFileSync(new URL('../web/ride/scene.svg',import.meta.url),'utf8')
const parse = xml => new DOMParser({
  errorHandler: (level,message) => assert.fail(level+' '+message)
}).parseFromString(xml,'image/svg+xml')
const pose = (doc,id) => doc.getElementById(id).getAttribute('transform')
  .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number)
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+' ≠ '+b)
const rad = Math.PI/180

test('shoes, pedals and knees stay connected through two rotations',()=>{
  const doc = parse(source)
  const rig = mountRide(doc,null)
  const initialWheel = pose(doc,'rear-wheel')[0]
  for (let i=0;i<=192;i++) {
    rig.frame(rig.drive.period*i/96)
    const crank = pose(doc,'cog')[0]
    close(pose(doc,'rear-crank')[0],crank+180)
    for (const wheel of ['front-wheel','rear-wheel']) {
      close(pose(doc,wheel)[0]-initialWheel,360*i/96*rig.drive.gear)
    }
    for (const side of ['near','far']) {
      const [px,py,tilt] = pose(doc,side+'-boot')
      const [hx,hy,thigh] = pose(doc,side+'-thigh')
      const [kx,ky,shin] = pose(doc,side+'-calf')
      const angle = (crank+(side==='near'?0:180))*rad
      close(px,588+90*Math.cos(angle))
      close(py,1063+90*Math.sin(angle))
      close(kx,hx+174*Math.cos(thigh*rad))
      close(ky,hy+174*Math.sin(thigh*rad))
      close(kx+193*Math.cos(shin*rad),px-36*Math.cos(tilt*rad)+104*Math.sin(tilt*rad))
      close(ky+193*Math.sin(shin*rad),py-36*Math.sin(tilt*rad)-104*Math.cos(tilt*rad))
    }
  }
})

// No animated joint should separate the collar or the skin beneath it from the coat.
function neckMount(doc) {
  const upper = doc.getElementById('upper')
  return ['neck-base','choker'].map(id=>{
    const transforms = []
    for (let node=doc.getElementById(id);node!==upper;node=node.parentNode) {
      assert.ok(node?.tagName,id+' must be attached to the torso')
      assert.ok(!Array.from(node.childNodes).some(n=>n.tagName==='animateTransform'),id)
      transforms.push(node.getAttribute('transform'))
    }
    return transforms
  })
}

test('the choker stays with the neck while the head turns at the jaw',()=>{
  const doc = parse(source)
  const rig = mountRide(doc,null)
  const mount = neckMount(doc)
  for (let i=0;i<=64;i++) {
    rig.frame(rig.drive.period*i/32)
    assert.deepEqual(neckMount(doc),mount)
    const head = pose(doc,'head')
    assert.deepEqual(head,pose(doc,'head-back'))
    assert.deepEqual(head.slice(1),[1006,862])
    assert.ok(Math.abs(head[0])<=1.15)
  }
})

test('standalone animation preserves leg transforms and synchronized head layers',()=>{
  const svg = animateSvg(source)
  const doc = parse(svg)
  neckMount(doc)
  const nod = id=>Array.from(doc.getElementById(id).childNodes)
    .find(n=>n.tagName==='animateTransform')
  for (const attr of ['type','dur','values']) {
    assert.equal(nod('head').getAttribute(attr),nod('head-back').getAttribute(attr))
  }
  assert.doesNotMatch(svg,/<(?:image|script)\b|NaN|undefined/)
  const ids = Array.from(doc.getElementsByTagName('*')).map(el=>el.getAttribute('id')).filter(Boolean)
  assert.equal(new Set(ids).size,ids.length)
  for (const [,id] of svg.matchAll(/(?:href="#|url\(#)([\w-]+)/g)) assert.ok(ids.includes(id),id)
  for (const part of ['near-thigh','near-calf','far-thigh','far-calf']) {
    const transforms = doc.getElementById(part).getElementsByTagName('animateTransform')
    assert.deepEqual(Array.from(transforms,n=>n.getAttribute('type')).sort(),['rotate','translate'])
  }
  for (const id of ['head','forelock','tail','passenger','rear-wheel','front-wheel','rear-crank','cog']) {
    assert.ok(doc.getElementById(id).getElementsByTagName('animateTransform').length,id)
  }
})
