// The deformed meshes a memory budget nearly full has no room for (`refusedTrees.ts`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { RAY_TRACING_CORNER_WORDS } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import { rayTracingTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { admittedPoses } from './imagePoses.ts'
import { rayTracingOf } from './runtimeRays.ts'
import { imageSceneTrace } from './sceneTraceImage.ts'
import { fileOf, testHold } from './sceneTraceTable.fixture.ts'
import type { SceneTrace } from './sceneTraceResources.ts'

const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
/** A tree whose deformation takes `words` words. */
const deformed = (words = 10_000) => ({
  ...tree,
  deformation: {
    ...{ influences: 1, targets: 0, verticesAt: 0, movesAt: 0, vertices: 0 },
    words: new Uint32Array(words),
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

/** A session of `roots` on a device whose buffers bind `limit` bytes, the bytes its memory budget holds, what it said, and its tracers. */
function sessionOf(roots: ReturnType<typeof root>[], bytes: number, limit = 2 ** 30) {
  const { device } = fakeDevice()
  Object.assign(device, { limits: { ...device.limits, maxStorageBufferBindingSize: limit } })
  const budget = { bytes },
    said: unknown[] = []
  const ledger = installGpuDeviceLedger(device, { limit: () => budget.bytes })
  const rt = {
    context: {},
    layout: { selectionRoots: roots, ranksEpoch: 0 },
    gpu: { device },
    run: { frame: 1 },
    vis: {},
    diag: { engineDiagnostic: (_code: string, _text: string, more: unknown) => said.push(more) },
  } as unknown as WebgpuPagesRuntime
  const eye = { settings: {}, eye: [0, 0, 0], direction: [0, 0, -1], treeRoot: 0 }
  /** A tracer with a trace of its own, as the surface atlas's lighting or the path tracer. */
  const tracerOf = (t: TestContext) => {
    const hold = testHold(t)
    const own = {
      held: undefined as SceneTrace | undefined,
      image() {
        rt.run.frame++
        const made = imageSceneTrace(own.held, rt, device, rayTracingOf(rt)!, hold, eye as never)
        own.held = made.sceneTrace
        return made.why
      },
      stop() {
        own.held?.dispose()
        own.held = undefined
      },
    }
    t.after(own.stop)
    return own
  }
  const meshes = () => [...rayTracingOf(rt)!.byPrimitive.keys()]
  return { rt, budget, said, ledger, tracerOf, meshes }
}

// #1867: the meshes that deform were left out one by one for a binding's room alone. A memory budget nearly full refused the whole trace: no ray in the scene.
// Red before: no trace, whatever the image.
test('a memory budget nearly full leaves the last deformed meshes out, never the rays; they come back with the room', (t) => {
  const roots = [root(1, deformed()), root(2, deformed()), root(3, tree), root(4, deformed())]
  const { budget, said, meshes, tracerOf } = sessionOf(roots, 110_000)
  const tracer = tracerOf(t)
  assert.equal(tracer.image(), undefined, 'the rays stand at the first image')
  assert.deepEqual([meshes(), said], [[1, 2, 3], [{ kept: 3, asked: 4 }]], 'the last one left out')
  const first = tracer.held
  assert.equal(tracer.image(), undefined)
  assert.deepEqual([tracer.held === first, said.length], [true, 1], 'kept, said once')
  budget.bytes = 400_000
  assert.equal(tracer.image(), undefined)
  assert.deepEqual(meshes(), [1, 2, 3, 4], 'met again once the budget has the room')
  tracer.stop()
  // Not even one fits: the rigid mesh keeps its rays.
  budget.bytes = 20_000
  assert.equal(tracer.image(), undefined)
  assert.deepEqual(meshes(), [3])
})

// Review of #1879, 1. Red before: every mesh left out made a scene of none, which nothing asked again.
test('a scene of deformed meshes alone, none of which fits, has its rays as soon as the budget holds one', (t) => {
  const { budget, meshes, tracerOf } = sessionOf([root(1, deformed()), root(2, deformed())], 20_000)
  const tracer = tracerOf(t)
  for (let k = 0; k < 3; k++) assert.match(tracer.image()!, /memory budget/)
  budget.bytes = 60_000
  assert.equal(tracer.image(), undefined)
  assert.deepEqual(meshes(), [1])
})

// Review of #1879, 2. Red before: the trace made anew at each image, its room read on the scene before the budget's choice.
test('meshes left out by the table and by the budget both are chosen once', (t) => {
  const roots = Array.from({ length: 8 }, (_, mesh) => root(mesh, deformed()))
  const { said, tracerOf } = sessionOf(roots, 110_000, 250_000)
  const tracer = tracerOf(t)
  tracer.image()
  const { held } = tracer,
    told = said.length
  for (let k = 0; k < 4; k++) tracer.image()
  assert.deepEqual([tracer.held === held, said.length], [true, told])
})

// Review of #1879, 3 and 6. Red before: the tracer refused alone could ask them back, and two tracers undid each other's choice.
test('two tracers of one scene settle on one choice; once one stops, the other meets every mesh again', (t) => {
  const roots = [root(1, deformed()), root(2, deformed()), root(3, deformed())]
  const { said, meshes, tracerOf } = sessionOf(roots, 240_000)
  const atlas = tracerOf(t),
    tracer = tracerOf(t)
  atlas.image()
  assert.deepEqual(meshes(), [1, 2, 3])
  for (let k = 0; k < 3; k++)
    assert.deepEqual([atlas.image(), tracer.image()], [undefined, undefined])
  const settled = [atlas.held, tracer.held, said.length]
  assert.ok(meshes().length < 3)
  for (let k = 0; k < 6; k++)
    assert.deepEqual([atlas.image(), tracer.image()], [undefined, undefined])
  assert.deepEqual([atlas.held, tracer.held, said.length], settled, 'chosen once')
  tracer.stop()
  assert.equal(atlas.image(), undefined)
  assert.deepEqual(meshes(), [1, 2, 3])
})

// Review of #1879, 5. Red before: the poses read before the refusal served the trace made again in the same image, one of a mesh with no record in its table.
test('a mesh left out within an image has no pose in it', (t) => {
  const roots = [root(1, deformed()), root(2, deformed()), root(3, tree), root(4, deformed())]
  const { rt, tracerOf } = sessionOf(roots, 110_000)
  const deformation = {
    ...{ any: true, recordRanks: [0, 1, 3], entryOf: () => -1, rests: () => 0, base: 0 },
    frame: { block: new Float32Array(0), words: new Uint32Array(0), bases: new Uint32Array(0) },
    tracks: { playing: [], named: () => undefined },
  }
  Object.assign(rt.vis, { deformation, deformationCompute: { traced: { ready: () => true } } })
  const tracer = tracerOf(t)
  assert.equal(tracer.image(), undefined)
  const poses = admittedPoses(rt, tracer.held, rt.gpu.device!, rayTracingOf(rt)!)
  assert.deepEqual(poses?.ranks, [0, 1])
})

// Review of #1879, 7. Red before: the record, the head and the corners of a mesh uncounted, more of them left out than the budget asks.
test('no more meshes are left out than the budget asks', (t) => {
  const roots = Array.from({ length: 64 }, (_, mesh) => root(mesh, deformed(40)))
  const { rt, budget, meshes, tracerOf } = sessionOf(roots, 2 ** 30)
  Object.assign(rt.context, {
    rayTracing: { ...fileOf(), corners: new Uint32Array(3 * RAY_TRACING_CORNER_WORDS) },
  })
  const tracer = tracerOf(t)
  tracer.image()
  const whole = tracer.held!.bytes
  tracer.stop()
  const atOnce = sessionOf(roots.slice(0, 32), 2 ** 30)
  Object.assign(atOnce.rt.context, rt.context)
  const half = atOnce.tracerOf(t)
  half.image()
  const mesh = (whole - half.held!.bytes) / 32
  budget.bytes = Math.round(whole - 10 * mesh)
  roots.push(root(64, tree))
  tracer.image()
  const left = budget.bytes - (tracer.held!.bytes * 17) / 16
  assert.ok(
    left >= 0 && left < 2 * mesh,
    `${left} bytes free, ${mesh} a mesh, ${meshes().length} kept`,
  )
})
