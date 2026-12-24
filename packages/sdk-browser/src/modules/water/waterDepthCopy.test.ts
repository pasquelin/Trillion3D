// The copy of the scene's depth (`holdDepthCopy`): made by the first image that copies the scene, held a pause after the last, and
// given back then, whether the water is still drawn or left the plan (`settleDepthCopy`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { waterSession } from './waterSession.fixture.ts'
import { IDLE_KEEP_IMAGES } from '../../gpu/core/idleKeep.ts'
import type { DirectLightResources } from '../../lighting/deferred/program.ts'
import { passSlot } from './passes/waterCode.ts'
import { openWaterFrame } from './passes/waterFrame.ts'
import { waterViewOf, type WaterView } from './waterView.ts'

test("the copy of the scene's depth is made once for a hundred crossings of the surface, and given back a pause after the last copy", async () => {
  const session = waterSession()
  try {
    await session.backend.prepare()
    await session.draw(3)
    const { rt, gpu } = session,
      device = rt.gpu.device!,
      own = rt.gpu.hdrView!,
      other = rt.gpu.hdrTexture!.createView()
    const copies = () =>
      gpu.textures.filter(({ label }) => label === 'Trillion3D water scene depth')
    /** Two images over the two colour targets by turns, the camera crossing the surface or not. */
    const images = (crossing: boolean) => {
      for (const hdr of [own, other]) {
        rt.run.frame++
        if (crossing) (waterViewOf(rt) as WaterView).intersection = 'possibly'
        rt.gpu.hdrView = hdr
        const { tiled, targets, scene } = openWaterFrame(rt, device, {} as GPUCommandEncoder)!
        assert.equal(tiled, !crossing)
        assert.equal(scene.tiled, tiled)
        if (!tiled) assert.ok(targets.sceneDepth)
      }
      rt.gpu.hdrView = own
    }
    images(false)
    assert.equal(copies().length, 0, 'none where the scene is never copied')
    images(true)
    images(false)
    let made = 0
    const group = device.createBindGroup.bind(device)
    device.createBindGroup = (asked) => (made++, group(asked))
    for (let crossing = 0; crossing < 100; crossing++) images(crossing % 2 === 0)
    assert.equal(copies().length, 1, 'one for all of them')
    assert.equal(made, 0, 'and no group made again')
    const targets = rt.blendState.waterTargets!,
      copiedAt = rt.run.frame - 2
    images(false)
    rt.run.frame = copiedAt + IDLE_KEEP_IMAGES - 3
    images(false)
    assert.ok(targets.sceneDepth, 'held for the pause')
    images(false)
    assert.equal(targets.sceneDepth, undefined, 'then given back')
    assert.equal(targets.sceneAside, undefined, 'with the groups that name it')
    await session.draw(2)
    assert.ok(copies().every((copy) => gpu.destroyed.includes(copy as never)))
    images(true)
    assert.equal(copies().length, 2, 'made again by the next copy')
  } finally {
    await session.close()
  }
})

test("the copy of the scene's depth is given back a pause after the water left the plan", async () => {
  const session = waterSession({ thinWaterTiledSceneColorCopy: false })
  try {
    await session.backend.prepare()
    await session.draw(3)
    const { rt } = session,
      targets = rt.blendState.waterTargets!
    const copy = targets.sceneDepth!
    assert.ok(copy)
    const image = (frame: number) => {
      rt.run.frame = frame
      passSlot.resources!(rt, {} as DirectLightResources, true)
    }
    const { copiedAt } = targets
    image(copiedAt + IDLE_KEEP_IMAGES)
    assert.equal(targets.sceneDepth, copy, 'the water in the plan, its own images say')
    ;(rt.blendState.waterItems as unknown[]).length = 0
    image(copiedAt + IDLE_KEEP_IMAGES - 1)
    assert.equal(targets.sceneDepth, copy, 'held for the pause')
    image(copiedAt + IDLE_KEEP_IMAGES)
    assert.equal(targets.sceneDepth, undefined, 'then given back')
    assert.equal(targets.scene ?? targets.sceneBefore ?? targets.sceneAside, undefined)
    image(copiedAt + IDLE_KEEP_IMAGES + 1)
    await session.draw(2)
    assert.equal(session.gpu.destroyed.filter((gone) => gone === (copy as never)).length, 1)
  } finally {
    await session.close()
  }
})
