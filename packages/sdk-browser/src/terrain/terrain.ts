import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import {
  DEFAULT_TERRAIN_GRAIN,
  DEFAULT_TERRAIN_QUAD,
} from '../../../sdk-core/src/contracts/terrainOptions.ts'
import type { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import {
  checkedRegion,
  componentRank,
  holdsComponent,
  terrainGrid,
  terrainRefusal,
} from './grid.ts'
import type { TerrainGrid, TerrainRegion } from './grid.ts'
import { terrainSamples, type TerrainSamples } from './samples.ts'
import { terrainState, type TerrainState, type TerrainStreamingEvent } from './state.ts'
import { setComponent, writeHeights, writeHoles, writeOffsets } from './edits.ts'
import { unload } from './frame.ts'

/** How a terrain is made (`terrain.create`). */
export type TerrainOptions = {
  /** Components along x and along z, each a whole number above 0. */
  components: readonly [number, number]
  /** Quads along a component's side: 16, 32, 64, 128 or 256 (`TERRAIN_GRAIN` otherwise: the
   *  terrain never resamples). @defaultValue 64 */
  grain?: number
  /** Metres between two neighbouring samples. @defaultValue 1 */
  quad?: number
  /** The heights in metres, `components[0] · grain + 1` samples along x by
   *  `components[1] · grain + 1` along z, row by row along x, copied. Left out, flat at 0. */
  heights?: ArrayLike<number>
  /** What every component wears. Left out, a grey `meshStandard`. */
  material?: Material
  /** Metres from a streaming source — the view's eye, `streamingSources` — past which a
   *  component is let go, seen from above; `Infinity` holds them all. Left out, `Infinity`. */
  loadingRange?: number
}

/** The state of each terrain, which its frame reads (`frameTerrain`). */
const states = new WeakMap<Terrain, TerrainState>()

/** The state of `terrain`. */
export const stateOf = (terrain: Terrain) => states.get(terrain)!

/**
 * A TERRAIN, the reference's landscape: a height field cut into components, each drawn as a mesh
 * of the level of detail its screen size asks (`lod.ts`), its sides stitched to its neighbours'
 * whatever their levels (`switching.ts`), loaded and let go by distance (`streaming.ts`). Every
 * component is a dynamic geometry of the world (`../session/world/dynamic/dynamic.ts`): a write
 * of heights uploads the vertices it moved, in place, and nothing is cut again. Its components and
 * keepers hang under it: moved, turned or scaled, the terrain carries them.
 */
export class Terrain extends Group {
  /** Always `true`: tells a terrain apart from any other node. */
  readonly isTerrain = true as const
  /** Its grid: components, quads a side (`grain`), metres a quad (`quad`), levels a component
   *  draws at, samples along x and z. */
  readonly grid: TerrainGrid
  /** World points besides the view's eye that hold the components within `loadingRange` of them
   *  (a player): read at each frame. @defaultValue [] */
  readonly streamingSources: Vector3[] = []
  constructor(options: TerrainOptions, drawnFrom: (mesh: Mesh) => object | undefined) {
    super()
    this.type = 'Terrain'
    const grid = terrainGrid(
      options.components,
      options.grain ?? DEFAULT_TERRAIN_GRAIN,
      options.quad ?? DEFAULT_TERRAIN_QUAD,
    )
    if (options.heights && options.heights.length !== grid.samplesX * grid.samplesZ)
      throw terrainRefusal(`${grid.samplesX * grid.samplesZ} heights expected`, {
        length: options.heights.length,
      })
    this.grid = grid
    const material = options.material ?? new Material('meshStandard')
    const data: TerrainSamples = terrainSamples(grid, options.heights)
    states.set(this, terrainState(data, this, material, drawnFrom))
    this.loadingRange = options.loadingRange ?? Infinity
  }
  /** Metres from a streaming source past which a component is let go (`TerrainOptions`). */
  get loadingRange() {
    return stateOf(this).loadingRange
  }
  set loadingRange(range: number) {
    if (!(range > 0)) throw terrainRefusal('`loadingRange` is a distance above 0', { range })
    const state = stateOf(this)
    state.loadingRange = range
    state.pending = true
  }
  /** What every component wears; set another to dress them all. */
  get material(): Material {
    return stateOf(this).material
  }
  set material(material: Material) {
    const state = stateOf(this)
    state.material = material
    for (const held of state.held) {
      if (!held) continue
      held.mesh.material = material
      for (const kept of held.kept) if (kept) kept.keeper.material = material
    }
  }
  /** Writes `heights` (metres, row by row along x) over the samples of `region`: the vertices
   *  they move are uploaded in place at the next frame, nothing cut. */
  writeHeights(region: TerrainRegion, heights: ArrayLike<number>) {
    writeHeights(stateOf(this), region, heights)
  }
  /** The heights of the samples of `region`, row by row along x, into `out` when given. */
  readHeights(region: TerrainRegion, out = new Float32Array(region.width * region.depth)) {
    const { heights } = stateOf(this).data
    checkedRegion(region, this.grid.samplesX, this.grid.samplesZ, 'heights', {
      length: out.length,
      stride: 1,
    })
    for (let j = 0; j < region.depth; j++) {
      const from = (region.z + j) * this.grid.samplesX + region.x
      out.set(heights.subarray(from, from + region.width), j * region.width)
    }
    return out
  }
  /** Writes each sample's horizontal offset in metres over `region`, x then z a sample (the
   *  reference's retopology): drawn and solid where it moves the sample. */
  writeOffsets(region: TerrainRegion, offsets: ArrayLike<number>) {
    writeOffsets(stateOf(this), region, offsets)
  }
  /** Writes one flag a quad over the quads of `region`, row by row along x: a non-zero one makes
   *  its quad a hole — neither drawn nor hit —, a zero one solid again. */
  writeHoles(region: TerrainRegion, holes: ArrayLike<number>) {
    writeHoles(stateOf(this), region, holes)
  }
  /** Component `(x, z)` present, or absent: an absent component is neither drawn nor solid and
   *  costs nothing; present again, it loads at the next frame within its range. */
  setComponent(x: number, z: number, present: boolean) {
    setComponent(stateOf(this), x, z, present)
  }
  /** Whether component `(x, z)` is present (`setComponent`). */
  hasComponent(x: number, z: number) {
    const { grid, present } = stateOf(this).data
    return holdsComponent(grid, x, z) && present[componentRank(grid, x, z)] === 1
  }
  /** The level component `(x, z)` wears now, 0 its finest; -1 while it is not loaded. */
  levelOf(x: number, z: number) {
    const { grid } = stateOf(this).data
    return holdsComponent(grid, x, z)
      ? (stateOf(this).held[componentRank(grid, x, z)]?.level ?? -1)
      : -1
  }
  /** Hears each component loaded or let go by the streaming; returns its remover. */
  onStreaming(listener: (event: TerrainStreamingEvent) => void) {
    return stateOf(this).streaming.subscribe(listener)
  }
  /** Leaves its world: every component let go — its meshes, resources and bodies —, its frames no
   *  longer followed. */
  dispose() {
    const state = stateOf(this)
    for (const held of state.held) if (held) unload(state, held)
    state.detach?.()
    state.detach = null
    this.removeFromParent()
  }
}
