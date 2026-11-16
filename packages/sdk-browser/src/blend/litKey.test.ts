// The program the frame's entry swaps in for the translucent layers (`askBlendReach`), and the one a layer joining the pass is prepared on
// (`prepareBlendGrowth`), are the program the layers are drawn with (`litBlendPipelines` on the opaque resolve's key, `directLightResources`):
// all of them read that key (`pickKeyOf`), which keeps the code of a reflection capture made, an ambient cubemap set or a channel the roots
// are in — cuts the translucent programs' own key (`keyFor('blend')`) leaves out. A program swapped in on that other key serves no frame of
// the draw's: its landing would leave a still view's glass lit without the new light's code.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from '../frame/backend/drawnQuad.fixture.ts'
import { quadScene } from '../frame/backend/testScenes.fixture.ts'
import { directLightResources } from '../frame/prepare/contractLight.ts'
import { heldReflectionCaptures } from '../frame/render/reflectionCaptureState.ts'
import type { ReflectionCaptures } from '../modules/reflectionCaptures/capture.ts'
import { cutsIn, withoutContactSet, type ContractKey } from '../lighting/deferred/contractCuts.ts'
import { askBlendReach } from './askReach.ts'
import { prepareBlendGrowth } from './growth.ts'
import { createBlendCopyRecord } from '../geometry/cluster/blendCopyRecord.ts'
import { IDENTITY_WORLD } from '../session/host/matrixElements.ts'

/** The blend-only quad: one translucent layer (as `oitProjectSwitch.test.ts` makes it). */
function paneScene() {
  const scene = quadScene()
  scene.metadata.primitives[0].pass = 'clustered-blend'
  scene.material.transparent = true
  scene.material.opacity = 0.5
  return scene
}

/** The set of cuts a program of `key` is picked on by the layers' programs (`createForwardVariants`). */
const setOf = (key: Partial<ContractKey>, lobed: boolean) => withoutContactSet(cutsIn(key, lobed))
/** The bit of the capture's cut, read off the cuts (lobed: no lobe bit beside it). */
const CAPTURELESS = cutsIn({ captureless: true }, true)

test('a reflection capture made: the program the entry swaps in, and the one a joining layer is prepared on, are the program the layers are drawn with', async () => {
  const { rt } = await drawnQuad({}, paneScene())
  assert.equal(rt.blendState.blendGpu.length, 1, 'one translucent layer')
  rt.lights.store.setView('lit')
  heldReflectionCaptures.set(rt, { made: 1 } as unknown as ReflectionCaptures)
  const programs = rt.vis.blendPipelines!
  const asked = { swapped: [] as number[], awaited: [] as number[], lit: [] as number[] }
  const { litSwapped, litAwaited, lit } = programs
  programs.litSwapped = (key, lobed) => (
    asked.swapped.push(setOf(key, lobed)),
    litSwapped(key, lobed)
  )
  programs.litAwaited = (key, lobed) => (
    asked.awaited.push(setOf(key, lobed)),
    litAwaited(key, lobed)
  )
  programs.lit = (key, lobed) => (asked.lit.push(setOf(key, lobed)), lit(key, lobed))
  askBlendReach(rt)
  // A layer of the pane's own surface joins the pass: its programs are prepared before it does.
  const copy = createBlendCopyRecord(
    undefined,
    0,
    IDENTITY_WORLD,
    rt.blendState.blendGpu[0]!.surface,
  )
  await prepareBlendGrowth(rt, rt.gpu.device!, [copy], [])
  const drawn = setOf(directLightResources(rt), rt.blendState.lobed)
  assert.equal(drawn & CAPTURELESS, 0, 'the layers are drawn on a key that reads the capture')
  assert.deepEqual(
    asked,
    { swapped: [drawn], awaited: [drawn], lit: [drawn] },
    'one key: the entry’s swap, the joining layer’s and the draw’s',
  )
})
