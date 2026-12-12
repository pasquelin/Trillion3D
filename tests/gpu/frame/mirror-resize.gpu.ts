// A mirror whose render size changes while the camera moves (`mirrorResizePage.ts`): how many images the mirror laid no
// image on — its composite pass not encoded by the frame that drew the image shown, its pose's verdicts said — and how many it added no red to beside a twin world
// with no mirror, moving slowly and very fast, the render scale stepping at every pose. A measure: it fails only where
// the worlds held still show no reflection either — the scene itself broken —, and prints the counts.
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
  noneAt: number[]
}
type Readings = { held: boolean[]; still: number; regimes: Record<string, Counts> }

test('a mirror resized while the camera moves: the images it laid none on and added no reflection to counted, moving and fast', async () => {
  const got = (await runPageProof(
    resolve(import.meta.dirname, 'mirrorResizePage.ts'),
    'mirrorResize',
  )) as unknown as Readings
  console.log('mirror-resize', JSON.stringify(got))
  assert.deepEqual(got.held, [true, true], 'both worlds hold')
  assert.ok(
    got.still > 0,
    'held still, the mirror adds the pillar’s reflection: the scene shows what is counted',
  )
})
