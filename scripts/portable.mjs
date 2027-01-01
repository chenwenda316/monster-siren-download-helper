import './web.mjs'
import { readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { zipSync, unzipSync } from 'fflate'

// Reuse the exact PHP build, replacing only its server-side entry point.
const web = unzipSync(await readFile('dist/MSMD-Web.zip'))
delete web['api.php']
await writeFile('portable/web.zip', zipSync(web, {level:9}))

const go = process.env.GO_EXE || 'go'
const env = {...process.env, CGO_ENABLED:'0'}
const options = { cwd:'portable', env, windowsHide:true }
const [os, arch] = execFileSync(go, ['env','GOOS','GOARCH'], options).toString().trim().split(/\s+/)
const name = 'MSMD-Portable-' + os + '-' + arch + (os === 'windows' ? '.exe' : '')
const file = 'dist/' + name
execFileSync(go, ['build','-trimpath','-buildvcs=false','-ldflags=-s -w','-o','../'+file,'.'], {...options, stdio:'inherit'})
const bytes = await readFile(file)
console.log(file, bytes.length, 'bytes')
if (os === 'windows') {
  const zipped = zipSync({[name]:bytes}, {level:9})
  await writeFile(file.slice(0,-4)+'.zip', zipped)
  console.log(file.slice(0,-4)+'.zip', zipped.length, 'bytes')
}
