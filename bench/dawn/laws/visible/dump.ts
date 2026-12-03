// What the visible law saw on a frame, written for a person to look at (#1618, `path.ts --dump`):
// the engine's image as read back, its pixels read as identifiers, the reference's identifiers, and
// their difference — green where both name the same object, red where the reference names one the
// engine names otherwise or not at all, blue where the engine names one over the reference's
// background, black where both show the background. Beside them, the colours the engine drew most
// often where the reference names an object, and those it was asked for there: what a misread
// colour looks like in numbers.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encodePng } from '../../../../packages/sdk-node/src/image/png.mts'
import { dumpColor, idColor, type Transfer } from './palette.ts'

/** An image of identifiers painted with their colours. */
function paint(ids: Uint16Array) {
  const rgba = new Uint8Array(ids.length * 4)
  ids.forEach((id, k) => {
    rgba.set(dumpColor(id), k * 4)
    rgba[k * 4 + 3] = 255
  })
  return rgba
}

/** The difference of `drawn` with `reference`, pixel by pixel. */
function difference(reference: Uint16Array, drawn: Uint16Array) {
  const rgba = new Uint8Array(reference.length * 4)
  for (let k = 0; k < reference.length; k++) {
    const want = reference[k],
      got = drawn[k]
    const color = !want ? (got ? [0, 0, 255] : [0, 0, 0]) : got === want ? [0, 160, 0] : [255, 0, 0]
    rgba.set(color, k * 4)
    rgba[k * 4 + 3] = 255
  }
  return rgba
}

/** The most frequent colours the engine drew where the reference names an object, each with the
 *  colour asked there through `transfer` and its count. */
function colourCounts(rgba: Uint8Array, reference: Uint16Array, transfer: Transfer) {
  const counts = new Map<string, { asked: string; count: number }>()
  for (let k = 0; k < reference.length; k++) {
    if (!reference[k]) continue
    const drawn = `${rgba[k * 4]},${rgba[k * 4 + 1]},${rgba[k * 4 + 2]}`
    const asked = idColor(reference[k], transfer).map(Math.round).join(',')
    const key = `${drawn} for ${asked}`
    counts.set(key, { asked, count: (counts.get(key)?.count ?? 0) + 1 })
  }
  return [...counts]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 24)
    .map(([key, { count }]) => `${count} px: drawn ${key}`)
}

/** Writes frame `frame`'s images and numbers under `dir`, `width` × `height`; returns the files. */
export function dumpFrame(
  dir: string,
  frame: number,
  image: { rgba: Uint8Array; width: number; height: number },
  reference: Uint16Array,
  drawn: Uint16Array,
  transfer: Transfer,
) {
  mkdirSync(dir, { recursive: true })
  const { rgba, width, height } = image
  const files = {
    engine: join(dir, `frame-${frame}-engine.png`),
    engineIds: join(dir, `frame-${frame}-engine-ids.png`),
    referenceIds: join(dir, `frame-${frame}-reference-ids.png`),
    diff: join(dir, `frame-${frame}-diff.png`),
    colours: join(dir, `frame-${frame}-colours.txt`),
  }
  writeFileSync(files.engine, encodePng(width, height, rgba))
  writeFileSync(files.engineIds, encodePng(width, height, paint(drawn)))
  writeFileSync(files.referenceIds, encodePng(width, height, paint(reference)))
  writeFileSync(files.diff, encodePng(width, height, difference(reference, drawn)))
  const lines = [`transfer read: ${transfer}`, ...colourCounts(rgba, reference, transfer)]
  writeFileSync(files.colours, `${lines.join('\n')}\n`)
  return files
}
