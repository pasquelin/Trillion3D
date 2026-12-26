import { MATERIAL_RECORD } from './materialLayout.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import type { SurfaceRow } from '../../geometry/rows/surfaceRow.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { MaterialTable } from './materialTable.ts'
import type { FakeTexture } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'

export const F = MATERIAL_RECORD.at
export const lit = () => ({ ...surfaceOf([]), lit: true })
export const layers = () => ({
  mapLayer: new Map<Texture, number>(),
  dataLayer: new Map<Texture, number>(),
})
/** The records the device holds once the last write of `writes` is in: record `r` from word
 *  `r · MATERIAL_RECORD_WORDS`. */
export const sentWords = (writes: { destination: GPUTexelCopyTextureInfo }[]) =>
  (writes.at(-1)!.destination.texture as unknown as FakeTexture).words!.slice()
/** `sentWords` read as floats. */
export const sentFloats = (writes: Parameters<typeof sentWords>[0]) =>
  new Float32Array(sentWords(writes).buffer)

/** Whether a surface's rows wear vertex colours, and a second UV set. */
export const facts = (row: SurfaceRow): [boolean, boolean] => [row.vertexColors, row.readsExtraUv]

/** A move the classes were told (`TableClasses.added`): the surface, and what its rows wore and
 *  would wear (`facts`). */
type Asked = { mat: object; worn: [boolean, boolean]; ahead: [boolean, boolean] }

/**
 * Classes `table` reads the moves of a write in place by (`takeClassesBy`), in place of the
 * session's: one class, of key 1, waited on for every move told, landed once the test sets
 * `compiled`; the program a move brings refused once it sets `refused`. What they were told is
 * kept: each move (`asked`), and how many times they were asked whether the classes landed
 * (`landedAsked`).
 */
export function landWhenTold(table: Pick<MaterialTable, 'takeClassesBy'>) {
  const told = { compiled: false, refused: false, asked: [] as Asked[], landedAsked: 0 }
  table.takeClassesBy({
    added(mat, worn, ahead, waits) {
      told.asked.push({ mat, worn: facts(worn), ahead: facts(ahead) })
      if (!waits.keys.includes(1)) waits.keys.push(1)
    },
    landed: () => (told.landedAsked++, told.compiled),
    refused: () => told.refused,
  })
  return told
}

/** Whether `promise` had settled when this was called: read one job later, no timer — one that
 *  never settles reads false, never hangs. */
export async function settledNow(promise: Promise<unknown>) {
  let settled = false
  const mark = () => void (settled = true)
  void promise.then(mark, mark)
  await Promise.resolve()
  return settled
}
