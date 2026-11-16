// The strands' shadow over the surfaces as the shadow maps' projection calls it
// (`surfaceShadowLent.ts`): none, and nothing of the image read, while the strands' code is absent;
// their pass, which reads the image's strands, once the code loaded and lent it. Alone in its file:
// the lent call is held at the module's top, which a code loaded by another test would set.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { hairSurfaceShadow } from './surfaceShadowLent.ts'
import { loadHairCode } from './kit.fixture.ts'

test("the projection's call reaches the strands' pass only once their code lent it", async () => {
  // A runtime that counts the reads of its views' GPU group, and whose image holds no strands.
  let reads = 0
  const rt = {
    get gpu() {
      reads++
      return {}
    },
  } as unknown as WebgpuPagesRuntime
  const shadow = () =>
    hairSurfaceShadow(
      rt,
      {} as GPUDevice,
      {} as ComputeRun,
      {} as EngineCamera,
      ['sun'],
      {} as GPUTextureView,
    )
  assert.equal(shadow(), undefined)
  assert.equal(reads, 0, 'their code absent: nothing of the image read')
  await loadHairCode()
  assert.equal(shadow(), undefined, 'no strands in the image: no shadow')
  assert.equal(reads, 1, "their pass read the image's strands")
})
