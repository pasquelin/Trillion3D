// The contact sheets a ghost proof run writes (#1598): none unless asked — a picture reaches the disk
// only when someone asks for it. `TRILLION3D_GHOST_SHEETS` asks them: `all`, or the beginnings of
// case names, commas between (`object`, `object-slow`, `object-slow-60`). Each asked case's sheet is
// written to its chart's and regime's folder of the measures (`.mesure/out/ghost/<chart>/<regime>/`)
// as `<case>.sheet.png`, over what a run before wrote of that case; the run says how many files and
// bytes it wrote.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { sum } from '../../../packages/math/src/scalar/quantile.ts'
import type { Sheet } from '../../../bench/kit/charts/sheet.ts'
import type { Sheets } from './ghostSheet.ts'

/** The sheets `word` asks, written under `dir`; null, none asked: no sheet is built nor kept. */
export function sheetFiles(word: string | undefined, dir: string) {
  const parts = (word ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  if (!parts.length) return null
  const sizes = new Map<string, number>()
  const files: Sheets & { written(): { files: number; bytes: number } } = {
    asks: (name) => parts.some((part) => part === 'all' || name.startsWith(part)),
    write(name, { width, height, rgba }: Sheet) {
      mkdirSync(dir, { recursive: true })
      const png = encodePng(width, height, rgba)
      writeFileSync(join(dir, `${name}.sheet.png`), png)
      sizes.set(name, png.length)
    },
    written: () => ({ files: sizes.size, bytes: sum([...sizes.values()]) }),
  }
  return files
}
