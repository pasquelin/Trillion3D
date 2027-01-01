// What a ray meets of a mesh that deforms (#1867): the shipped `stEnter` run in JavaScript (`shaderRun`) over the words the scene trace's
// resources write for one placement of the mesh's run-time tree, posed as a test says — and how many triangles the walk tested.
import type { TestContext } from 'node:test'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { words } from '../../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { RAY_TRACING_FLAG_TWO_SIDED } from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import { rayTracingTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { withRuntimeTrees } from '../../../../../sdk-core/src/lighting/rayTracingRuntime.ts'
import { drawnTriangles } from '../../../../../sdk-core/src/world/geometry/drawn.ts'
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { SCENE_TRACE_PROBE } from './sceneTraceProbe.fixture.ts'
import { ensureSceneTrace } from './sceneTraceResources.ts'
import { POSE_AT, POSE_WORLD_FLOATS, poseWavesAt, poseWordsOf } from './sceneTracePoseLayout.ts'
import { posesWithin, type PosedTree, type PoseSource } from './poseSource.ts'
import { tracedJobs } from '../../../modules/deformation/kit.fixture.ts'
import { TRACED_JOB_WORDS, TRACED_MESH_WGSL } from '../../../modules/deformation/kit.fixture.ts'
import { WAVE_FLOATS } from '../../../../../sdk-core/src/fluids/waves.ts'
import { SCENE_TRACE_PARAMS } from './sceneTraceWgsl.ts'
import { SCENE_BLOCK_ENTRY, SCENE_CULL_ENTRY, SCENE_CULL_WGSL } from './sceneCullWgsl.ts'
import { MARK_WORD } from '../../../geometry/dag/frameTable.ts'
import { rootMark } from '../../../geometry/dag/placement/rootReach.ts'
import { poseOf } from '../../../geometry/dag/shader/drawDistance.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { CULLING, testHold } from './sceneTraceTable.fixture.ts'

export type StHit = { distance: number; hit: boolean; normal: number[]; triangle: number }

/** A pose: its palette (twelve floats a joint, the three rows of each), its morph weights, and its waves where it has some: the placement's world and
 *  its inverse (sixteen floats each, column by column), then each wave's `WAVE_FIELDS`. */
export type Pose = {
  palette: number[]
  weights: number[]
  waves?: { world: number[]; inverse: number[]; terms: number[][] }
  /** How far its root's mark grows the rest's box (`ClusterRoot.reach`): 0 by default, a mark that tells of no motion. */
  reach?: number
}

/** The source of the one placement's pose. */
const sourceOf = ({ palette, weights, waves }: Pose): PoseSource => ({
  trackOf: () => undefined,
  markOf: () => undefined,
  poseWords: () => poseWordsOf(palette.length / 12, weights.length, waves?.terms.length ?? 0),
  writePose(_rank, _deforms, out, floats, o) {
    const joints = palette.length / 12
    out[o + POSE_AT.joints] = joints
    out[o + POSE_AT.targets] = weights.length
    floats.set([...palette, ...weights], o + POSE_AT.palette)
    if (waves) {
      out[o + POSE_AT.waves] = waves.terms.length
      const at = o + poseWavesAt(joints, weights.length)
      floats.set([...waves.world, ...waves.inverse], at)
      waves.terms.forEach((terms, w) => floats.set(terms, at + POSE_WORLD_FLOATS + w * WAVE_FLOATS))
    }
    return -1
  },
})

export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
/** A joint that moves along `x` (and `y`). */
export const shifted = (x: number, y = 0) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, 0]

/** Writes the posed mesh of placement 0 into `stTable`, as the shipped kernels do over the jobs the pass lists (`tracedJobs`), each dispatch reading
 *  what the ones before it wrote. */
function poseMesh(tree: PosedTree, stTable: number[], reads: Record<string, unknown>) {
  const { jobs, ranges } = tracedJobs([{ rank: 0, tree }], 65535)
  type Kernels = {
    tmMeshOf(placement: number): unknown
    tmPosed(mesh: unknown, vertex: number): number[]
    tmWrite(at: number, p: number[]): void
    tmNode(mesh: unknown, node: number): void
  }
  const run = shaderRun<Kernels>(TRACED_MESH_WGSL, ['tmMeshOf', 'tmPosed', 'tmWrite', 'tmNode'], {
    ...reads,
    stTable,
  })
  const mesh = run.tmMeshOf(0) as { vertices: number }
  for (const { first, count, vertices } of ranges)
    for (let job = first; job < first + count; job++) {
      const [, from, items] = jobs.slice(TRACED_JOB_WORDS * job)
      for (let k = from; k < from + items; k++)
        if (vertices) run.tmWrite(mesh.vertices + 3 * k, run.tmPosed(mesh, k))
        else run.tmNode(mesh, k)
    }
}

/** Writes the word and the world box of placement 0 at the identity into `stTable`, as the shipped culling keeps them once its mesh is posed. */
function cullPlacement(
  positions: ArrayLike<number>,
  stTable: number[],
  stParams: object,
  reach: number,
) {
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  for (let k = 0; k < positions.length; k++) {
    low[k % 3] = Math.min(low[k % 3], positions[k])
    high[k % 3] = Math.max(high[k % 3], positions[k])
  }
  const still = new Mat(poseOf([0, 0, 0]))
  const run = shaderRun<Record<string, (g: number[], n: number[]) => void>>(
    SCENE_CULL_WGSL,
    [SCENE_CULL_ENTRY, SCENE_BLOCK_ENTRY],
    {
      stParams: { ...stParams, eyeXY: [0, 0, 0, 0], eyeZ: [0, 0], cullMode: 0 },
      stCulled: stTable,
      framesWord: (_w: number, k: number) => (k === MARK_WORD ? rootMark({ reach }) : 0),
      worldsWorldAtEye: () => still,
      previousWorldAtEye: () => still,
      nodesLow: () => low,
      nodesHigh: () => high,
      treeMember: (k: number) => (k ? NO_INDEX : 0),
    },
  )
  for (const entry of [SCENE_CULL_ENTRY, SCENE_BLOCK_ENTRY]) run[entry]([0, 0, 0], [1, 1, 1])
}

/** What a run of `cast` reads otherwise than shipped, and its setting `maxIterations`. */
type CastScope = { stRay?: { tMax: number }; maxIterations?: number } & Record<string, unknown>

/** The ray from `origin` along `direction` against the one placement of `g`'s run-time tree, posed by `pose` (at rest where none):
 *  the nearest hit, as the trace's `stEnter` gives it, the triangles the walk tested (`stTrianglePoints`), the nodes and triangles it went through
 *  (`stScale`, read once a node) and the calls of the shipped function `counted`. `scope` replaces what the run reads. */
export function cast(
  t: TestContext,
  g: Geometry,
  pose: Pose | undefined,
  origin: number[],
  direction: number[],
  { maxIterations = 1 << 20, ...scope }: CastScope = {},
  counted?: string,
) {
  const drawn = drawnTriangles(g, 'triangles')!
  const tree = rayTracingTreeOf(drawn.positions, drawn.indices, undefined, drawn.deformation)!
  const file = withRuntimeTrees(undefined, [
    { mesh: 0, primitive: 0, flags: RAY_TRACING_FLAG_TWO_SIDED, tree },
  ])!
  const roots = [{ mesh: 0, primitive: 0, rayTracing: tree }]
  const source = pose && sourceOf(pose)
  const { device } = fakeDevice()
  const trace = ensureSceneTrace(
    undefined,
    device,
    file,
    1,
    undefined,
    testHold(t),
    false,
    source ? posesWithin(roots, [0], source, Infinity).room : 0,
  ).sceneTrace!
  trace.syncPlacements(roots)
  if (source) trace.writePoses(roots, [0], source)
  trace.writeParams({
    eye: [0, 0, 0],
    treeRoot: 0,
    maxIterations,
    skipBackFaceDistance: 0,
    skipTwoSidedDistance: 0,
    skipsTranslucentSections: false,
    excludesSky: false,
    culling: CULLING,
  })
  const read = (buffer: GPUBuffer) => [...words((buffer as unknown as { data: Uint8Array }).data)]
  const params = read(trace.params)
  const stParams = Object.fromEntries(
    Object.entries(SCENE_TRACE_PARAMS.at).map(([name, at]) => [name, params[at]]),
  )
  const geometryWords = read(trace.geometry)
  const stGeometry = Array.from({ length: geometryWords.length / 4 }, (_, k) =>
    geometryWords.slice(4 * k, 4 * k + 4),
  )
  const stTable = read(trace.table)
  if (source) poseMesh(tree, stTable, { stParams, stGeometry })
  cullPlacement(drawn.positions, stTable, stParams, pose?.reach ?? 0)
  const reads = {
    stDone: false,
    stComplete: true,
    stSteps: 0,
    stWork: 0,
    stRay: { origin, direction, tMin: 0, tMax: 1e4, flags: 0 },
    stParams,
    stTable,
    stGeometry,
    placementEnter: () => ({
      ...{ world: [], origin, direction, root: 0, mark: 0, reach: 0 },
      ...{ mirrored: false, found: true },
    }),
    stLeavesOut: () => false,
    ...scope,
  }
  type Points = (...args: unknown[]) => unknown
  const plain = shaderRun<Record<string, Points>>(
    SCENE_TRACE_PROBE,
    ['stScale', ...(counted ? [counted] : [])],
    reads,
  )
  let calls = 0
  const watched = counted && plain[counted]
  const watch = watched ? { [counted!]: (...args: unknown[]) => (calls++, watched(...args)) } : {}
  // Each triangle the walk tests reads its corners once (`stTrianglePoints`): counted around the shipped function.
  const shipped = shaderRun<{ stTrianglePoints: Points }>(SCENE_TRACE_PROBE, ['stTrianglePoints'], {
    ...reads,
    ...watch,
  }).stTrianglePoints
  let tested = 0,
    spent = 0
  type Walk = {
    stPlacementEntry(w: number, origin: number[], inverse: number[], limit: number): number
    stEnter(w: number, best: StHit): StHit
    walkedWhole(): boolean
  }
  const run = shaderRun<Walk>(
    `${SCENE_TRACE_PROBE}
fn walkedWhole()->bool{return stComplete;}`,
    ['stPlacementEntry', 'stEnter', 'walkedWhole'],
    {
      ...reads,
      ...watch,
      stScale: (...args: unknown[]) => (spent++, plain.stScale(...args)),
      stTrianglePoints: (...args: unknown[]) => (tested++, shipped(...args)),
    },
  )
  const far = {
    ...{
      distance: scope.stRay?.tMax ?? 1e4,
      placement: NO_INDEX,
      record: NO_INDEX,
      triangle: NO_INDEX,
    },
    ...{ object: NO_INDEX, normal: [0, 0, 0], bary: [0, 0] },
    ...{ frontFace: false, twoSided: false, hit: false },
  }
  // As the placement tree's walk enters it: past its world box alone.
  const inverse = direction.map((d) => 1 / (d || 1e-20))
  const opened = run.stPlacementEntry(0, origin, inverse, far.distance) <= far.distance
  const hit = opened ? run.stEnter(0, far) : far
  return Object.assign(hit, {
    reads,
    opened,
    tested,
    spent: spent + tested,
    calls,
    whole: run.walkedWhole(),
  })
}
