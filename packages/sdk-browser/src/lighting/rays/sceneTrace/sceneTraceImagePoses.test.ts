// Review #6 (#1867): an image's poses read the placements that may have one alone — the roots with a record of their own or playing a
// bank's track, of a run-time tree —, the list kept until the roots grow, are compacted or the records change, and their room measured
// once an image whatever the traces that read it (the surface lighting's fit, its trace, the path tracer's). Mutants, each red: every
// root walked for the poses; the list made again each image; the room measured again by each trace.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { SessionDeformation } from '../../../modules/deformation/engine.ts'
import { KIND_SKIN, RECORD_WORD } from '../../../modules/deformation/kit.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { admittedPoses, imagePoseRoom, posedRanks, roomedPoses } from './imagePoses.ts'
import { ensureSceneTrace, type SceneTrace } from './sceneTraceResources.ts'
import { fileOf, testHold } from './sceneTraceTable.fixture.ts'

/** A tree of no node and no triangle: its posed mesh takes no word. */
const NO_TREE = { nodes: new Uint32Array(0), triangles: new Uint32Array(0) }
/** The pass that poses the meshes, its kernels compiled. */
const traced = { ready: () => true }

/** `count` roots, those of `trees` placing a run-time tree, every read of a root's tree counted. */
function rootsOf(count: number, trees: readonly number[]) {
  const reads = { count: 0 }
  const roots = Array.from({ length: count }, (_, rank) => ({
    get rayTracing() {
      reads.count++
      return trees.includes(rank) ? NO_TREE : undefined
    },
  }))
  return { roots, reads }
}

/** A session's deformation whose roots `records` have a record of their own and `played` play a bank's track; none moves anything. */
function deformationOf(records: number[], played: number[]) {
  return {
    any: true,
    recordRanks: records,
    entryOf: () => -1,
    rests: () => 0,
    base: 0,
    frame: {
      block: new Float32Array(0),
      words: new Uint32Array(0),
      bases: new Uint32Array(0),
      reach: new Float64Array(0),
    },
    tracks: { playing: played.map((rank) => ({ rank })), named: () => undefined },
  } as unknown as SessionDeformation
}

test('the placements that may have a pose are read off the records and the banked roots, once while they hold', () => {
  const { roots, reads } = rootsOf(1000, [3, 7, 900])
  const layout = { selectionRoots: roots, ranksEpoch: 0 }
  const deformation = deformationOf([7, 3, 500], [900, 3])
  assert.deepEqual(posedRanks({ layout } as never, deformation), [3, 7, 900])
  assert.equal(reads.count, 5, 'the five roots named, not the thousand')
  posedRanks({ layout } as never, deformation)
  assert.equal(reads.count, 5, 'kept while nothing moved')
  roots.push(rootsOf(1, []).roots[0])
  posedRanks({ layout } as never, deformation)
  assert.equal(reads.count, 10, 'read again once the roots grew')
  layout.ranksEpoch++
  posedRanks({ layout } as never, deformation)
  assert.equal(reads.count, 15, 'and once they were compacted')
})

test('an image measures the room of its poses once, whatever the traces that read it', () => {
  const { roots, reads } = rootsOf(10, [1, 2])
  const deformation = deformationOf([1, 2], [])
  const rt = {
    gpu: { device: { limits: { maxStorageBufferBindingSize: 2 ** 27 } } },
    // Its file still read: no structure takes a part of the table.
    context: { rayTracingFile: 'read' },
    vis: { deformation, deformationCompute: { traced } },
    run: { frame: 1 },
    layout: { selectionRoots: roots, ranksEpoch: 0 },
  } as unknown as WebgpuPagesRuntime
  assert.equal(imagePoseRoom(rt), 0)
  const once = reads.count
  imagePoseRoom(rt)
  imagePoseRoom(rt)
  assert.equal(reads.count, once, 'the same image reads nothing again')
  ;(rt.run as { frame: number }).frame++
  imagePoseRoom(rt)
  assert.equal(reads.count, once + 2, 'the next image reads the two posed roots alone')
})

// Mutant, red: the poses admitted before the kernels that pose the meshes run, the rays then reading boxes nothing wrote; the kernels asked by a scene
// with no placement to pose.
test('the placements are met at rest until the pass that poses their meshes runs, asked by the first of them', () => {
  const { rt } = crowdOf()
  const landing = { asked: 0, landed: false }
  Object.assign(rt.vis, {
    deformationCompute: { traced: { ready: () => (landing.asked++, landing.landed) } },
  })
  assert.equal(imagePoseRoom(rt), 0, 'compiling')
  assert.equal(landing.asked, 1)
  landing.landed = true
  assert.ok(imagePoseRoom(rt) > 0, 'landed')
  Object.assign(rt.vis, { deformation: deformationOf([], []) })
  rt.run.frame++
  landing.asked = 0
  assert.equal(imagePoseRoom(rt), 0)
  assert.equal(landing.asked, 0, 'nothing deforms: nothing compiles')
})

test('the poses past the room of the table are the farthest from the eye, said once', () => {
  const said: unknown[] = []
  const at = (x: number) => ({
    rayTracing: { ...NO_TREE },
    world: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1] },
  })
  const rt = {
    gpu: { device: { limits: { maxStorageBufferBindingSize: 256 * 4 } } },
    context: { rayTracingFile: 'read' },
    vis: {},
    run: { frame: 1, gate: { cam: { eye: [0, 0, 0] } } },
    layout: { selectionRoots: [at(30), at(10), at(40), at(20)] },
    diag: { engineDiagnostic: (_code: string, _text: string, more: unknown) => said.push(more) },
  } as unknown as WebgpuPagesRuntime
  const source = {
    trackOf: () => undefined,
    markOf: () => undefined,
    poseWords: () => 100,
    writePose: () => -1,
  }
  assert.deepEqual(roomedPoses(rt, [0, 1, 2, 3], source), { ranks: [1, 3], room: 200 })
  assert.deepEqual(roomedPoses(rt, [0, 2], source), { ranks: [0, 2], room: 200 })
  roomedPoses(rt, [0, 1, 2, 3], source)
  assert.deepEqual(said, [{ posed: 2, asked: 4 }])
  // Each view chooses by its own eye, a capture as another view, and leaves the others' choice alone.
  const all = [0, 1, 2, 3]
  const main = rt.gpu
  const side = { ...main, viewKey: {} }
  const drawnAt = (frame: number, gpu: object, x: number) => {
    Object.assign(rt, { gpu })
    Object.assign(rt.run, { frame, gate: { cam: { eye: [x, 0, 0] } } })
    return roomedPoses(rt, all, source).ranks
  }
  assert.deepEqual(drawnAt(2, main, 0), [1, 3])
  assert.deepEqual(drawnAt(3, side, 50), [0, 2])
  assert.deepEqual(drawnAt(4, main, 0), [1, 3])
  // 30 m to the first left out: the eye may go 7.5 m, then the choice is made again at once, the image a camera stops on included.
  assert.deepEqual(drawnAt(5, main, -7), [1, 3])
  const { elements } = (rt.layout.selectionRoots as never as ReturnType<typeof at>[])[0].world
  elements[12] = 0
  assert.deepEqual(drawnAt(6, main, 7.4), [1, 3], 'as it was')
  assert.deepEqual(drawnAt(7, main, 7.6), [0, 1], 'the eye went too far')
  elements[12] = 100
  assert.deepEqual(drawnAt(66, main, 7.6), [0, 1])
  assert.deepEqual(drawnAt(67, main, 7.6), [1, 3], 'what moved is seen now and then')
})

// Review of #1874, #8 (#1867): a placement let go for good, or parked by a class move, kept its pose and its room. Red before: both listed.
test('a placement let go for good or parked has no pose; drawn again, it has', () => {
  const roots: { rayTracing: object; left?: true; retired?: boolean }[] = [0, 1, 2].map(() => ({
    rayTracing: { ...NO_TREE },
  }))
  const layout = { selectionRoots: roots, ranksEpoch: 0, rootsLeft: 0 }
  const deformation = Object.assign(deformationOf([0, 1], [2]), { rests: () => 0 })
  const ranks = () => posedRanks({ layout } as never, deformation)
  assert.deepEqual(ranks(), [0, 1, 2])
  roots[1].left = true
  layout.rootsLeft++
  assert.deepEqual(ranks(), [0, 2])
  roots[0].retired = true
  Object.assign(deformation, { rests: () => 1 })
  assert.deepEqual(ranks(), [2])
  roots[0].retired = false
  Object.assign(deformation, { rests: () => 2 })
  assert.deepEqual(ranks(), [0, 2])
})

/** Sixty-four placements some thousand words a pose, on a device whose memory budget is `budget`, and the trace each image makes of them. */
function crowdOf(t?: Parameters<typeof testHold>[0]) {
  const { device } = fakeDevice()
  const budget = { bytes: 0 }
  installGpuDeviceLedger(device, { limit: () => budget.bytes })
  const roots = Array.from({ length: 64 }, (_, rank) => ({
    rayTracing: { ...NO_TREE },
    world: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 64 - rank, 0, 0, 1] },
  }))
  const words = 1000
  const at = Uint32Array.from(roots, (_, rank) => 1 + rank * words)
  const block = new Float32Array(64 * words + 1)
  const head = new Uint32Array(block.buffer)
  // Each record skinned by eighty joints (`RECORD_WORD`): some thousand words a pose.
  for (const first of at) head.set([KIND_SKIN, 0], first - 1 + RECORD_WORD.kinds)
  for (const first of at) head[first - 1 + RECORD_WORD.joints] = 80
  const deformation = Object.assign(
    deformationOf(
      roots.map((_, rank) => rank),
      [],
    ),
    { rests: () => 0, entryOf: (rank: number) => rank },
  )
  Object.assign(deformation.frame, { block, words: head, bases: at, marks: new Float64Array(64) })
  for (const root of roots)
    Object.assign(root.rayTracing, {
      deformation: { vertices: 0 },
    })
  const rt = {
    gpu: { device },
    context: { rayTracingFile: 'read' },
    vis: { deformation, deformationCompute: { traced }, drawsCopies: false },
    run: { frame: 1, gate: { cam: { eye: [0, 0, 0] } } },
    layout: { selectionRoots: roots, ranksEpoch: 0, rootsLeft: 0 },
    diag: { engineDiagnostic: () => {} },
  } as unknown as WebgpuPagesRuntime
  const file = fileOf()
  const traceOf = (held?: SceneTrace) => {
    const poses = admittedPoses(rt, held, device, file)!
    const { sceneTrace } = ensureSceneTrace(
      held,
      device,
      file,
      roots.length,
      undefined,
      testHold(t!),
      rt.vis.drawsCopies,
      poses.room,
    )
    return { poses, sceneTrace }
  }
  return { rt, words, budget, traceOf }
}

// Review of #1874, #6 (#1867): the poses' room was asked of the binding alone, so a crowd whose poses the memory budget had no room for had
// the whole trace refused: no ray in the scene. As many as the budget leaves, the nearest first; none, and the trace stands all the same.
// Red before: the trace refused.
test('a crowd whose poses the memory budget has no room for keeps the rays: the nearest are posed', (t) => {
  const { rt, words, budget, traceOf } = crowdOf(t)
  assert.ok(imagePoseRoom(rt) > 32 * words, 'the crowd asks some 64 000 words')
  budget.bytes = 100_000
  const few = traceOf()
  assert.ok(few.sceneTrace, 'the rays stand')
  assert.ok(few.poses.ranks.length > 0 && few.poses.ranks.length < 32)
  assert.equal(few.poses.ranks.at(-1), 63, 'the nearest to the eye among them')
  few.sceneTrace.dispose()
})

// Second review of #1874, D (#1867): the poses kept their room whatever else the table was asked, so the first image that drew copies had
// the whole trace refused. Red before: refused.
test('a table its poses fill makes room for the copies that come: fewer poses, never no rays', (t) => {
  const { rt, budget, traceOf } = crowdOf(t)
  budget.bytes = 2 ** 30
  const full = traceOf().sceneTrace!
  budget.bytes = full.bytes
  assert.equal(traceOf(full).sceneTrace, full, 'kept while nothing more is asked')
  Object.assign(rt.vis, { drawsCopies: true })
  const { poses, sceneTrace } = traceOf(full)
  assert.ok(sceneTrace, 'the rays stand')
  assert.ok(sceneTrace.shape.copies > 0 && poses.ranks.length > 0 && poses.ranks.length < 64)
  sceneTrace.dispose()
})
