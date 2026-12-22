// The cut's worlds as its kernels read them (`packages/sdk-browser/src/geometry/dag/shader/worldPoseWgsl.ts`),
// replayed on the fake device: each placement's matrix in its record of the worlds' table, its
// translation the exact doubles beside it less the eye's doubles in the view block, in double, then
// single precision — the bits the kernel reads (`worldsAtEye.test.ts` proves the kernel's text
// against the same subtraction).
import { viewWord } from '../../../packages/sdk-browser/src/geometry/dag/viewLayout.ts'
import { WORLD_TABLE } from '../../../packages/sdk-browser/src/geometry/dag/worlds/worldTable.ts'
import {
  recordWordAt,
  texelWords,
} from '../../../packages/sdk-browser/src/gpu/core/recordTexture.fixture.ts'
import type { RecordLayout } from '../../../packages/sdk-browser/src/gpu/core/recordLayout.ts'
import { words } from './fakeBuffers.ts'
import type { FakeTexture } from './fakeRecords.ts'
import { textureWords } from './fakeResources.ts'
import { fromF64Words } from '../../../packages/math/src/float/bits.ts'
import { copyMatrix4 } from '../../../packages/math/src/matrix/matrix4.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'

/** The double whose words, high then low, are `held[at]`, `held[at + 1]`. */
const double = (held: Uint32Array, at: number) => fromF64Words(held[at], held[at + 1])

/** The texture a bound view names (`fakeResources.ts`, `createView`). */
export const viewTexture = (view: unknown) => (view as { texture: FakeTexture }).texture

/** The words of the texture a bound view names, made at the first read: none before a write. */
const viewWords = (view: unknown) => textureWords(viewTexture(view))

/** A bound resource's bytes: a buffer's, or the words of the texture a view names. */
export const boundData = (resource: unknown) =>
  (resource as { buffer?: { data: Uint8Array } }).buffer ?? {
    data: new Uint8Array(viewWords(resource).buffer),
  }

/** The texels of the texture a bound view names, as a shader run loads and stores them
 *  (`texelWords`). */
export const viewTexels = (view: unknown) =>
  texelWords(viewTexture(view).format as RecordLayout['format'], viewTexture(view), viewWords(view))

/** Where each record of a table's field lies in a texture's words (`recordWordAt`), by the layout,
 *  then the field, the word and the texture's side: a place follows from these alone, so it is
 *  worked out once however many cuts read the table. Never handed out. */
const placesOf = new WeakMap<RecordLayout, Map<string, Uint32Array>>()

/** The places of the first `count` records or more (`placesOf`). */
function recordPlaces(
  layout: RecordLayout,
  { width, height }: { width: number; height: number },
  field: string,
  count: number,
  k = 0,
) {
  let places = placesOf.get(layout)
  if (!places) placesOf.set(layout, (places = new Map()))
  const key = `${field} ${k} ${width} ${height}`
  let held = places.get(key)
  if (!held || held.length < count) {
    held = new Uint32Array(count)
    for (let r = 0; r < count; r++) held[r] = recordWordAt(layout, { width, height }, field, r, k)
    places.set(key, held)
  }
  return held
}

/** Word `k` of field `field` of each of the first `count` records of the table `layout` lays in the
 *  texture a bound view names, as the kernels read it: a list of the caller's own. */
export function recordWords(
  view: unknown,
  layout: RecordLayout,
  field: string,
  count: number,
  k = 0,
) {
  const held = viewWords(view),
    places = recordPlaces(layout, viewTexture(view), field, count, k)
  const out = new Uint32Array(count)
  for (let r = 0; r < count; r++) out[r] = held[places[r]]
  return out
}

/** The first `length / 16` worlds of the bound worlds' table `worlds` at the eye of the view block
 *  `views`: a copy, the table left as written. */
export function worldsAtEye(worlds: FakeTexture, views: Uint8Array, length: number) {
  const view = words(views),
    eye = [0, 1, 2].map((a) => double(view, viewWord('eye') + 2 * a)),
    held = textureWords(worlds)
  const out = new Float32Array(length),
    // The matrices copied as words: each float's bits as the table holds them.
    bits = new Uint32Array(out.buffer),
    count = ceilDiv(length, 16),
    matrices = recordPlaces(WORLD_TABLE, worlds, 'Matrix', count),
    origins = recordPlaces(WORLD_TABLE, worlds, 'Origin', count)
  for (let i = 0; i < count; i++) {
    const matrix = matrices[i],
      origin = origins[i]
    if (matrix + 16 > held.length) throw new RangeError(`the worlds' table holds no world ${i}`)
    copyMatrix4(bits, held, i * 16, matrix)
    for (let a = 0; a < 3; a++) out[i * 16 + 12 + a] = double(held, origin + 2 * a) - eye[a]
  }
  return out
}
