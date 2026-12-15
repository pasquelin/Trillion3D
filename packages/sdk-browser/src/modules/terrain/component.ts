import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Box3 } from '../../../../sdk-core/src/world/math/box3.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { collapseSide, levelIndices, type LevelLists, type LevelPlace } from './levelMesh.ts'
import { samplePosition, type TerrainSamples } from './samples.ts'
import { remeasure, unmeasured, type LevelErrors } from './levelErrors.ts'
import { dressComponent } from './layerTextures.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { releaseInstance } from '../../../../sdk-core/src/world/material/materialInstance.ts'
import { markInternal } from '../../../../sdk-core/src/world/object/internalNode.ts'
import { spanWithin } from './grid.ts'
import type { TerrainState } from './state.ts'

/** A side's edge drawn at the level's own grid: nothing collapsed. */
const OWN = -1

/** A build of a held component under way (`builds.ts`): a part of its load
 *  (`HeldComponent.loaded`) from row `row`, its errors' at level `level`; or the lists of level
 *  `level`, written up to row `row`. */
export type Build =
  | { readonly kind: 'load'; row: number; level: number }
  | {
      readonly kind: 'level'
      readonly level: number
      readonly place: LevelPlace
      readonly lists: LevelLists
      row: number
    }

/**
 * One level of a loaded component, kept: its lists, worn as a dynamic geometry (its vertices
 * written in place, `../../session/world/dynamic/dynamic.ts`) by a hidden keeper mesh — the
 * resource stays cut and resident while kept, so the component switches to it with no cut — and
 * by the component's drawn mesh while it draws it. `edges` is the level each side is collapsed to
 * now (`OWN` for none).
 */
export type KeptLevel = {
  readonly level: number
  readonly place: LevelPlace
  readonly lists: LevelLists
  readonly geometry: Geometry
  readonly keeper: Mesh
  readonly edges: Int8Array
}

/**
 * A component a terrain holds: its box and its levels' errors, its drawn mesh, the level it wears
 * (`level`) and, while the world has not handed it over to it yet, the one it may still draw
 * (`previous`, -1 once drawn as worn). Its kept levels run from the one finer than it wears — so a
 * nearer eye finds it cut — to the coarsest. What it is made of is built over frames (`builds.ts`):
 * its load's parts first (`loaded` of them through), then the level the views ask (`target`).
 */
export type HeldComponent = {
  readonly x: number
  readonly z: number
  /** Its local box: grown by every write, never shrunk — a nearer eye only asks a finer level. */
  readonly box: Float64Array
  readonly measured: LevelErrors
  /** The samples written since its errors were read, `[x0, z0, x1, z1]`; NaN while none was. */
  readonly written: Float64Array
  readonly mesh: Mesh
  /** Its collision (`collision.ts`), none for a terrain without; in the scene once whole. */
  collider: Mesh | null
  /** What its meshes wear: the terrain's material, or an instance of it holding the component's
   *  weights (`layerTextures.ts`). */
  dress: { material: Material; textures: Texture[] }
  level: number
  previous: number
  /** The level the views ask (`builds.ts`, `levelFor`), worn once kept; -1 until it is loaded. */
  target: number
  /** The parts of its load through (`builds.ts`, `LOADED` all of them). */
  loaded: number
  /** Its build under way, none between two. */
  build: Build | null
  readonly kept: (KeptLevel | undefined)[]
}

/** The geometry that wears `lists`: its positions, normals, texture coordinates and indices. */
export function listsGeometry(lists: LevelLists) {
  const geometry = new Geometry()
  geometry.setAttribute('position', new BufferAttribute(lists.positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(lists.normals, 3))
  geometry.setAttribute('uv', new BufferAttribute(lists.uvs, 2))
  geometry.setIndex(new BufferAttribute(lists.indices, 1))
  return geometry
}

/** The geometry of `lists`: dynamic, bounded by `box` grown by a quarter of its extent and a metre,
 *  within which a write of heights is uploaded in place. */
function levelGeometry(lists: LevelLists, box: Float64Array) {
  const geometry = listsGeometry(lists)
  geometry.usage = 'dynamic'
  const grow = 1 + 0.25 * Math.max(box[3] - box[0], box[4] - box[1], box[5] - box[2])
  geometry.maxBounds = new Box3(
    new Vector3(box[0] - grow, box[1] - grow, box[2] - grow),
    new Vector3(box[3] + grow, box[4] + grow, box[5] + grow),
  )
  return geometry
}

const corner = new Float32Array(3),
  own = new Float64Array(4)

/** `held`'s box grown by its samples `[x0, z0, x1, z1]`, held to its own (`spanWithin`). */
export function growBox(data: TerrainSamples, held: HeldComponent, region: ArrayLike<number>) {
  const box = held.box
  if (!spanWithin(data.grid, held.x, held.z, region, own)) return
  for (let j = own[1]; j <= own[3]; j++)
    for (let i = own[0]; i <= own[2]; i++) {
      samplePosition(data, i, j, corner, 0)
      for (let k = 0; k < 3; k++) {
        box[k] = Math.min(box[k], corner[k])
        box[k + 3] = Math.max(box[k + 3], corner[k])
      }
    }
}

/** Samples `[x0, z0, x1, z1]` of `held` written: its box grown now, its errors read again before
 *  its next level is chosen (`measureWritten`). */
export function noteWritten(
  data: TerrainSamples,
  held: HeldComponent,
  region: readonly [number, number, number, number],
) {
  growBox(data, held, region)
  const written = held.written
  if (Number.isNaN(written[0])) written.set(region)
  else {
    written[0] = Math.min(written[0], region[0])
    written[1] = Math.min(written[1], region[1])
    written[2] = Math.max(written[2], region[2])
    written[3] = Math.max(written[3], region[3])
  }
}

/** `held`'s errors read again over the samples written since (`remeasure`), when any was. */
export function measureWritten(data: TerrainSamples, held: HeldComponent) {
  const written = held.written
  if (Number.isNaN(written[0])) return
  remeasure(data, held.x, held.z, held.measured, [written[0], written[1], written[2], written[3]])
  written.fill(NaN)
}

/** A component of `data` held, nothing of it built yet but the parts of its load before `from`
 *  (`builds.ts`): drawn by `mesh` once it wears a level (`wearLevel`), dressed in `material` until
 *  its weights are. */
export function holdComponent(
  data: TerrainSamples,
  x: number,
  z: number,
  mesh: Mesh,
  material: Material,
  from: number,
): HeldComponent {
  return {
    x,
    z,
    box: Float64Array.of(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity),
    measured: unmeasured(data.grid),
    written: new Float64Array(4).fill(NaN),
    mesh,
    collider: null,
    dress: { material, textures: [] },
    level: -1,
    previous: -1,
    target: -1,
    loaded: from,
    build: null,
    kept: new Array<KeptLevel | undefined>(data.grid.levels),
  }
}

/** `held` and its keepers dressed again in what `state`'s components wear (`dressComponent`,
 *  `TerrainState.worn`), its weights `written`; its collision in the page's material. */
export function dressHeld(
  state: Pick<TerrainState, 'data' | 'material' | 'worn'>,
  held: HeldComponent,
  written = true,
) {
  // The instance it wore lets go of the textures it keeps: they are worn again, by the new one.
  if (held.dress.textures.length) releaseInstance(held.dress.material)
  held.dress = dressComponent(state.data, held, state.worn, written, held.dress.textures)
  held.mesh.material = held.dress.material
  if (held.collider) held.collider.material = state.material
  for (const kept of held.kept) if (kept) kept.keeper.material = held.dress.material
}

/** What `state`'s components wear made again — the page's material, or the copy its ground cover
 *  lays on it (`TerrainState.cover`) — and every held one dressed in it: what a new material and a
 *  grass that starts or stops covering run. */
export function wearCover(state: TerrainState) {
  state.coverMoved = false
  state.worn = state.cover?.wear(state.material) ?? state.material
  for (const held of state.held) if (held) dressHeld(state, held)
}

/** What `state`'s components wear made again where its cover moved (`TerrainState.coverMoved`): at
 *  each of its frames, so a terrain that leaves its world dresses nothing again. */
export function followCover(state: TerrainState) {
  if (state.coverMoved) wearCover(state)
}

/** Level `level` of `held` kept, its `lists` built at `place`: a hidden keeper wearing them added
 *  by `add`. */
export function keepLists(
  held: HeldComponent,
  level: number,
  place: LevelPlace,
  lists: LevelLists,
  add: (keeper: Mesh) => void,
) {
  const geometry = levelGeometry(lists, held.box)
  const keeper = markInternal(new Mesh(geometry, held.dress.material))
  keeper.visible = false
  keeper.name = `terrain keeper ${held.x},${held.z} level ${level}`
  add(keeper)
  const kept: KeptLevel = {
    level,
    place,
    lists,
    geometry,
    keeper,
    edges: new Int8Array(4).fill(OWN),
  }
  return (held.kept[level] = kept)
}

/** Side `side` of `kept` drawn against a neighbour at edge level `edge`: rewritten in place when
 *  it changed. Whether it was. */
export function edgeKept(data: TerrainSamples, kept: KeptLevel, side: number, edge: number) {
  const wanted = edge > kept.level ? edge : OWN
  if (kept.edges[side] === wanted) return false
  collapseSide(data, kept.lists, kept.place, side, wanted === OWN ? kept.level : wanted)
  kept.edges[side] = wanted
  return true
}

/**
 * Each side of `kept` collapsed onto a coarser edge that reads a sample of `region` (`[x0, z0, x1,
 * z1]`) — a position on its line, or a normal on the edge's grid, `2^edge` samples about it, along
 * and across — collapsed again: after a write of `region`, which `rewriteRegion` wrote at the
 * level's own grid, `2^level` samples about it alone. Whether any was.
 */
export function edgesAgain(data: TerrainSamples, kept: KeptLevel, region: ArrayLike<number>) {
  const { x, z } = kept.place,
    size = data.grid.grain
  let again = false
  for (let side = 0; side < 4; side++) {
    const edge = kept.edges[side]
    if (edge === OWN) continue
    // Sides 0 and 2 run along x at z and z + size, sides 1 and 3 along z at x + size and x.
    const alongX = side % 2 === 0,
      reach = 1 << edge,
      from = alongX ? x : z,
      line = side === 0 ? z : side === 1 ? x + size : side === 2 ? z + size : x
    const a0 = alongX ? region[0] : region[1],
      a1 = alongX ? region[2] : region[3],
      c0 = alongX ? region[1] : region[0],
      c1 = alongX ? region[3] : region[2]
    if (a1 < from - reach || a0 > from + size + reach || c1 < line - reach || c0 > line + reach)
      continue
    collapseSide(data, kept.lists, kept.place, side, edge)
    again = true
  }
  return again
}

/** `kept`'s triangles read again — holes written —: a new list, which the world cuts anew, the
 *  level drawn as it was until its new pages are resident. */
export function holesKept(data: TerrainSamples, kept: KeptLevel) {
  const indices = levelIndices(data, kept.place)
  kept.lists.indices = indices
  kept.geometry.setIndex(new BufferAttribute(indices, 1))
}

/** `kept`'s lists told written: the world reads them again and uploads what moved. */
export const touchKept = (kept: KeptLevel) => {
  kept.geometry.attributes.position.needsUpdate = true
}

/** Level `level` of `held` let go: its keeper leaves, its resource with the last mesh wearing it. */
export function dropLevel(held: HeldComponent, level: number) {
  const kept = held.kept[level]
  if (!kept) return
  kept.keeper.removeFromParent()
  held.kept[level] = undefined
}
