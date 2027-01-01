import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { animateSvg } from './svg-animation.mjs'
const read = name => readFile(new URL('../web/ride/' + name, import.meta.url), 'utf8')
const [svg,html,js] = await Promise.all(['scene.svg','frame.html','motion.js'].map(read))
const out = new URL('../web/public/',import.meta.url)
await mkdir(out,{recursive:true})
await writeFile(new URL('ride.html',out), html.replace('<!-- scene -->',()=>svg)
  .replace('<!-- motion -->',()=>'<script type="module">\n'+js+'\nmountRide(document,window)\n</script>'))
const animated = animateSvg(svg)
await writeFile(new URL('goldenglow.svg',out),animated)

// Keep the transparent character and bike reusable outside the coastal scene.
// This art export lives outside web/public and doesn't increase the Web bundle.
const art = new URL('../art/ride/',import.meta.url)
await mkdir(art,{recursive:true})
const doc = new DOMParser().parseFromString(animated,'image/svg+xml')
const root = doc.documentElement
const rider = doc.getElementById('rider')
const defs = doc.getElementsByTagName('defs')[0]
for (const node of Array.from(root.childNodes)) {
  if (node!==rider && node!==defs && node.nodeName!=='title') root.removeChild(node)
}
root.removeAttribute('id')
root.setAttribute('aria-labelledby','rideTitle')
root.setAttribute('viewBox','-302 -33 604 604')
root.setAttribute('width','1254')
root.setAttribute('height','1254')
const xml = new XMLSerializer()
const drawing = xml.serializeToString(rider)
// Resolve fragment references transitively so landscape-only assets stay out.
const used = new Set()
function collect(markup) {
  for (const [,id] of markup.matchAll(/(?:href="#|url\(#)([\w-]+)/g)) {
    if (used.has(id)) continue
    used.add(id)
    const target = doc.getElementById(id)
    if (!target) throw new Error('Missing drawing element #'+id)
    collect(xml.serializeToString(target))
  }
}
collect(drawing)
for (const node of Array.from(defs.childNodes)) {
  if (node.nodeType===1 && !used.has(node.getAttribute('id'))) defs.removeChild(node)
}
await writeFile(new URL('cycling.svg',art),xml.serializeToString(doc))
