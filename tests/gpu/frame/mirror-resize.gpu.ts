// A mirror whose render size changes while the camera moves (`mirrorResizePage.ts`): how many images show no
// reflection, moving slowly and very fast, the render scale stepping at every pose. A measure: it fails only where the
// world held still shows no reflection either — the scene itself broken —, and prints the counts.
//
//   node bench/dawn/proofs.ts tests/gpu/frame/mirror-resize.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageProof } from '../../kit/device/enginePageProof.ts'

type Counts = { images: number; none: number; noneAt: number[] }
type Readings = { held: boolean; still: number; regimes: Record<string, Counts> }

test('a mirror resized while the camera moves: the images with no reflection counted, moving and fast', async () => {
  const got = (await runPageProof(
    resolve(import.meta.dirname, 'mirrorResizePage.ts'),
    'mirrorResize',
  )) as unknown as Readings
  console.log('mirror-resize', JSON.stringify(got))
  assert.ok(got.held, 'the world holds')
  assert.ok(got.still > 0, 'held still, the pillar is reflected: the scene shows what is counted')
})
