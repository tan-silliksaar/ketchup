// Copies the www homepage into the web dist. Bunny serves home.html for
// www.ketchup.zone and index.html for app.ketchup.zone from the same folder.

import { cpSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const dist = join(root, 'dist')
const home = join(root, 'home')

mkdirSync(join(dist, 'home', 'screenshots'), { recursive: true })
cpSync(join(home, 'home.html'), join(dist, 'home.html'))
cpSync(join(home, 'home.css'), join(dist, 'home', 'home.css'))
cpSync(join(home, 'home.js'), join(dist, 'home', 'home.js'))
cpSync(join(home, 'mark.svg'), join(dist, 'home', 'mark.svg'))
cpSync(join(home, 'og.png'), join(dist, 'home', 'og.png'))
cpSync(join(home, 'screenshots'), join(dist, 'home', 'screenshots'), { recursive: true })
cpSync(join(root, 'robots.txt'), join(dist, 'robots.txt'))
cpSync(join(root, 'llms.txt'), join(dist, 'llms.txt'))
console.log('copy-home: wrote dist/home.html, dist/home/, robots.txt, and llms.txt')
