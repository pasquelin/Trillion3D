// The traced materials written again for the objects that wear another surface alone (`materialsWriter.ts`, #1865), and the words on the device,
// after any run of changes, those a whole computation leaves (`tracedMaterialsOf`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgImulRandom } from '../../../../../math/src/sequence/seeded.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import {
  TRACED_MATERIAL_AT,
  TRACED_MATERIAL_WORDS,
  tracedMaterialsOf,
  type TracedMask,
} from './materialWords.ts'
import { rootWritten } from '../../../geometry/selection/rootsRevision.ts'
import { materialsWriter } from './materialsWriter.ts'
import type { TracedMaskReader, WornRoot } from './wornSurfaces.ts'

installGpuGlobals()

/** The table's words before the materials. */
const HEAD = 5

function writerOf(capacity: number) {
  const { device, writes } = fakeDevice()
  const size = 4 * (HEAD + capacity * TRACED_MATERIAL_WORDS)
  const table = device.createBuffer({
    size,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const count = { cutouts: 0 }
  const { write } = materialsWriter(device, table, HEAD, () => void count.cutouts++)
  const { data } = table as unknown as { data: Uint8Array }
  return {
    write,
    count,
    /** The entries written since the last call. */
    entries: () =>
      writes.splice(0).reduce((sum, { data }) => sum + data.length, 0) / TRACED_MATERIAL_WORDS,
    words: () => new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2).slice(HEAD),
  }
}

const surfaceOf = (red: number) => ({
  version: 0,
  baseColor: [red, 0.5, 0.25],
  metalness: 0,
  roughness: 0.5,
  emissive: [0, 0, 0],
  opacity: 1,
})

for (const index of [undefined, 0])
  test(`whatever the roots wear, the materials on the device are those made whole, and a cutout that moved is told${index === undefined ? '' : ', the writes of the cut’s roots alone read'}`, () => {
    const CAPACITY = 60
    const { count, write, entries, words } = writerOf(CAPACITY)
    for (const seed of [1, 2, 3, 5]) {
      const random = lcgImulRandom(seed)
      const draw = (below: number) => Math.floor(random() * below)
      const surfaces = Array.from({ length: 6 }, () => surfaceOf(random()))
      const cuts: (TracedMask | undefined)[] = surfaces.map(() => undefined)
      let roots: WornRoot[] = [],
        stamp = [0]
      let before = words()
      for (let image = 0; image < 200; image++) {
        let recut = false
        for (let k = draw(4); k > 0; k--) {
          const of = draw(surfaces.length)
          const event = draw(6)
          if (event === 0 && roots.length < CAPACITY)
            roots.push({ worn: { surface: surfaces[of] } })
          else if ((event === 1 || event === 2) && roots.length) {
            const rank = draw(roots.length)
            roots[rank] = event === 1 ? { worn: { surface: surfaces[of] } } : {}
            rootWritten(rank)
          } else if (event === 3) {
            surfaces[of].baseColor = [random(), 0, 0]
            surfaces[of].version++
          } else if (event === 4) {
            cuts[of] = draw(2) ? { cut: random(), map: draw(9), flags: 1 } : undefined
            stamp = [stamp[0] + 1]
            recut = true
          } else if (event === 5 && draw(4) === 0) roots = roots.slice(0, draw(roots.length + 1))
        }
        const cutoutOf = ({ worn }: WornRoot) =>
          worn ? cuts[surfaces.indexOf(worn.surface as never)] : undefined
        // A reader that names no stamp is asked again.
        const maskOf: TracedMaskReader<WornRoot> = draw(9)
          ? Object.assign(cutoutOf, { stamp })
          : cutoutOf
        const told = count.cutouts
        write(roots, CAPACITY, maskOf, index)
        const now = words(),
          whole = new Uint32Array(CAPACITY * TRACED_MATERIAL_WORDS)
        whole.set(new Uint32Array(tracedMaterialsOf(roots, undefined, cutoutOf).buffer))
        assert.deepEqual(now, whole, `seed ${seed}, image ${image}`)
        const cut = now.some(
          (word, at) => at % TRACED_MATERIAL_WORDS >= TRACED_MATERIAL_AT.cut && word !== before[at],
        )
        const tells = count.cutouts - told
        // One more only where the cutout of a surface moved in the image its last wearer left it.
        assert.ok(
          cut ? tells === 1 : tells <= (recut ? 1 : 0),
          `seed ${seed}, image ${image}: told ${tells}`,
        )
        before = now
      }
      assert.ok(entries() < 200 * CAPACITY * 0.8)
    }
  })

test('an image looks at the roots the writes name and at those that joined, no other', () => {
  const COUNT = 5000
  const { write, entries } = writerOf(COUNT + 1)
  const [grey, red] = [surfaceOf(0.5), surfaceOf(1)]
  let looks = 0
  const rootAt = (worn: WornRoot['worn']): WornRoot => ({
    get worn() {
      looks++
      return worn
    },
  })
  const roots = Array.from({ length: COUNT }, () => rootAt({ surface: grey }))
  write(roots, COUNT + 1, undefined, 0)
  const image = () => {
    looks = 0
    entries()
    write(roots, COUNT + 1, undefined, 0)
    return entries()
  }
  assert.equal(image(), 0)
  assert.equal(looks, 0)
  roots.push(rootAt({ surface: red }))
  roots[3] = rootAt({ surface: red })
  rootWritten(3)
  assert.equal(image(), 2)
  assert.ok(looks < 10, `${looks} looks`)
  red.version++
  red.baseColor[0] = 0
  assert.equal(image(), 2, 'a surface that moved is written for each root that wears it')
})
