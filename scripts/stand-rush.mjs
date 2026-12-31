import { readdir, readFile } from 'node:fs/promises'

// Встраиваем WAV в приложение, чтобы не зависеть от доступа к file:// и сети.
export async function standRushDefine() {
  const dir = new URL('../src/audio/stand-rush/', import.meta.url)
  const files = (await readdir(dir)).filter(f => f.endsWith('.wav')).sort()
  const bank = {}
  for (const file of files) bank[file.slice(0, -4)] = await readFile(new URL(file, dir), 'base64')
  return { STAND_RUSH_WAV: JSON.stringify(bank) }
}
