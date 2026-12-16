import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { checkedRegion, componentRank, holdsComponent, terrainRefusal } from './grid.ts'
import type { TerrainGrid, TerrainRegion } from './grid.ts'
import { terrainSamples, type TerrainSamples } from './samples.ts'
import { terrainState, type TerrainState, type TerrainStreamingEvent } from './state.ts'
import { setComponent, writeHeights, writeHoles, writeOffsets, writeWeights } from './edits.ts'
import { checkedRange, checkedShape } from './shape.ts'
import {
  checkedPhysicalMaterial,
  dominantLayer,
  quadAt,
  readLayerWeights,
  type TerrainLayer,
  type TerrainPhysicalMaterial,
  type TerrainSurface,
} from './layers.ts'
import { blendLayers, type Pin } from './layerBlend.ts'
import { wearCover } from './component.ts'
import { colliderMaterialsMoved } from './collision.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { unload } from './frame.ts'
import { exportMeshes, savedTerrain } from './saved.ts'
import {
  componentUnder,
  drawsAt,
  groundUnder,
  solidAbandoned,
  solidAbandonedRefusal,
  solidWait,
} from './ground.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'

/** Scratch of `Terrain.heightAt` and `solidAt`: the terrain's world matrix inverted, and the ground
 *  met — its world height, then its local x and z. */
const inverse = new Float64Array(16),
  ground = new Float64Array(3)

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
  /** Metres from a streaming source — every view's eye while the camera is one
   *  (`worldStreamingCameraSource`), each shape of each source the page added that asks the cells
   *  activated (`world.partition()`, `addSource`), times its `rangeScale` or its own `radius` —
   *  past which a component is let go, seen from above; `Infinity` holds them all. Left out,
   *  `Infinity`. */
  loadingRange?: number
  /** Its painted layers, at most 16: a weight a sample each, unpainted at first. @defaultValue [] */
  layers?: readonly TerrainLayer[]
  /** What its quads are made of where no layer dominates (`TerrainLayer.physicalMaterial`).
   *  Left out, the world's default matter. */
  physicalMaterial?: TerrainPhysicalMaterial
  /** Whether its components are solid: each held one a static height field body of its samples,
   *  its holes passed through (`PhysicsHeightField`). @defaultValue true */
  collision?: boolean
}

/** The state of each terrain, which its frame reads (`frameTerrain`). */
const states = new WeakMap<Terrain, TerrainState>()

/** The state of `terrain`. */
export const stateOf = (terrain: Terrain) => states.get(terrain)!

/** The state of `land` where it is a terrain, none for anything else: what grows on a terrain reads
 *  (`grass/grassCode.ts`, through the terrain's family), no member of the node's public shape. */
export const heldStateOf = (land: unknown) => states.get(land as Terrain)

/** Every component of the terrain `state` holds let go — its meshes, resources and bodies —, its
 *  frames no longer followed: what it releases as it leaves its world, or as its module stops
 *  (`terrainCode.ts`), its samples and what was written into them kept. */
export function releaseTerrain(state: TerrainState) {
  for (const held of state.held) if (held) unload(state, held)
  // What its grass laid on its surface goes with what wore it: no copy of the page's material is
  // made again for components let go.
  state.cover?.end()
  state.cover = null
  state.worn = state.material
  state.coverMoved = false
  state.detach?.()
  state.detach = null
}

/**
 * A TERRAIN: a height field cut into components, each drawn as a mesh of the level of detail its
 * screen size asks (`lod.ts`), its sides stitched to its neighbours' whatever their levels
 * (`switching.ts`), loaded and let go by distance (`streaming.ts`). Every component is a dynamic
 * geometry of the world (`../../session/world/dynamic/dynamic.ts`): a write of heights uploads the
 * vertices it moved, in place, and nothing is cut again. Its components and keepers hang under it:
 * moved, turned or scaled, the terrain carries them.
 */
export class Terrain extends Group {
  /** Always `true`: tells a terrain apart from any other node. */
  readonly isTerrain = true as const
  /** Its grid: components, quads a side (`grain`), metres a quad (`quad`), levels a component
   *  draws at, samples along x and z. */
  readonly grid: TerrainGrid
  constructor(options: TerrainOptions, drawnFrom: (mesh: Mesh) => object | undefined) {
    super()
    this.type = 'Terrain'
    const { grid, layers, physicalMaterial } = checkedShape(options)
    this.grid = grid
    const material = options.material ?? new Material('meshStandard')
    const data: TerrainSamples = terrainSamples(grid, options.heights, layers)
    data.physicalMaterial = physicalMaterial
    states.set(this, terrainState(data, this, material, drawnFrom, options.collision ?? true))
    this.loadingRange = options.loadingRange ?? Infinity
  }
  /** Metres from a streaming source past which a component is let go (`TerrainOptions`). */
  get loadingRange() {
    return stateOf(this).loadingRange
  }
  set loadingRange(range: number) {
    const state = stateOf(this)
    state.loadingRange = checkedRange(range)
    state.pending = true
  }
  /** What every component wears; set another to dress them all. */
  get material(): Material {
    return stateOf(this).material
  }
  set material(material: Material) {
    const state = stateOf(this)
    state.material = material
    wearCover(state)
  }
  /** Its painted layers, in order (`TerrainOptions.layers`). */
  get layers(): readonly TerrainLayer[] {
    return stateOf(this).data.layers
  }
  /** Writes the weights (0 to 1, row by row along x) of layer `layer` over the samples of
   *  `region`, taken as painted: a page painting weight-blended layers keeps a sample's weights
   *  summing to 1. The components over them read them at the next frame. */
  writeWeights(layer: number, region: TerrainRegion, weights: ArrayLike<number>) {
    writeWeights(stateOf(this), layer, region, weights)
  }
  /** The weights (0 to 1) of layer `layer` over the samples of `region`, row by row along x. */
  readWeights(layer: number, region: TerrainRegion) {
    return readLayerWeights(stateOf(this).data, layer, region)
  }
  /** Mixes `inputs`, one wire a layer by its rank — a mask's left out or `undefined`, never read
   *  (`TerrainLayer.mask`) —, in material graph `g` by the weights this terrain paints; `heights`
   *  are the height-blended layers' height inputs. A material whose graph mixes them, set as the
   *  terrain's `material`, is worn by each component with its own weights. A layer drawn without
   *  its input is refused by name (`INVALID_TERRAIN`). */
  blendLayers(
    g: MaterialGraph,
    inputs: readonly (Pin | undefined)[],
    heights?: readonly (Pin | undefined)[],
  ) {
    return blendLayers(g, this.layers, inputs, heights)
  }
  /** What its quads are made of where no layer dominates and their component names nothing. */
  get physicalMaterial(): TerrainPhysicalMaterial | undefined {
    return stateOf(this).data.physicalMaterial
  }
  set physicalMaterial(material: TerrainPhysicalMaterial | undefined) {
    const { data, held } = stateOf(this)
    data.physicalMaterial = checkedPhysicalMaterial(material)
    for (const h of held) if (h?.collider) colliderMaterialsMoved(data, h.collider, h.x, h.z)
  }
  /** What the quads of component `(x, z)` no layer dominates are made of, over the terrain's;
   *  `undefined` the terrain's again. */
  setComponentPhysicalMaterial(
    x: number,
    z: number,
    material: TerrainPhysicalMaterial | undefined,
  ) {
    const { data, held } = stateOf(this)
    if (!holdsComponent(data.grid, x, z))
      throw terrainRefusal(`no component at ${x}, ${z}`, { x, z })
    const rank = componentRank(data.grid, x, z),
      collider = held[rank]?.collider
    data.componentMaterials[rank] = checkedPhysicalMaterial(material)
    if (collider) colliderMaterialsMoved(data, collider, x, z)
  }
  /** What the terrain is made of under local point `(x, z)` (metres): its quad, the layer
   *  dominating it (`TerrainLayer.minimumWeight`), and that layer's physical material, else its
   *  component's, else the terrain's; `null` off the terrain and where it has nothing — a hole, an
   *  absent component —, which a ray or a body passes. */
  surfaceAt(x: number, z: number): TerrainSurface | null {
    const { data } = stateOf(this)
    const quad = quadAt(data, x, z)
    if (!quad || data.holes[quad[1] * (this.grid.samplesX - 1) + quad[0]]) return null
    const component = componentRank(
      this.grid,
      Math.floor(quad[0] / this.grid.grain),
      Math.floor(quad[1] / this.grid.grain),
    )
    if (!data.present[component]) return null
    const layer = dominantLayer(data, quad[0], quad[1])
    return {
      quad,
      layer,
      name: data.layers[layer]?.name,
      physicalMaterial:
        data.layers[layer]?.physicalMaterial ??
        data.componentMaterials[component] ??
        data.physicalMaterial,
    }
  }
  /**
   * The height in the world of the ground the terrain draws under world point `(x, z)` (metres):
   * where the world's vertical through it meets the surface, the terrain moved, turned and scaled
   * as it stands (its world matrix). The surface is its samples' at its finest level, each quad two
   * triangles cut as its meshes and its collision cut them — the one its bodies and the character
   * stand on; a coarser level drawn far away lies within the world's `pixelError` of it, and the
   * samples' horizontal offsets are left out, as the collision leaves them. Read from its samples,
   * whether its component is loaded yet or not: a write of heights is read at once. `undefined` off
   * the terrain, over a hole and over an absent component — where nothing is drawn —, and under a
   * terrain stood on its side. Allocates nothing.
   * @example
   * const y = land.heightAt(120, 80)
   * if (y !== undefined) tree.position.set(120, y, 80)
   */
  heightAt(x: number, z: number): number | undefined {
    const { data } = stateOf(this)
    return this.#under(data, x, z) && drawsAt(data, ground[1]!, ground[2]!) ? ground[0] : undefined
  }
  /**
   * Resolves once the terrain is solid under world point `(x, z)`: the collision of the component
   * there is in the scene, its body made at the physics' next frame, before its next step — what a
   * character or a body set down there waits for so as not to fall through ground not loaded yet.
   * At once where it is already; otherwise when the streaming loads it, an absent component waiting
   * until it is present and loaded. A hole there stays passed through. Refused
   * (`INVALID_TERRAIN`) at once off the terrain and on a terrain made with `collision: false`; on
   * `dispose`, `destroy` or its world's `dispose` before it is solid, and at once when asked after
   * them. The terrain module switched off keeps the wait: switched on again, it loads the collision
   * and the promise resolves. Costs nothing a frame while nothing waits.
   * @example
   * await land.solidAt(start.x, start.z)
   * hero.position.set(start.x, land.heightAt(start.x, start.z)!, start.z)
   */
  solidAt(x: number, z: number): Promise<void> {
    const state = stateOf(this)
    if (state.left) return Promise.reject(solidAbandonedRefusal())
    if (!state.collision)
      return Promise.reject(terrainRefusal('made with `collision: false`, it is never solid'))
    if (!this.#under(state.data, x, z))
      return Promise.reject(terrainRefusal(`no ground under ${x}, ${z}`, { x, z }))
    return solidWait(state, componentUnder(state.data, ground[1]!, ground[2]!))
  }
  /** The ground of `data` under world `(x, z)` into `ground` (`groundUnder`), its world matrix
   *  read as it stands now; whether it lies on the terrain. */
  #under(data: TerrainSamples, x: number, z: number) {
    this.updateWorldMatrix(true, false)
    invertMatrix4(inverse, this.matrixWorld.elements)
    return groundUnder(ground, data, inverse, x, z)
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
  /** Writes each sample's horizontal offset in metres over `region`, x then z a sample: drawn
   *  where it moves the sample; its collision stays on the grid. */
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
   *  longer followed, what grows on it ending with it at once. */
  dispose() {
    this.#leave()
    this.removeFromParent()
  }
  /** Destroyed, alone or with a node above it (`destroy`): it leaves its world as `dispose` makes
   *  it leave, never a frame of it on a node destroyed; what grows on it ends with it at once,
   *  whether its module runs or not. */
  protected override _destroying() {
    this.#leave()
  }
  /** Every component let go, its frames no longer followed, its world's terrains forgetting it. */
  #leave() {
    const state = stateOf(this)
    // What grows on it ends with it, whether its module runs or not.
    for (const grass of [...state.grasses]) grass.dispose()
    solidAbandoned(state)
    releaseTerrain(state)
    state.forget?.()
    state.forget = null
  }
  /** @internal What a saved scene writes of it (`../../session/saved/write.ts`, `savedTerrain`). */
  _saved() {
    return savedTerrain(stateOf(this))
  }
  /** @internal What an export writes of it: each present component at its finest
   *  (`../gltfExport/export.ts`, `exportMeshes`). */
  _exportMeshes() {
    return exportMeshes(stateOf(this))
  }
}
