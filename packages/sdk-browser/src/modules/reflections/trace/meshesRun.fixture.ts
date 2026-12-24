// The meshes' fields stage of the reflections run on one ray (`traceReflectionMeshes`, `meshesWgsl.ts`, the shipped program run in JavaScript by
// `shaderRun`): the stand-ins its tests share — the pixel and the ray it casts, the view's band, the grid's uniform, the meshes its cell lists.
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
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
/** The grid's uniform: the farthest a mesh is traced at from the camera and a ray through the meshes (centimetres), and how a device depth turns
 *  back into a depth (a perspective's, `MESH_GRID_PARAMS.depth`). */
export const MSDF = { distances: [4000, 180, 0, 0], depth: [NEAR, 0, 1, 0], limits: [0, 0, 0, 0] }

/** A mesh the ray's cell lists: the centre of its box and its half side, centimetres of the world (its volume's unit). */
export type MeshBox = {
  centre: readonly number[]
  half: number
  /** Its field at a point of the world, centimetres (`fieldDistanceToObject`): the box's own matter by default. */
  field?: (p: readonly number[]) => number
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
 *  `boxes`: the meshes its cell lists, by their boxes and fields (`reflectionMeshBoxMet`, `reflectionMeshNeared`; by default the grid's lists hold none). */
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
  /** The surface's layer (`REFLECTION_LAYER`, 0 the opaque one by default), and the device depth of the opaque surface behind the pixel
   *  (`surfaceDepthAt` of the layer 0: the pixel's own `z` by default), each read of it counted in `behindReads`. */
  layer?: number
  behind?: number
  gap?: number
}

/** What the grid's lists and the meshes' records hold for the boxes `boxes`, listed by the cell 0 (`MeshRay.boxes` puts every pixel in it). */
function listed(boxes: readonly MeshBox[]) {
  return {
    msdfGrid: [boxes.length, 0, ...boxes.map((_, k) => k)],
    loadFieldObjectData: (k: number) => ({
      extent: [1, 1, 1],
      volumeScale: boxes[k]!.half,
      box: boxes[k],
    }),
    dfWorldToVolume: (data: { box: MeshBox }, world: { hi: number[]; lo: number[] }) =>
      world.hi.map((x, k) => (x + world.lo[k]! - data.box.centre[k]!) / data.box.half),
    fieldDistanceToObject: (
      { box }: { box: MeshBox },
      world: { hi: number[]; lo: number[] },
      most: number,
    ) => {
      const p = world.hi.map((x, k) => x + world.lo[k]!)
      const cube = () => {
        const out = p.map((x, k) => Math.abs(x - box.centre[k]!) - box.half)
        return Math.hypot(...out.map((d) => Math.max(d, 0))) + Math.min(maxOf(out), 0)
      }
      return Math.min((box.field ?? cube)(p), most)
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

/** What the stage does with the ray `ray`: the reach it is traced to and where its trace begins (centimetres from its start), the cell its
 *  meshes are read from, what it writes in the fresh grid, and its entry in the list of the rays missed after it. */
export function meshRayRun(ray: MeshRay) {
  const reaches: number[] = []
  const begins: number[] = []
  const cells: number[] = []
  let behindReads = 0
  const stores: { radiance: number[]; distance: number }[] = []
  const [x, y] = ray.texel ?? [3, 4]
  const entries = [[x | (y << 16), ((bitsOf(ray.told ?? 0.02) & ~1) | (ray.met ? 1 : 0)) >>> 0]]
  shaderRun<{ traceReflectionMeshes: (thread: number[], groups: number[]) => void }>(
    MESHES_PROGRAM,
    ['traceReflectionMeshes'],
    {
      REFLECTION_LAYER: ray.layer ?? 0,
      worldAt: () => [0, ray.gap ?? 0, 0],
      surfaceDepthAt: (layer: number) => (
        (behindReads += layer === 0 ? 1 : 0),
        layer === 0 ? (ray.behind ?? ray.z ?? NEAR / 10) : (ray.z ?? NEAR / 10)
      ),
      flatIndex: () => 0,
      meshRaysIn: { count: 1, entries: [0] },
      pendingMesh: { entries },
      reflectionPickedPixel: (g: number[]) => g,
      surfaceFlagsAt: () => 0,
      reflectingPixelAt: () => ({ P: [0, 0, 0], N: [0, 0, 1], z: ray.z ?? NEAR / 10 }),
      reflectionStoredRay: () => ({ ray: { R: ray.R }, cone: 0.001 }),
      reflectionView: {
        reach: [BIAS, 0, 0, 0],
        temporal: [0, 0, 0, 0],
        slab: [0, 0, 0, 1],
        thickness: THICKNESS,
        ...ray.field,
      },
      reflectionFar: () => 100,
      msdf: { ...(ray.msdf ?? MSDF), ...(ray.boxes && { limits: [8, 1, 0, 0] }) },
      ...(ray.cellIndex && { msdfCellIndex: ray.cellIndex }),
      ...listed(ray.boxes ?? []),
      ...(ray.boxes && !ray.cellIndex && { msdfCellIndex: () => 0 }),
      msdfTraceCell: (traced: { minTrace: number; maxTrace: number }, cell: number) => (
        reaches.push(traced.maxTrace),
        begins.push(traced.minTrace),
        cells.push(cell),
        { distance: Math.min(traced.maxTrace, ray.meets), object: 0 }
      ),
      msdfTraceDerived: () => ({ normal: [0, 0, -1], instance: 0 }),
      view: ray.view ?? { camera: [0, -10, 0, 1] },
      interleavedGradientNoise: () => 0.5,
      scMeshHit: () => ({ radiance: [0.1, 0.2, 0.3], valid: ray.carded ?? true }),
      reflectionUncardedLight: () => [0.7, 0.8, 0.9],
      reflectionHitSpread: () => 0,
      reflectionDone: (bit: number) =>
        !!ray.stages || bit !== REFLECTION_COUNTS.REFLECTION_STAGE_VIEW,
      reflectionFogged: (c: number[]) => c,
      reflectionSkylightLeak: () => [0, 0, 0],
      reflectionClampRay: (c: number[]) => c,
      freshPack: (radiance: number[], distance: number) => ({ radiance, distance }),
      traceOut: {},
      textureStore: (_: unknown, __: number[], value: { radiance: number[]; distance: number }) =>
        stores.push(value),
    },
  ).traceReflectionMeshes([0, 0, 0], [1, 1, 1])
  return {
    reach: reaches[0]!,
    begin: begins[0]!,
    cell: cells[0]!,
    stores,
    entry: entries[0]!,
    behindReads,
  }
}
