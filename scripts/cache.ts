import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const urls = [
  '/',
  ...readdirSync('dist', { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(js|css|woff2|webmanifest|png|svg|jpg)$/.test(f))
    .map((f) => '/' + f),
]
const h = createHash('sha256')
for (const url of urls) h.update(readFileSync('dist' + (url === '/' ? '/index.html' : url)))
writeFileSync(
  'dist/sw.js',
  `
const name='302-'+${JSON.stringify(h.digest('hex').slice(0, 14))}, urls=${JSON.stringify(urls)}
self.addEventListener('install',e=>e.waitUntil(caches.open(name).then(c=>c.addAll(urls))))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('302-')&&k!==name).map(k=>caches.delete(k))))))
self.addEventListener('fetch',e=>{
const url=new URL(e.request.url)
if(e.request.method==='GET'&&url.origin===location.origin&&urls.includes(url.pathname))
 e.respondWith(caches.match(url.pathname).then(r=>r||fetch(e.request)))
})
`,
)
