// A mirror whose render size changes while the camera moves (`mirrorResizePage.ts`): how many images the mirror laid no
// image on — its composite pass not encoded by the frame that drew the image shown, its pose's verdicts said — and how many it added no red to beside a twin world
// with no mirror, moving slowly and very fast, the render scale stepping at every pose. Every image, moving and fast,
// must hold the mirror's reflection: the red it adds to the twin. The readings of an image that holds none — the red
// each image holds there, and its brightest — tell a reflection missing from one laid where the twin's trace shows
// the same red.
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
}
type Readings = { held: boolean[]; still: { added: number }; regimes: Record<string, Counts> }

test('a mirror resized while the camera moves keeps its reflection at every image, moving and fast', async () => {
  const got = (await runPageProof(
    resolve(import.meta.dirname, 'mirrorResizePage.ts'),
    'mirrorResize',
  )) as unknown as Readings
  console.log('mirror-resize', JSON.stringify(got))
  assert.deepEqual(got.held, [true, true], 'both worlds hold')
  assert.ok(
    got.still.added > 0,
    'held still, the mirror adds the pillar’s reflection: the scene shows what is counted',
  )
  for (const [name, { none, noneAt }] of Object.entries(got.regimes))
    assert.equal(none, 0, `${name}: images with no reflection ${JSON.stringify(noneAt)}`)
})
