// No table of the water holds an object that left the scene: the test of the camera against the water bodies, the floor cast
// under them and the ranks of the exclusion volumes let each go, though no water is ever read again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { refreshBlendScene } from '../../blend/sceneRefresh.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { waterExclusionVolumes } from './waterExclusions.ts'
import { floorOf } from './waterFloor.ts'
import { classifyWaterView } from './waterView.ts'

type Body = Parameters<typeof classifyWaterView>[1][number]
const BOX = Float64Array.of(-100, 0, -100, 100, 10, 100)
const EYE = [0, 9, 0]

/** A flat sea ten metres high, carried by a node of its own. */
const sea = () => ({ bounds: BOX, drawSource: { node: new Object3D() } }) as unknown as Body
const nodeOf = (body: Body) => (body.drawSource as unknown as { node: Object3D }).node

/** Whether what `use` let go is collected. */
const goes = (use: () => object) => {
  const gone = new WeakRef(use())
  return collectUntil(() => !gone.deref(), 10)
}

test('the bodies the camera was tested against', async () => {
  const tested = goes(() => {
    const body = sea(),
      found = classifyWaterView({ intersection: 'outside', depth: -1 }, [body], EYE, 0.1, 1, 0.1)
    assert.equal(found.depth, 1, 'the camera was in it')
    return nodeOf(body)
  })
  assert.ok(await tested)
})

/** A session with no device whose scene holds `items`, water all. */
const sessionOf = (items: readonly Body[]) =>
  ({
    context: {},
    gpu: {},
    vis: {},
    run: { frame: 1 },
    layout: { selectionRoots: [] },
    blendState: { blendGpu: items, waterItems: [...items], waterRanks: [0], planPass: 1 },
  }) as unknown as WebgpuPagesRuntime

test('the body whose floor was asked, and what the ray passed through', async () => {
  const asked = goes(() => {
    const body = sea()
    floorOf(sessionOf([body]))(nodeOf(body), BOX, 10, EYE)
    return nodeOf(body)
  })
  assert.ok(await asked)
})

test('the last item of the scene: the ranks its node carried go with the plan', async () => {
  const rt = sessionOf([])
  const left = goes(() => {
    const body = sea()
    Object.assign(rt.blendState, { waterItems: [body], waterRanks: [0] })
    assert.equal(waterExclusionVolumes(rt).rankOf(nodeOf(body))[0], 0)
    refreshBlendScene(rt, fakeDevice().device as unknown as GPUDevice)
    rt.run.frame++
    waterExclusionVolumes(rt)
    return nodeOf(body)
  })
  assert.ok(await left)
  assert.ok(rt, 'the session lives on')
})
