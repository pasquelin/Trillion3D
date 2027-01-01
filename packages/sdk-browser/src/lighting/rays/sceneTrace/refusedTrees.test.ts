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

// #1867: the meshes that deform were left out for a binding's room alone. A memory budget nearly full refused the whole trace: no ray in the scene.
// Red before: no trace, whatever the image.
test('a memory budget nearly full leaves the deformed meshes out together, never the rays; they come back with the room', (t) => {
  const roots = [root(1, deformed()), root(2, deformed()), root(3, tree), root(4, deformed())]
  const { budget, said, meshes, tracerOf } = sessionOf(roots, 110_000)
  const tracer = tracerOf(t)
  assert.equal(tracer.image(), undefined, 'the rays stand at the first image')
  assert.deepEqual([meshes(), said], [[3], [{ kept: 1, asked: 4 }]], 'the rigid one alone')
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
test('a scene of deformed meshes alone, which do not fit, has its rays as soon as the budget holds them', (t) => {
  const { budget, meshes, tracerOf } = sessionOf([root(1, deformed()), root(2, deformed())], 20_000)
  const tracer = tracerOf(t)
  for (let k = 0; k < 3; k++) assert.match(tracer.image()!, /memory budget/)
  budget.bytes = 110_000
  assert.equal(tracer.image(), undefined)
  assert.deepEqual(meshes(), [1, 2])
})

// Review of #1879, 2. Red before: the trace made anew at each image, its room read on the scene before the budget's choice.
test('meshes left out by the table and by the budget both are chosen once', (t) => {
  const roots = [root(9, tree), ...[1, 2, 3, 4, 5, 6, 7].map((mesh) => root(mesh, deformed()))]
  const { said, meshes, tracerOf } = sessionOf(roots, 110_000, 250_000)
  const tracer = tracerOf(t)
  tracer.image()
  const { held } = tracer,
    told = said.length
  for (let k = 0; k < 4; k++) tracer.image()
  assert.deepEqual([tracer.held === held, said.length, meshes()], [true, told, [9]])
})

// Review of #1879, 3 and 6. Red before: the tracer refused alone could ask them back, and two tracers undid each other's choice.
test('two tracers of one scene settle on one choice; once one stops, the other meets every mesh again', (t) => {
  const roots = [root(1, deformed()), root(2, deformed()), root(3, tree)]
  const { said, meshes, tracerOf } = sessionOf(roots, 150_000)
  const atlas = tracerOf(t),
    tracer = tracerOf(t)
  atlas.image()
  assert.deepEqual(meshes(), [1, 2, 3])
  for (let k = 0; k < 3; k++)
    assert.deepEqual([atlas.image(), tracer.image()], [undefined, undefined])
  const settled = [atlas.held, tracer.held, said.length]
  assert.deepEqual(meshes(), [3])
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
  assert.deepEqual(poses?.ranks ?? [], [])
})

// Reviews of #1879: the room asked was counted apart from the scene, then with a margin of the whole scene, so that a large one never met its meshes again. Red
// before: at the first version the record, the head and the corners uncounted; at the second the margin of the rigid meshes.
test('the deformed meshes are met again once free bytes cover theirs, whatever the scene beside them', (t) => {
  const corners = new Uint32Array(3 * RAY_TRACING_CORNER_WORDS)
  const file = { ...fileOf(), corners, nodes: new Uint32Array(400_000) }
  const roots = Array.from({ length: 32 }, (_, mesh) => root(mesh + 10, deformed(40)))
  /** What a session of these roots takes of its budget: the trace, and the stand-ins beside it. */
  const bytesOf = (placed: typeof roots) => {
    const { rt, ledger, tracerOf } = sessionOf(placed, 2 ** 30)
    Object.assign(rt.context, { rayTracing: { ...file } })
    const tracer = tracerOf(t)
    tracer.image()
    return 2 ** 30 - ledger.room
  }
  const rigid = bytesOf(roots.map((_, k) => ({ ...roots[k], rayTracing: undefined as never }))),
    theirs = bytesOf(roots) - rigid
  const { rt, budget, ledger, meshes, tracerOf } = sessionOf(roots, rigid)
  Object.assign(rt.context, { rayTracing: { ...file } })
  const tracer = tracerOf(t)
  const met = () => (assert.equal(tracer.image(), undefined), meshes().length - 1)
  assert.deepEqual([met(), ledger.room], [0, 0], 'the scene alone, to the byte')
  budget.bytes = rigid + theirs - 4
  assert.equal(met(), 0)
  budget.bytes = rigid + Math.ceil((theirs * 17) / 16)
  assert.deepEqual([met(), budget.bytes - ledger.room], [32, rigid + theirs])
})

// Third review of #1879. Red before: the bytes of the deformed meshes alone were asked where no trace stood, so each image joined every tree again and said so.
test('a scene refused without its deformed meshes too is not joined again at each image', (t) => {
  const { rt, budget, said, meshes, tracerOf } = sessionOf([root(10, deformed())], 800_000)
  Object.assign(rt.context, { rayTracing: { ...fileOf(), nodes: new Uint32Array(400_000) } })
  const tracer = tracerOf(t)
  assert.match(tracer.image()!, /memory budget/)
  const scene = rayTracingOf(rt)
  for (let k = 0; k < 4; k++) assert.match(tracer.image()!, /memory budget/)
  assert.deepEqual([rayTracingOf(rt) === scene, said.length], [true, 1])
  budget.bytes = 1_800_000
  assert.equal(tracer.image(), undefined)
  assert.deepEqual(meshes(), [3, 10], 'whole as soon as it fits')
})
