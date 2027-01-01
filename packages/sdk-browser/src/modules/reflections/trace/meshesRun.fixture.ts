// The meshes' fields stage of the reflections run on one ray (`traceReflectionMeshes`, `meshesWgsl.ts`, the shipped program run in JavaScript by
// `shaderRun`): the stand-ins its tests share — the pixel and the ray it casts, the view's band, the grid's uniform, the meshes its cell lists.
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { CELL_WORDS } from '../../../lighting/rays/meshTrace/layout.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { REFLECTION_COUNTS } from '../../../lighting/reflections/constants.ts'
import { reflectionTraceShader } from './trace.ts'

/** The reflection's program with the meshes' fields stage, as the device runs it. */
export const MESHES_PROGRAM = reflectionTraceShader(
  false,
  false,
  'none',
  WORD_LIGHT_FORMAT,
  'native',
)

/** The camera's near plane, metres: a perspective's device depth is it over the depth along the view (`viewDepthOfDevice`). */
export const NEAR = 0.1
/** The grid's uniform: the farthest a mesh is traced at from the camera and a ray through the meshes (centimetres), how a device depth turns
 *  back into a depth (a perspective's, `MESH_GRID_PARAMS.depth`), and the share of a voxel a surface is told off by (`trace`). */
export const MSDF = {
  distances: [4000, 180, 0, 0],
  depth: [NEAR, 0, 1, 0],
  trace: [0.6, 1, 1, 0.25],
  limits: [0, 0, 0, 0],
}

/** A mesh the ray's cell lists: the centre of its box and its half side, centimetres of the world (its volume's unit). */
export type MeshBox = {
  centre: readonly number[]
  half: number
  /** Its field at a point of the world, centimetres (`fieldDistanceToMesh`): the box's own matter by default. */
  field?: (p: readonly number[]) => number
  /** How far its surface is told off, centimetres (`surfaceBias`), none by default: the coarser its voxel, the farther. */
  bias?: number
  /** The centimetres from the ray's start at which it meets this mesh, in place of the ray's own `meets`: `Infinity` never. */
  meets?: number
}

export const bitsOf = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
export const floatOf = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0]!

/** A ray the meshes' fields stage is given: the direction `R` it casts off the surface of normal +z at the origin, the view's band words
 *  (`ReflectionView.fieldVoxel`, `fieldSlope`), the centimetres from its start the meshes of its cell meet it at (`meets`), and whether an imprint
 *  lights that hit (`carded`: none does, and the hit takes (0.7, 0.8, 0.9), `reflectionUncardedLight`). Its texel is its pixel (`texel`, (3, 4)),
 *  the screen missed it 2 cm on, the pixel's device depth is `z` (10 m along a perspective view by default) and the eye 10 m off; the grid's
 *  uniform is `msdf` (`MSDF`), the view's `view`, and `cellIndex` stands in for the cell's index, the shipped `msdfCellIndex` where left out;
 *  `stages`: the view of the stages is drawn (`REFLECTION_STAGE_VIEW`); `told`: the metres the screen told the ray at where not 2 cm, and `met`
 *  whether it met a surface there (`reflectionScreenMet`, the distance's lowest bit), under a perspective whose screen thickness is `THICKNESS`;
 *  `boxes`: the meshes its cell lists, by their boxes and fields (`reflectionMeshBoxMet`, `reflectionPaneTrace`; by default the grid's lists hold none). */
export interface MeshRay {
  R: readonly number[]
  field: { fieldVoxel: number; fieldSlope: number }
  meets: number
  carded?: boolean
  texel?: readonly [number, number]
  z?: number
  msdf?: object
  view?: object
  cellIndex?: (pixel: number[], depth: number) => number
  stages?: boolean
  told?: number
  met?: boolean
  boxes?: readonly MeshBox[]
  /** The first mesh of its cell the compaction found for a pane's ray, the first listed by default (`reflectionPaneWanted`). */
  firstMesh?: number
  /** The image's turn of the reflections' noise (`ReflectionView.temporal.y`). */
  turn?: number
  /** Whether a history averages the rays of the layer (`REFLECTION_TEMPORAL`), true by default. */
  averaged?: boolean
  /** The surface's layer (`REFLECTION_LAYER`, 0 the opaque one by default). */
  layer?: number
}

/** The cells of the grid the run stands in for, past any it computes. */
const CELLS = 1 << 20

/** What the grid's lists and the meshes' records hold for the boxes `boxes`, listed by every cell, each cell whose count is read told to `read`, each read of a
 *  mesh's field to `sampled`, each mesh whose record is read to `loaded`. */
function listed(
  boxes: readonly MeshBox[],
  read: (cell: number) => void,
  sampled: () => void,
  loaded: (mesh: number) => void,
) {
  const words = (at: number) => {
    if (at >= CELLS * CELL_WORDS) return at - CELLS * CELL_WORDS
    if (at % CELL_WORDS) return 0
    read(at / CELL_WORDS)
    return boxes.length
  }
  return {
    msdfGrid: new Proxy([] as number[], { get: (_, at) => words(Number(at)) }),
    loadFieldObjectData: (k: number) => ({
      ...(loaded(k), {}),
      extent: [1, 1, 1],
      volumeScale: boxes[k]!.half,
      toWorldScale: [boxes[k]!.half, boxes[k]!.half, boxes[k]!.half],
      surfaceBias: (boxes[k]!.bias ?? 0) / boxes[k]!.half,
      asset: k,
      box: boxes[k],
    }),
    dfWorldToVolume: (data: { box: MeshBox }, world: { hi: number[]; lo: number[] }) =>
      world.hi.map((x, k) => (x + world.lo[k]! - data.box.centre[k]!) / data.box.half),
    // One mip, whose byte holds a millimetre.
    dfAssetMip: (k: number) => ({
      numMips: 1,
      scaleBias: [25.5 / boxes[k]!.half, 0],
      box: boxes[k],
    }),
    sampleSparseMeshSdf: (volume: number[], { box }: { box: MeshBox }) => {
      sampled()
      const p = volume.map((v, k) => box.centre[k]! + v * box.half)
      const cube = () => {
        const out = p.map((x, k) => Math.abs(x - box.centre[k]!) - box.half)
        return Math.hypot(...out.map((d) => Math.max(d, 0))) + Math.min(maxOf(out), 0)
      }
      return (box.field ?? cube)(p) / box.half
    },
  }
}

/** The metres along the ray its trace starts at (`ReflectionView.reach.x`), and the screen's thickness, a share of the distance from the
 *  eye (`ReflectionView.thickness`, the setting's default). */
export const BIAS = 0.01
export const THICKNESS = 0.005

/** The direction of a ray off the surface (the plane z = 0, facing +z) rising `degrees` along +x. */
export const toward = (degrees: number) => {
  const a = (degrees * Math.PI) / 180
  return [Math.cos(a), 0, Math.sin(a)]
}
/** The field's band of the trace's default sizes: a half voxel of 2500 / 140 cm in the finest clipmap, of 2 / 140 per metre from the eye past it. */
export const BAND = { fieldVoxel: 25 / 140, fieldSlope: 2 / 140 }
/** No band: the field is not traced under the meshes. */
export const NONE = { fieldVoxel: 0, fieldSlope: 0 }

/** What the stage does with the ray `ray`: the reach it is traced to and where its trace begins (centimetres from its start), the largest distance
 *  of a mesh's field each march is told it starts at (`widths`, volume units), the cell its meshes are read from, what it writes in the fresh grid, its entry in the list of the rays missed after it, the reads it takes of the
 *  meshes' fields, and for a pane's ray whether the first compaction lists it (`wanted`) and the rank, from 1, of the first mesh it goes near (`found`, `reflectionPaneWanted`). */
export function meshRayRun(ray: MeshRay) {
  const reaches: number[] = []
  const begins: number[] = []
  const widths: number[] = []
  const cells: number[] = []
  let fieldReads = 0
  const records: number[] = []
  // A pane's ray marches the surface of the meshes it came near of: the one it meets is a mesh of the cell.
  const met = ray.layer === 1 && ray.meets < Infinity
  const boxes =
    ray.boxes ?? (met ? [{ centre: ray.R.map((x) => x * (ray.meets + 5)), half: 5 }] : [])
  const stores: { radiance: number[]; distance: number }[] = []
  const [x, y] = ray.texel ?? [3, 4]
  const entries = [[x | (y << 16), ((bitsOf(ray.told ?? 0.02) & ~1) | (ray.met ? 1 : 0)) >>> 0]]
  const given = [...entries[0]!]
  const run = shaderRun<{
    traceReflectionMeshes: (thread: number[], groups: number[]) => void
    reflectionPaneWanted: (entry: number[]) => number
  }>(MESHES_PROGRAM, ['traceReflectionMeshes', 'reflectionPaneWanted'], {
    REFLECTION_LAYER: ray.layer ?? 0,
    surfaceDepthAt: () => ray.z ?? NEAR / 10,
    flatIndex: () => 0,
    meshRaysIn: { count: 1, entries: [(ray.firstMesh ?? 0) << 25] },
    pendingMesh: { entries },
    reflectionPickedPixel: (g: number[]) => g,
    surfaceFlagsAt: () => 0,
    reflectingPixelAt: () => ({ P: [0, 0, 0], N: [0, 0, 1], z: ray.z ?? NEAR / 10 }),
    surfacePointAt: () => [0, 0, 0],
    reflectionStoredRay: () => ({ ray: { R: ray.R }, cone: 0.001 }),
    reflectionView: {
      reach: [BIAS, 0, 0, 0],
      temporal: [0, ray.turn ?? 0, 0, 0],
      slab: [0, 0, 0, 1],
      thickness: THICKNESS,
      ...ray.field,
    },
    reflectionFar: () => 100,
    msdf: {
      trace: MSDF.trace,
      ...(ray.msdf ?? MSDF),
      ...(boxes.length && { limits: [Math.max(8, boxes.length), CELLS, 0, 0] }),
    },
    ...(ray.cellIndex && { msdfCellIndex: ray.cellIndex }),
    ...listed(
      boxes,
      (cell) => cells.push(cell),
      () => fieldReads++,
      (mesh) => records.push(mesh),
    ),
    ...(ray.boxes && !ray.cellIndex && { msdfCellIndex: () => 0 }),
    msdfTraceCell: (traced: { minTrace: number; maxTrace: number }, cell: number) => (
      reaches.push(traced.maxTrace),
      begins.push(traced.minTrace),
      cells.push(cell),
      { distance: Math.min(traced.maxTrace, ray.meets), object: 0 }
    ),
    msdfTraceMesh: (
      traced: { minTrace: number; maxTrace: number; initialMax: number },
      object: number,
      hit: { distance: number; object: number },
    ) => {
      reaches.push(traced.maxTrace)
      begins.push(traced.minTrace)
      widths.push(traced.initialMax)
      const meets = boxes[object]?.meets ?? ray.meets
      return meets < Math.min(hit.distance, traced.maxTrace) ? { distance: meets, object } : hit
    },
    msdfTraceDerived: () => ({ normal: [0, 0, -1], instance: 0 }),
    view: ray.view ?? { camera: [0, -10, 0, 1] },
    // Half at the turn 0 on every eighth pixel, a noise of its own on each other.
    interleavedGradientNoise: ([x]: number[], turn: number) =>
      (0.5 + (turn + Math.floor(x!)) / 8) % 1,
    scMeshHit: () => ({ radiance: [0.1, 0.2, 0.3], valid: ray.carded ?? true }),
    reflectionUncardedLight: () => [0.7, 0.8, 0.9],
    reflectionHitSpread: () => 0,
    reflectionDone: (bit: number) =>
      bit === REFLECTION_COUNTS.REFLECTION_TEMPORAL
        ? (ray.averaged ?? true)
        : !!ray.stages || bit !== REFLECTION_COUNTS.REFLECTION_STAGE_VIEW,
    reflectionFogged: (c: number[]) => c,
    reflectionSkylightLeak: () => [0, 0, 0],
    reflectionClampRay: (c: number[]) => c,
    freshPack: (radiance: number[], distance: number) => ({ radiance, distance }),
    traceOut: {},
    textureStore: (_: unknown, __: number[], value: { radiance: number[]; distance: number }) =>
      stores.push(value),
  })
  run.traceReflectionMeshes([0, 0, 0], [1, 1, 1])
  const traced = {
    reach: reaches[0]!,
    begin: begins[0]!,
    begins,
    widths,
    cell: cells[0]!,
    stores,
    entry: entries[0]!,
    fieldReads,
    records: [...records],
  }
  const found = ray.layer === 1 ? run.reflectionPaneWanted(given) : 0
  return { ...traced, wanted: found !== 0, found }
}
