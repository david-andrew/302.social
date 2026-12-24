// SPDX-License-Identifier: AGPL-3.0-only
// Maintainer helper. Copy reviewed public site assets to a sibling clone, without publishing.
import { readFile, writeFile, mkdir, readdir, copyFile, access } from 'node:fs/promises'
const source = new URL('../docs/', import.meta.url)
if (import.meta.main) {
  const dest = new URL('../../mock.302.social/docs/', import.meta.url)
  await access(new URL('../.git', dest))
  await copyDemo(dest)
}

export async function copyDemo(dest) {
  await mkdir(dest, { recursive: true })
  await copyFile(new URL('../LICENSE', source), new URL('../LICENSE', dest))
  for (const folder of ['app', 'art', 'fonts', 'vendor', 'protocol', 'words']) {
    await mkdir(new URL(folder + '/', dest), { recursive: true })
    for (const item of await readdir(new URL(folder + '/', source), { withFileTypes: true })) {
      if (
        !item.isFile() ||
        !/^[a-z0-9_.-]+\.(js|css|jpg|svg|woff2|json|png|txt|md)$/i.test(item.name)
      )
        throw Error('Unexpected file in ' + folder)
      const path = folder + '/' + item.name
      await copyFile(new URL(path, source), new URL(path, dest))
    }
  }
  for (const name of ['style.css', '.nojekyll', 'AGPL-3.0-only.txt'])
    await copyFile(new URL(name, source), new URL(name, dest))
  for (const name of ['index.html', 'guide.html', 'source.html', 'host.html']) {
    const file = name === 'index.html' ? 'mock/index.html' : name
    let text = await readFile(new URL(file, source), 'utf8')
    text = text
      .replace('<base href="../">', '<base href="./">')
      .replace('data-sample="true"', 'data-sample="true" data-home="https://302.social/"')
      .replace(
        'class="welcome manual hosting"',
        'class="welcome manual hosting" data-sample="true"',
      )
      .replaceAll('href="mock/#', 'href="./#')
      .replaceAll('href="mock/"', 'href="./"')
      .replaceAll('href="./#diagnostic-viewer"', 'href="https://302.social/#diagnostic-viewer"')
      .replaceAll("connect-src 'self' https: wss:", "connect-src 'self'")
      .replaceAll("connect-src 'self' https:;", "connect-src 'self';")
      .replace(
        'href="sw.js">offline cache code',
        'href="https://302.social/sw.js">main site’s offline cache code',
      )
      .replaceAll('href="./" class="openApp"', 'href="https://302.social/" class="openApp"')
    // Link the demo to its own source. Shared hosting tools (including the
    // optional sync service) and research live in the main project.
    if (name === 'source.html')
      text = text.replaceAll(
        /https:\/\/github\.com\/david-andrew\/302\.social(?="|\/(?:archive|commits)\/)/g,
        'https://github.com/david-andrew/mock.302.social',
      )
    await writeFile(new URL(name, dest), text)
  }
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', source), 'utf8'))
  manifest.name = '302.social · Sample network'
  manifest.short_name = '302 sample'
  await writeFile(new URL('manifest.webmanifest', dest), JSON.stringify(manifest, null, 2) + '\n')
  // Keep the exact form written by GitHub Pages when the domain is connected.
  await writeFile(new URL('CNAME', dest), 'mock.302.social')
}
