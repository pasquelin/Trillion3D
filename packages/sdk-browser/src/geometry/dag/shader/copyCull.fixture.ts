// A tree copied as a model's instances — its trunk and its crown two meshes, each one placement of
// the cut — and the programs that cull it by its draw distance in a session that draws copies, run in
// JavaScript (`shaderRun`): the camera's cut, the sun's casters and the scene trace's culling, each
// over the words its host binds; and the fade a graph reads of it (`mgInstanceFadeOut`).
import { dagSelectionShader } from './shader.ts'
import { DAG_BINDING, DAG_COPIES_BINDING } from './bindings.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import {
  DRAW_DISTANCE_MARK,
  DRAW_FAR_WORD,
  DRAW_INSTANCE_MARK,
  MARK_WORD,
  ROOT_WORD,
} from '../frameTable.ts'
import { PLACEMENT_FADE_SHIFT } from '../info/placementInfoLayout.ts'
import { OCCLUSION_TWO_PASS } from './occlusionWgsl.ts'
import { TREE_DRAW_FAR } from '../nodeLayout.ts'
import { pagedShadowRenderCandidatesWgsl } from '../../../modules/shadows/kit.fixture.ts'
import {
  SCENE_CULL_FLAGS,
  SCENE_CULL_MODE,
  sceneCullWgsl,
} from '../../../lighting/rays/sceneTrace/sceneCullWgsl.ts'
import { INSTANCE_FADE_WGSL } from '../../../materials/graph/instanceWgsl.ts'
import { fadeGroupOf, fadeTable } from '../../../session/world/models/copyFades.ts'
import type { ModelInstances } from '../../../session/world/models/modelInstances.ts'
import { transformAffinePoint } from '../../../../../math/src/vector/vector.ts'

/** The mark of a copy's row drawn within its object's `maxDrawDistance` (`seatMaxDrawDistance`). */
export const INSTANCE = DRAW_DISTANCE_MARK | DRAW_INSTANCE_MARK

/** The tree's meshes in the model's frame: the trunk at its origin, the crown posed 4 m up; each
 *  one's box in its own frame, and the centre of the whole model's box, (0, 5, 0) in the model's
 *  frame, in that mesh's frame — what the copies' data seats in its row (`copyData`'s `centreIn`). */
export const TREE = [
  { local: [0, 0, 0], low: [-0.5, 0, -0.5], high: [0.5, 4, 0.5], centre: [0, 5, 0] },
  { local: [0, 4, 0], low: [-3, 0, -3], high: [3, 6, 3], centre: [0, 1, 0] },
]

/** The poses of the tree's meshes at the eye, the eye at the height of the crown's box's centre —
 *  7 m up the model, 2 m above the copy's centre, 5 m above the trunk's box's — and `ahead` metres
 *  from the tree's axis: the crown's box's centre `ahead` away, the copy's centre farther, the
 *  trunk's farther still (`copyDistance`). Column-major, each mesh at its local. */
export const posesAt = (ahead: number) =>
  TREE.map(({ local }) => {
    const pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    pose.splice(12, 3, local[0], local[1] - 7, local[2] - ahead)
    return pose
  })

/** How far from the eye the copy's centre stands, the eye `ahead` metres from the tree's axis. */
export const copyDistance = (ahead: number) => Math.hypot(ahead, 2)

/** Where `pose` carries the point `p` of its frame. */
export const carried = (pose: readonly number[], p: readonly number[]) =>
  transformAffinePoint([0, 0, 0], pose, p[0], p[1], p[2])

/** The fade group's word of a copy fading from `start` to `end` at the view distance's `scale`, as
 *  the host sends it (`copyFades.ts`), and its group. */
export function fadeOf(start: number, end: number, scale: number) {
  const group = fadeGroupOf({
    instanceStartCullDistance: start,
    maxDrawDistance: end,
  } as ModelInstances)
  return { group, word: fadeTable(scale, {})[group] }
}

/** The placements' records of the tree's two meshes as the host makes them for a copy of fade group
 *  `group` (`PlacementInfo.wpoCentre`, `markedDepth`): none of a copy where `group` is 0. */
export const recordsOf = (group: number) =>
  TREE.map(({ centre }) => ({ wpoCentre: centre, markedDepth: group << PLACEMENT_FADE_SHIFT }))

type Record = ReturnType<typeof recordsOf>[number]

/** What the kernels read of the view and the copy, changed between their calls: the meshes' poses at
 *  the eye (`posesAt`), the placements' records (`recordsOf`), the draw distance `far` both rows
 *  name and the view distance's `scale`. */
export type CullView = { poses: number[][]; records: Record[]; far: number; scale: number }

/** The words of the cut a draw distance reads: `far` at its word, every other 0. */
const farWord = (view: CullView) => (_w: number, k: number) =>
  k === DRAW_FAR_WORD ? f32Bits(view.far) : 0

/** The camera's cut of a session that draws copies or not (`copies`) over `view`: whether placement
 *  `w`, its root's box its mesh's, is out of its draw distance; and its kernel, a group of the
 *  placement tree naming `view.far` as its farthest. */
export function cutOut(copies: boolean, view: CullView) {
  const cutView = {
    viewDistanceScale: 1,
    primitiveDistanceScale: 1,
    occlusion: OCCLUSION_TWO_PASS,
    cullOff: 0,
  }
  const kernel = shaderRun<{
    outsideDrawDistance(
      w: number,
      mark: number,
      node: { minimum: number[]; maximum: number[] },
    ): boolean
    outsideGroupDrawDistance(t: number, low: number[], high: number[]): boolean
  }>(dagSelectionShader(false, copies), ['outsideDrawDistance', 'outsideGroupDrawDistance'], {
    cutView,
    preparedPose: (w: number) => new Mat(view.poses[w]),
    framesWord: farWord(view),
    treeWord: (_t: number, k: number) => (k === TREE_DRAW_FAR ? f32Bits(view.far) : 0),
    copyRecords: view.records,
  })
  const out = (w: number) => {
    cutView.viewDistanceScale = cutView.primitiveDistanceScale = view.scale
    return kernel.outsideDrawDistance(w, INSTANCE, { minimum: TREE[w].low, maximum: TREE[w].high })
  }
  return { kernel, out }
}

/** The sun's casters of a session that draws copies over `view`: whether placement `w`, posed at the
 *  main view's eye, casts nothing for its draw distance — its object's ball at its box's centre. */
export function castersOut(view: CullView) {
  const params = { drawDistances: 3, viewDistanceScale: 1 }
  const kernel = shaderRun<{
    pagedShadowRenderOutsideDrawDistance(w: number, delta: number[]): boolean
    copyCullCentre(w: number, pose: Mat, fallback: number[]): number[]
  }>(
    pagedShadowRenderCandidatesWgsl(true),
    ['pagedShadowRenderOutsideDrawDistance', 'copyCullCentre'],
    {
      params,
      markOf: () => INSTANCE,
      framesWord: farWord(view),
      copyRecords: view.records,
    },
  )
  return (w: number) => {
    params.viewDistanceScale = view.scale
    const pose = view.poses[w]
    const object = carried(
      pose,
      [0, 1, 2].map((a) => 0.5 * (TREE[w].low[a] + TREE[w].high[a])),
    )
    return kernel.pagedShadowRenderOutsideDrawDistance(
      w,
      kernel.copyCullCentre(w, new Mat(pose), object),
    )
  }
}

/** The scene trace's culling of a session that draws copies over `view`: the word it keeps of
 *  placement `w` (`SCENE_CULL_UNDRAWN` where it stands out of its draw distance, 0 where it is kept),
 *  its copy words (`SCENE_COPY_WORDS`: number, fade word, centre) `fade`'s and its centre's — a fade
 *  word of 0 for none —, under a culling of instances by distance alone. */
export function sceneOut(fade: number, view: CullView) {
  const stCulled = TREE.flatMap(({ centre }) => [0, fade, ...centre.map(f32Bits)])
  const stParams = {
    eyeXY: [0, 0, 0, 0],
    eyeZ: [0, 0],
    cullRadius: 1e30,
    culledTanAngleSq: 0,
    cullMode: SCENE_CULL_MODE.distanceAndSolidAngle,
    cullFlags: SCENE_CULL_FLAGS.instanceDrawDistance,
    viewDirection: [0, 0, -1],
    viewDistanceScale: 1,
    materialWord: 0,
    placementWord: 0,
    cellsWord: 0,
  }
  const kernel = shaderRun<{ scCulled(w: number): { word: number } }>(
    sceneCullWgsl(true),
    ['scCulled'],
    {
      stParams,
      framesWord: (w: number, k: number) =>
        k === ROOT_WORD ? w : k === MARK_WORD ? INSTANCE : farWord(view)(w, k),
      worldsWorldAtEye: (w: number) => new Mat(view.poses[w]),
      // The tree stands still: the frame before drew each placement where this one does.
      previousWorldAtEye: (w: number) => new Mat(view.poses[w]),
      nodesLow: (root: number) => TREE[root].low,
      nodesHigh: (root: number) => TREE[root].high,
      stCulled,
    },
  )
  return (w: number) => {
    stParams.viewDistanceScale = view.scale
    return kernel.scCulled(w).word
  }
}

/** The share a copy's fade takes away at the point `at` from the eye, its fade group's word `word`
 *  (`perInstanceFadeAmount` is one less it). */
export const fadedOut = (word: number, at: number[]) =>
  shaderRun<{ mgInstanceFadeOut(fade: number, at: number[], eye: number[]): number }>(
    INSTANCE_FADE_WGSL,
    ['mgInstanceFadeOut'],
    {},
  ).mgInstanceFadeOut(word, at, [0, 0, 0])

/** Whether `layout` declares every table of the cut's group (`DAG_BINDING`); one a pipeline made
 *  for itself (`'auto'`) declares none. */
const declaresCut = (layout: GPUBindGroupLayout) => {
  const { entries = [] } = layout as unknown as Partial<GPUBindGroupLayoutDescriptor>
  const declared = new Set(Array.from(entries, ({ binding }) => binding))
  return Object.values(DAG_BINDING).every((binding) => declared.has(binding))
}

/** The records each group of a cut the device made binds at the copies' binding, in order: the
 *  groups over a layout of the cut alone (`declaresCut`), as any other pass may bind at that number. */
export const cutRecordsBound = (groups: readonly GPUBindGroupDescriptor[]) =>
  groups
    .filter(({ layout }) => declaresCut(layout))
    .flatMap(({ entries }) =>
      Array.from(entries)
        .filter(({ binding }) => binding === DAG_COPIES_BINDING)
        .map(({ resource }) => (resource as GPUBufferBinding).buffer),
    )
