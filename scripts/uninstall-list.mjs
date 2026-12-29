// Список файлов для удаления строится по собранной папке.
import { readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
const root = 'release/win-unpacked', out = []
const walk = rel => {
  for (const e of readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const p = path.join(rel, e.name), win = '$INSTDIR\\' + p.replaceAll('/', '\\')
    if (e.isDirectory()) { walk(p); out.push(`RMDir "${win}"`) } else out.push(`Delete "${win}"`)
  }
}
walk('')
writeFileSync('release/uninstall-files.nsh', '\ufeff' + out.join('\r\n') + '\r\n')
