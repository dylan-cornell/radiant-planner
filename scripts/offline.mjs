import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== 'sw.js')
  .map((f) => (f.parentPath + '/' + f.name).replaceAll('\\', '/').slice(5))
  .sort()
const hash = createHash('sha256')
for (const file of files) hash.update(file).update(readFileSync('dist/' + file))
const version = hash.digest('hex').slice(0, 20)
writeFileSync(
  'dist/sw.js',
  `
const prefix='radiant-planner:'+self.registration.scope+':'
const key=prefix+'${version}'
const assets=${JSON.stringify(files)}.map(f=>new URL(f,self.registration.scope).href)
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(key).then(c=>c.addAll(assets.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting()))
})
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(n=>n.startsWith(prefix)&&n!==key).map(n=>caches.delete(n)))).then(()=>self.clients.claim()))
})
self.addEventListener('fetch',event=>{
 const r=event.request
 if(r.method!=='GET'||!r.url.startsWith(self.registration.scope))return
 const file=r.url.slice(self.registration.scope.length).split('?')[0]
 if(r.mode==='navigate'&&(file===''||file==='index.html')){
  event.respondWith(fetch(r,{cache:'no-cache'}).then(response=>{if(!response.ok)throw Error();return response}).catch(()=>caches.open(key).then(c=>c.match('index.html'))))
 }else if(assets.includes(r.url)){
  event.respondWith(caches.open(key).then(c=>c.match(r,{ignoreVary:true})).then(hit=>hit||fetch(r)))
 }
})
`,
)
