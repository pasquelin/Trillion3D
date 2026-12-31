// The copy of the scene's depth (`holdDepthCopy`): made by the first image that copies the scene, held a pause after the last, and
// given back then; the water gone from the plan, it goes with the other targets (`followWater`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { waterSession } from './waterSession.fixture.ts'
import { IDLE_KEEP_IMAGES } from '../../gpu/core/idleKeep.ts'
import { destroyRetired, retire } from '../../gpu/core/frameRetire.ts'
import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'
import { frameSizeOf, type FrameSize } from '../../frame/backend/state/renderScale.ts'
import { fundFrameTargets } from '../../frame/prepare/targetFunding.ts'
import { waterBytes } from './waterBytes.ts'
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

test("the copy of the scene's depth is told while no image holds it: a pond's camera may come to make it", async () => {
  const session = waterSession()
  try {
    await session.backend.prepare()
    await session.draw(3)
    const { rt } = session,
      [width, height] = rt.gpu.allocatedSize,
      targets = rt.blendState.waterTargets!,
      open = () => openWaterFrame(rt, rt.gpu.device!, {} as GPUCommandEncoder)!
    assert.equal(targets.sceneDepth, undefined)
    const told = waterBytes(rt, width, height)
    // A camera beside the pond, level with it: its rectangle stays small, and the scene is copied.
    ;(waterViewOf(rt) as WaterView).intersection = 'possibly'
    assert.equal(open().tiled, false)
    assert.ok(targets.sceneDepth)
    assert.equal(waterBytes(rt, width, height), told, 'told before the image that makes it')
  } finally {
    await session.close()
  }
})

test("the pools' funding keeps the room of the copy of the scene's depth until an image makes it", async () => {
  const asked: number[] = []
  const session = waterSession({}, true, undefined, {
    admitGpuMemory: ({ frameTargets }) => {
      asked.push(frameTargets)
      const { setup } = session.rt
      return {
        geometryPoolBytes: setup.geometryPool.budgetBytes,
        texturePoolBytes: setup.texturePoolBudget,
      } as never
    },
  })
  try {
    await session.backend.prepare()
    await session.draw(3)
    const { rt } = session,
      targets = rt.blendState.waterTargets!,
      size = frameSizeOf(rt, {} as FrameSize)
    const funded = () => (void fundFrameTargets(rt, size, 0, true), asked.at(-1)!)
    assert.equal(targets.sceneDepth, undefined)
    const before = funded(),
      held = gpuDeviceLedgerOf(rt.gpu.device)!.bytes
    ;(waterViewOf(rt) as WaterView).intersection = 'possibly'
    openWaterFrame(rt, rt.gpu.device!, {} as GPUCommandEncoder)
    const { width, height } = targets.sceneDepth!
    assert.equal(gpuDeviceLedgerOf(rt.gpu.device)!.bytes, held + width * height * 4)
    assert.equal(funded(), before, 'the image that made the copy asks nothing more')
    // Given back, its image still in flight: the ledger holds it, and it is counted once.
    retire(rt.gpu.device!, targets.sceneDepth!)
    targets.sceneDepth = undefined
    assert.equal(funded(), before, 'nor the one that gives it back')
    destroyRetired(rt.gpu.device!)
    assert.equal(gpuDeviceLedgerOf(rt.gpu.device)!.bytes, held)
    assert.equal(funded(), before, 'nor its end')
  } finally {
    await session.close()
  }
})
