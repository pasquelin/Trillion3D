import type { WaterSurface } from '../../fluids/waterSurface.ts'
import type { Object3D } from './object3d.ts'

/** What a node reports to the world it hangs in: a pose moved, the tree changed, a content changed. */
export interface SceneLink {
  /** The world's water where no waves carry it, its time the world's water's; `hold` tells the world
   *  a mesh is drawn as it, whose fine ripples its frames then move. A link without it has none. */
  readonly flatWater?: {
    readonly surface: WaterSurface
    /** The surface of the water the page set, whose time is the same one; none without one. */
    readonly sea: WaterSurface | null
    hold(node: Object3D): void
  }
  /** A node moved. */ pose(node: Object3D): void
  /** A frame is asked and nothing moved yet: what a sequence asks as its head starts or jumps, the
   *  writes of its tracks telling what they move. A link without it draws none for it. */
  frame?(): void
  /** Many nodes moved at once, written straight into their tree (the physics' bodies): told once. */
  posed(nodes: readonly Object3D[]): void
  /** A node gained or lost children. */ structure(node: Object3D): void
  /** A node entered this world: told once for each node of the subtree an add brings in, so one
   *  that left and came back in the same burst has its children read again — those it gained while
   *  out of the world included. A node the world never knew is read with its parent. One given from
   *  a parent of this world to another is told too: after its `pose` by an `add`, before it by an
   *  `attach`, whose pose kept comes last. */
  entered?(node: Object3D): void
  /** A node's shape or material changed. */ content(node: Object3D): void
  /** Only the picture a light holds was written in place (a rect light's `sourceTexture`, its
   *  `needsUpdate`): the light's record is as it was, the picture is handed again. A link without
   *  it is told `content`. */
  picture?(node: Object3D): void
  /** Only the values written to the parameters of the graph a node's material wears changed
   *  (`GraphStore.set`, a parameter collection's write): no program, no field. A link without it
   *  is told `content`. */
  values?(node: Object3D): void
  /** A node's `castShadow` or `castsShadowMaps` changed: nothing moved. */
  shadow?(node: Object3D): void
  /** A compiled model's `collision` or a group's `physics` changed: nothing drawn changes, the
   *  physics reads it again. */
  collision?(node: Object3D): void
  /** Placements `from` to `to` of an instanced mesh were written, or drawn or no longer drawn as
   *  its `count` moved: their rows are written again before the next frame. */
  instances?(node: Object3D, from: number, to: number): void
  /**
   * The row `node` is drawn from, or `null` when it holds none: sixteen column-major floats at
   * `row * 16` of `batch.rows.matrices`, read in place by the renderer. An owner placing nodes by
   * the thousand (the physics) writes their world matrices there itself, valid while `seatEpoch`
   * stands, and names the rows it wrote through `placed`.
   */
  seat?(node: Object3D): {
    readonly batch: { readonly rows: { readonly matrices: Float64Array } | null }
    readonly row: number
  } | null
  /** Moves whenever a row is taken, freed or reallocated — but a merged cell's own — or a node
   *  changes parent: every `seat` answer before it is stale. */
  seatEpoch?(): number
  /** Rows `from` to `to` of `batch`, every one, were written through `seat`: drawn at the next
   *  frame. An owner writing rows apart names each run, never the rows between. */
  placed?(batch: object, from: number, to: number): void
}
