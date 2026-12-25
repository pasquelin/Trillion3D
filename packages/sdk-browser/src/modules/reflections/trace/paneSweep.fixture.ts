// The sweep of the rule that tells whether a pane's ray came near a mesh (`reflectionPaneTrace`, `meshesWgsl.ts`): the shipped function
// run over meshes of exact shape, their fields read as the atlas holds them — three mips, each a byte a sample over its band, off by up
// to a byte —, and held to the answer of the geometry: near if and only if the global field, which holds a mesh up to a voxel
// thicker and widens a surface with the way the ray went, could stop the ray on that mesh elsewhere than on the wall it leaves.
import { minOf } from '../../../../../math/src/sequence/lists.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { CELL_WORDS } from '../../../lighting/rays/meshTrace/layout.ts'
import { MESHES_PROGRAM } from './meshesRun.fixture.ts'

type Vec3 = readonly [number, number, number]
type Shape = (p: readonly number[]) => number

/** A mesh of the sweep, centimetres: the box of its volume, the scale of its placement along each axis, the finest voxel of its field in its
 *  own unit, its shape there, and in the world the shape of the wall its pane stands on (`wall`) and of the rest (`rest`). */
export interface SweepMesh {
  centre: Vec3
  extent: Vec3
  scale: Vec3
  voxel: number
  local: Shape
  wall?: Shape
  rest?: Shape
}
/** A ray of the sweep: its start and direction, how far the meshes are asked about, the voxel of the global field there. */
export interface SweepRay {
  start: Vec3
  dir: Vec3
  reach: number
  near: number
  mesh: SweepMesh
}

const at = (ray: SweepRay, time: number) => ray.start.map((x, k) => x + ray.dir[k]! * time)
export const boxOf =
  (low: Vec3, high: Vec3): Shape =>
  (p) => {
    const out = p.map((x, k) => Math.max(low[k]! - x, x - high[k]!))
    return (
      Math.hypot(...out.map((d) => Math.max(d, 0))) +
      Math.min(Math.max(out[0]!, out[1]!, out[2]!), 0)
    )
  }
export const ballOf =
  (centre: readonly number[], radius: number): Shape =>
  (p) =>
    Math.hypot(...p.map((x, k) => x - centre[k]!)) - radius

const MIPS = 3
/** The distance a byte of the mip `reversed` (0 the coarsest) of a field of `voxel` holds, of the band of four voxels either side. */
const rangeOf = (voxel: number, reversed: number) =>
  8 * Math.sqrt(3) * voxel * 2 ** (MIPS - 1 - reversed)
/** The byte of the finest mip of `mesh`, centimetres. */
const byteOf = (mesh: SweepMesh) => (rangeOf(mesh.voxel, MIPS - 1) / 255) * minOf(mesh.scale)

/** The noise of a sample, half a byte either side: of its place, the same at each read. */
const noiseAt = (p: readonly number[]) => {
  const s = Math.sin(p[0]! * 12.9898 + p[1]! * 78.233 + p[2]! * 37.719) * 43758.5453
  return s - Math.floor(s) - 0.5
}

type Read = { mip: number; scaleBias: readonly [number, number]; numMips: number }
const state = { ray: undefined as SweepRay | undefined, reads: 0, noisy: false }
const shipped = shaderRun<{
  reflectionPaneTrace: (
    ray: object,
    cell: number,
    near: number,
  ) => { hit: { distance: number; object: number }; neared: boolean }
}>(MESHES_PROGRAM, ['reflectionPaneTrace'], {
  msdf: { distances: [4000, 180, 0, 0], limits: [8, 1, 0, 0], trace: [0.6, 1, 1, 0] },
  msdfGrid: [1, 0, ...Array.from({ length: CELL_WORDS }, () => 0)],
  interleavedGradientNoise: () => 0.5,
  loadFieldObjectData: () => {
    const { mesh } = state.ray!
    return {
      extent: mesh.extent,
      volumeScale: minOf(mesh.scale),
      toWorldScale: mesh.scale,
      surfaceBias: 0.5 * Math.sqrt(3) * mesh.voxel,
      mostlyTwoSided: false,
      asset: 0,
      instance: 0,
    }
  },
  dfWorldToVolume: (_: unknown, world: { hi: number[]; lo: number[] }) => {
    const { mesh } = state.ray!
    return world.hi.map((x, k) => (x + world.lo[k]! - mesh.centre[k]!) / mesh.scale[k]!)
  },
  dfAssetMip: (_: number, reversed: number): Read => {
    const range = rangeOf(state.ray!.mesh.voxel, reversed)
    return { mip: reversed, scaleBias: [range, -range / 2], numMips: MIPS }
  },
  sampleSparseMeshSdf: (p: number[], { scaleBias: [range, bias] }: Read) => {
    state.reads++
    const byte = ((state.ray!.mesh.local(p) - bias) / range) * 255 + (state.noisy ? noiseAt(p) : 0)
    return (Math.min(Math.max(Math.round(byte), 0), 255) / 255) * range + bias
  },
})

/** What the shipped function says of `ray`, and the samples of the mesh's field it read. */
export function told(ray: SweepRay, noisy: boolean) {
  state.ray = ray
  state.reads = 0
  state.noisy = noisy
  const { neared, hit } = shipped.reflectionPaneTrace(
    {
      start: ray.start,
      dir: ray.dir,
      minTrace: 1,
      maxTrace: ray.reach,
      expandByTime: false,
      initialMax: 0,
      dithered: false,
      ditherCoord: [0, 0],
    },
    0,
    ray.near,
  )
  return { neared, reads: state.reads, hit: hit.distance < ray.reach ? hit.distance : undefined }
}

/**
 * What the geometry says of `ray`: near, not near, or neither (`undefined`) where the sampling decides. Near is under half a voxel, what the
 * global field's march widens a surface by, less a byte of the mesh's field, over a voxel of way at least. Not near is past the voxel the
 * global field may hold a surface thicker by. Between the two, and on a shorter brush, the shipped rule leaves the ray to that field.
 * A part no nearer than the wall, to two bytes, is that wall.
 */
export function expected(ray: SweepRay): boolean | undefined {
  const { rest, wall } = ray.mesh
  if (!rest) return false
  const byte = byteOf(ray.mesh)
  const widest =
    Math.max(ray.near, 0.5 * Math.sqrt(3) * ray.mesh.voxel * minOf(ray.mesh.scale)) + 2 * byte
  let could = false
  let way = 0
  for (let time = 1; time <= ray.reach; time += 0.25) {
    const p = at(ray, time)
    const away = rest(p)
    if (away < widest) could = true
    const stops =
      away < Math.min(time / 2, ray.near / 2 - byte) && (!wall || away < wall(p) - 2 * byte)
    way = stops ? way + 0.25 : 0
    if (way > ray.near) return true
  }
  return could ? undefined : false
}
