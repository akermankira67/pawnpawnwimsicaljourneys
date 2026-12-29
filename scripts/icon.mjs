// Рисует значок приложения из фигур набора. node scripts/icon.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pieceSvg } from '../src/ui/pieces.js'
const require = createRequire(import.meta.url)
let pw; try { pw = require('playwright') } catch { pw = require('playwright-core') }
const b = await pw.chromium.launch(), p = await b.newPage({ viewport: { width: 512, height: 512 } })
await p.setContent(`<style>${readFileSync('src/ui/pieces.css', 'utf8')}body{margin:0}main{width:512px;height:512px;border-radius:96px;overflow:hidden;background:linear-gradient(90deg,#ff8463 50%,#1b2233 0);position:relative}div{position:absolute;width:350px;height:350px;top:84px}</style><main><div style="left:-26px">${pieceSvg('K')}</div><div style="left:200px">${pieceSvg('R')}</div></main>`)
writeFileSync('electron/icon.png', await p.screenshot({ omitBackground: true }))
await b.close()
