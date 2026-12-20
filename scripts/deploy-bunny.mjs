#!/usr/bin/env node
// Upload a built static site to Bunny Storage.
//
//   BUNNY_KEY=... node scripts/deploy-bunny.mjs [--dist shells/web/dist]
//        [--zone ketchup] [--host storage.bunnycdn.com] [--dry-run]
//
// The storage zone password goes in the AccessKey header. Hashed assets are
// uploaded first, then index.html / the service worker / the manifest, then
// files that the new build no longer has are deleted. The key is never
// printed.

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.hew': 'application/octet-stream',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

const LATE = new Set([
  'index.html',
  'home.html',
  '404.html',
  'manifest.webmanifest',
  'sw.js',
  'registerSW.js',
])

function arg(name, fallback) {
  const i = process.argv.indexOf(name)
  if (i === -1) return fallback
  const value = process.argv[i + 1]
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`${name} needs a value`)
  }
  return value
}

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const st = statSync(path)
    if (st.isDirectory()) out.push(...walk(path))
    else if (st.isFile()) out.push(path)
  }
  return out
}

function posixRel(from, file) {
  return relative(from, file).split(sep).join('/')
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/')
}

function mimeOf(path) {
  if (path.endsWith('.webmanifest') || path.endsWith('manifest.json')) {
    return 'application/manifest+json'
  }
  return MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

function isLate(rel) {
  const base = rel.split('/').pop()
  return LATE.has(base) || base.startsWith('workbox-')
}

async function bunny(method, url, key, body, headers = {}) {
  const res = await fetch(url, {
    method,
    headers: { AccessKey: key, ...headers },
    body,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`${method} ${url} failed: ${res.status} ${text}`.trim())
  }
  return res
}

function remoteRel(zone, entry) {
  const raw = `${entry.Path ?? ''}${entry.ObjectName ?? ''}`.replaceAll('\\', '/')
  const stripped = raw.replace(/^\/+/, '')
  const prefix = `${zone}/`
  const withoutZone = stripped.startsWith(prefix) ? stripped.slice(prefix.length) : stripped
  return withoutZone.replace(/\/+$/, '')
}

async function listRemote(host, zone, key, dir = '') {
  const suffix = dir === '' ? '' : `${encodePath(dir)}/`
  const url = `https://${host}/${encodeURIComponent(zone)}/${suffix}`
  const res = await bunny('GET', url, key)
  const entries = await res.json()
  if (!Array.isArray(entries)) throw new Error(`list ${url} did not return an array`)
  const files = []
  for (const entry of entries) {
    const rel = remoteRel(zone, entry)
    if (rel === '') continue
    if (entry.IsDirectory) files.push(...await listRemote(host, zone, key, rel))
    else files.push(rel)
  }
  return files
}

async function mapPool(items, limit, fn) {
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next
      next += 1
      await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

async function main() {
  const dist = resolve(ROOT, arg('--dist', 'shells/web/dist'))
  const zone = arg('--zone', process.env.BUNNY_STORAGE_ZONE || 'ketchup')
  const host = arg('--host', process.env.BUNNY_STORAGE_HOST || 'storage.bunnycdn.com')
  const dry = process.argv.includes('--dry-run')
  const key = process.env.BUNNY_KEY ?? ''

  const files = walk(dist)
    .map((file) => ({ file, rel: posixRel(dist, file) }))
    .filter(({ rel }) => rel !== '_headers' && !rel.endsWith('/_headers'))
  if (files.length === 0) throw new Error(`${dist} is empty`)
  if (!files.some(({ rel }) => rel === 'index.html')) {
    throw new Error(`${dist} has no index.html`)
  }
  if (!files.some(({ rel }) => rel === 'home.html')) {
    throw new Error(`${dist} has no home.html`)
  }
  if (!files.some(({ rel }) => rel === 'robots.txt')) {
    throw new Error(`${dist} has no robots.txt`)
  }
  if (!files.some(({ rel }) => rel === 'llms.txt')) {
    throw new Error(`${dist} has no llms.txt`)
  }
  if (!files.some(({ rel }) => rel.endsWith('.wasm'))) {
    throw new Error(`${dist} has no .wasm kernel`)
  }

  const early = files.filter(({ rel }) => !isLate(rel))
  const late = files.filter(({ rel }) => isLate(rel))
  console.log(`Deploying ${files.length} files from ${dist} to https://${host}/${zone}/`)

  if (dry) {
    for (const { rel } of [...early, ...late]) console.log(`put ${rel}`)
    return
  }
  if (key === '') throw new Error('BUNNY_KEY is empty')

  const put = async ({ file, rel }) => {
    const body = readFileSync(file)
    const checksum = createHash('sha256').update(body).digest('hex').toUpperCase()
    const url = `https://${host}/${encodeURIComponent(zone)}/${encodePath(rel)}`
    await bunny('PUT', url, key, body, {
      'Content-Type': mimeOf(rel),
      Checksum: checksum,
    })
    console.log(`put ${rel} (${body.length} bytes)`)
  }

  await mapPool(early, 8, put)
  await mapPool(late, 4, put)

  const local = new Set(files.map(({ rel }) => rel))
  const remote = await listRemote(host, zone, key)
  const stale = remote.filter((rel) => !local.has(rel))
  await mapPool(stale, 8, async (rel) => {
    const url = `https://${host}/${encodeURIComponent(zone)}/${encodePath(rel)}`
    await bunny('DELETE', url, key)
    console.log(`delete ${rel}`)
  })
  console.log(`Deployed ${files.length} files; removed ${stale.length} stale files.`)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
