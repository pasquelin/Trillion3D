// #1867, the deformation of the run-time trees in the scene trace's table (`sceneTraceResources.ts`): after the corners' cutout
// coordinates, a word for each record that names its part, then each part — its counts and its corners —, the parameters saying where
// it begins (`deformWord`), with no storage binding added. Mutants, each red: the table not uploaded, a record's word left zero or
// pointing past its part, the parameter left at zero, the actors' words not moved past it, a scene with no deformation changed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MESH, TREE } from './sceneTracePoses.fixture.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { words } from '../../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { rayTracingTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { DEFORMATION_HEAD_WORDS } from '../../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { withRuntimeTrees } from '../../../../../sdk-core/src/lighting/rayTracingRuntime.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import { ensureSceneTrace, sceneTraceWords } from './sceneTraceResources.ts'
import { SCENE_TRACE_PARAMS } from './sceneTraceWgsl.ts'
import { poseWordsOf } from './sceneTracePoseLayout.ts'
import { CULLING, ensureTrace, fileOf, testHold } from './sceneTraceTable.fixture.ts'

/** Two triangles, the first two vertices skinned by joints 3 and 5, the others by joint 1, and lifted by one morph target. */
const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]
const indices = [0, 1, 2, 1, 3, 2]
const deformation = {
  influences: 2,
  joints: new Float32Array([3, 5, 3, 5, 1, 0, 1, 0]),
  weights: new Float32Array([0.25, 0.75, 0.5, 0.5, 1, 0, 1, 0]),
  targets: [{ positions: new Float32Array(12).fill(0.5), normals: new Float32Array(12) }],
}
const deformed = rayTracingTreeOf(positions, indices, undefined, deformation)!
const rigid = rayTracingTreeOf(positions, indices)!

/** The scene of the run-time trees alone: a rigid one, then the deformed one (records 0 and 1). */
const sceneOf = (): RayTracing =>
  withRuntimeTrees(undefined, [
    { mesh: 10, primitive: 0, flags: 0, tree: rigid },
    { mesh: 11, primitive: 0, flags: 0, tree: deformed },
  ])!

const VIEW = {
  eye: [0, 0, 0],
  treeRoot: 0,
  maxIterations: 1,
  skipBackFaceDistance: 0,
  skipTwoSidedDistance: 0,
  skipsTranslucentSections: true,
  excludesSky: false,
  culling: CULLING,
} as const

test("a deformed run-time tree's corners are a part of the scene's deformation table, its record's word naming it", () => {
  const scene = sceneOf()
  const table = scene.deformations!
  const records = scene.records.length / 16
  assert.equal(records, 2)
  assert.deepEqual([...table.subarray(0, records)], [0, records], 'the rigid record names none')
  const at = table[1]
  const own = deformed.deformation!
  assert.deepEqual(
    [...table.subarray(at, at + DEFORMATION_HEAD_WORDS)],
    [2, 1, own.verticesAt, own.movesAt, own.vertices],
  )
  assert.deepEqual([...table.subarray(at + DEFORMATION_HEAD_WORDS)], [...own.words])
  assert.equal(own.verticesAt, 6, 'a word a corner')
  assert.equal(
    withRuntimeTrees(undefined, [{ mesh: 10, primitive: 0, flags: 0, tree: rigid }])!.deformations,
    undefined,
    'no tree deforms: no table',
  )
})

test('the scene trace holds the deformation table after the cutout coordinates, the parameters naming where it begins', (t) => {
  const hold = testHold(t)
  const { device } = fakeDevice()
  const scene = sceneOf()
  const trace = ensureTrace(hold, undefined, device, scene, 2).sceneTrace!
  trace.writeParams(VIEW)
  const P = SCENE_TRACE_PARAMS.at
  const params = words((trace.params as unknown as { data: Uint8Array }).data)
  const table = words((trace.table as unknown as { data: Uint8Array }).data)
  const from = params[P.deformWord]
  assert.equal(from, scene.records.length + scene.corners.length + scene.maskCorners.length)
  const length = scene.deformations!.length
  assert.deepEqual([...table.slice(from, from + length)], [...scene.deformations!])
  assert.equal(params[P.actorWord], from + length, 'the actors’ words follow it')
  assert.equal(
    sceneTraceWords(scene, 2).table,
    sceneTraceWords({ ...scene, deformations: undefined }, 2).table + length,
    'it weighs its words, no more',
  )
})

test('a scene with no deformation keeps its table, its parameters saying none deforms', (t) => {
  const hold = testHold(t)
  const { device } = fakeDevice()
  const trace = ensureTrace(hold, undefined, device, fileOf(), 2).sceneTrace!
  trace.writeParams(VIEW)
  const params = words((trace.params as unknown as { data: Uint8Array }).data)
  assert.equal(params[SCENE_TRACE_PARAMS.at.deformWord], NO_INDEX)
  assert.equal(
    params[SCENE_TRACE_PARAMS.at.actorWord],
    4,
    'the actors’ words right after the records, as before',
  )
})

// #1867, the poses: a trace asked with room for the deformed placements' poses holds it last, after the copy words, the parameters
// naming where (`poseWord`); one asked with none holds none and says so. Mutants: the room left out of the key (a trace kept too
// small), the parameter left at zero, the poses written over the materials.
test('a trace with room for poses holds them last, two words for each placement then the poses, its parameters naming where', (t) => {
  const hold = testHold(t)
  const { device } = fakeDevice()
  const file = fileOf()
  const bare = ensureTrace(hold, undefined, device, file, 2).sceneTrace!
  const trace = ensureSceneTrace(bare, device, file, 2, undefined, hold, false, 20).sceneTrace!
  assert.notEqual(trace, bare, 'room for poses is another trace')
  assert.equal(trace.shape.poses, 32, 'its room a power of two')
  const end = sceneTraceWords(file, 2).table
  assert.equal(sceneTraceWords(file, 2, undefined, 20).table, end + 2 * 2 + 32)
  trace.writeParams(VIEW)
  const P = SCENE_TRACE_PARAMS.at
  const params = words((trace.params as unknown as { data: Uint8Array }).data)
  assert.equal(params[P.poseWord], end)
  const source = {
    trackOf: () => undefined,
    markOf: () => undefined,
    poseWords: (rank: number) => (rank === 1 ? poseWordsOf(0, 0) : 0),
    writePose: (
      _rank: number,
      _deforms: boolean,
      out: Uint32Array,
      _floats: Float32Array,
      o: number,
    ) => (out.set([0, 0, 0], o), -1),
  }
  // Its posed mesh ends with the room: a box, and three floats a vertex.
  trace.writePoses([{ rayTracing: TREE }, { rayTracing: TREE }], [0, 1], source)
  const table = words((trace.table as unknown as { data: Uint8Array }).data)
  assert.deepEqual([...table.slice(end, end + 4 + 4)], [0, 4, 0, 0, 0, 0, 0, 4 + 32 - MESH])
  // The pass that poses the meshes: this image's encoder and this trace's own buffers. Mutant, red: never run.
  const encoder = device.createCommandEncoder(),
    posed: unknown[][] = []
  const pose = (
    on: unknown,
    { table: into }: { table: unknown },
    list: readonly { rank: number }[],
  ) => void posed.push([on === encoder, into === trace.table, list.map(({ rank }) => rank)])
  trace.copyPoses(encoder, undefined, pose)
  trace.copyPoses(encoder, undefined, pose)
  assert.deepEqual(posed, [[true, true, [1]]], 'once, the pose that is new')
  bare.writeParams(VIEW)
  const none = words((bare.params as unknown as { data: Uint8Array }).data)
  assert.equal(none[P.poseWord], NO_INDEX, 'no room, no poses')
})
