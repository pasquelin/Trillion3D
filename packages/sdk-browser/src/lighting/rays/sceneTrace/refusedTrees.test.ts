// The deformed meshes a memory budget nearly full has no room for (`refusedTrees.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { rayTracingTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { rayTracingOf } from './runtimeRays.ts'
import { imageSceneTrace } from './sceneTraceImage.ts'
import { testHold } from './sceneTraceTable.fixture.ts'
import type { SceneTrace } from './sceneTraceResources.ts'

const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
/** A tree whose deformation takes 40 000 bytes. */
const deformed = () => ({
  ...tree,
  deformation: {
    ...{ influences: 1, targets: 0, verticesAt: 0, movesAt: 0, vertices: 0 },
    words: new Uint32Array(10_000),
  },
})
const surface = {
  ...{ side: 'front', alphaTest: 0, transparent: false, version: 0, metalness: 0, roughness: 1 },
  ...{ opacity: 1, baseColor: [1, 1, 1], emissive: [0, 0, 0] },
}
const root = (mesh: number, rayTracing: typeof tree) => ({
  ...{ mesh, primitive: 0, rayTracing },
  worn: { surface },
})

// #1867: the meshes that deform were left out one by one for a binding's room alone. A memory budget nearly full refused the whole trace: no ray in the scene.
// Red before: no trace, whatever the image.
test('a memory budget nearly full leaves the last deformed meshes out, never the rays; they come back with the room', (t) => {
  const { device } = fakeDevice()
  const budget = { bytes: 110_000 }
  installGpuDeviceLedger(device, { limit: () => budget.bytes })
  const said: unknown[] = []
  const roots = [root(1, deformed()), root(2, deformed()), root(3, tree), root(4, deformed())]
  const rt = {
    context: {},
    layout: { selectionRoots: roots, ranksEpoch: 0 },
    gpu: { device },
    run: { frame: 1 },
    vis: {},
    diag: { engineDiagnostic: (_code: string, _text: string, more: unknown) => said.push(more) },
  } as unknown as WebgpuPagesRuntime
  const hold = testHold(t)
  const eye = { settings: {}, eye: [0, 0, 0], direction: [0, 0, -1], treeRoot: 0 }
  let held: SceneTrace | undefined
  const image = () => {
    rt.run.frame++
    const made = imageSceneTrace(held, rt, device, rayTracingOf(rt)!, hold, eye as never)
    held = made.sceneTrace
    return made.why
  }
  const meshes = () => [...rayTracingOf(rt)!.byPrimitive.keys()]
  assert.equal(image(), undefined, 'the rays stand at the first image')
  assert.deepEqual([meshes(), said], [[1, 2, 3], [{ kept: 3, asked: 4 }]], 'the last one left out')
  const first = held
  assert.equal(image(), undefined)
  assert.deepEqual([held === first, said.length], [true, 1], 'kept, said once')
  budget.bytes = 400_000
  image()
  assert.equal(image(), undefined)
  assert.deepEqual(meshes(), [1, 2, 3, 4], 'met again once the budget has the room')
  held!.dispose()
  held = undefined
  // Not even one fits: the rigid mesh keeps its rays.
  budget.bytes = 20_000
  assert.equal(image(), undefined)
  assert.deepEqual(meshes(), [3])
  held!.dispose()
})
