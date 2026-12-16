// A mirror whose render size changes while the camera moves (`mirrorResizePage.ts`): a red slab hung out of the
// image, which only the mirror shows, on the floor. Moving slowly and very fast, the render scale stepping at every
// pose, every image of the mirror's world must show its reflection, and no image of the twin world with no mirror any
// of it. Printed beside: the images whose shown frame encoded no composite pass, with their pose's verdicts.
//
//   node bench/dawn/proofs.ts tests/gpu/frame/mirror-resize.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof } from '../../kit/device/enginePageProof.ts'

type Counts = {
  images: number
  laid: number
  none: number
  notLaid: { scale: number; verdicts: (string | null)[] }[]
  noneAt: { image: number; scale: number }[]
  twinShows: { image: number; scale: number; red: number }[]
}
type Red = { mirrored: number; twin: number }
type Readings = { held: boolean[]; still: Red; regimes: Record<string, Counts> }

test('a mirror resized while the camera moves shows its reflection at every image, moving and fast', async () => {
  const got = (await runPageProof(
    resolve(import.meta.dirname, 'mirrorResizePage.ts'),
    'mirrorResize',
  )) as unknown as Readings
  console.log('mirror-resize', JSON.stringify(got))
  assert.deepEqual(got.held, [true, true], 'both worlds hold')
  assert.ok(
    got.still.mirrored > 0,
    'held still, the mirror shows the slab: the scene shows what is counted',
  )
  assert.equal(got.still.twin, 0, 'held still, the twin shows none of it: only the mirror can')
  for (const [name, { none, noneAt, twinShows }] of Object.entries(got.regimes)) {
    assert.deepEqual(twinShows, [], `${name}: the twin shows none of the slab`)
    assert.equal(none, 0, `${name}: images with no reflection ${JSON.stringify(noneAt)}`)
  }
})
