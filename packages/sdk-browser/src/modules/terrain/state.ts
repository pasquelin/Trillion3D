import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import type { HeldComponent } from './component.ts'
import type { TerrainSamples } from './samples.ts'
import type { SolidWaiter } from './ground.ts'
import type { FrameClock } from '../../geometry/integration/frameBudget.ts'
import { reportUncaught } from '../../session/thrown.ts'

/** A terrain's components by rank, each held or not (`undefined`), and how many times one was held
 *  or let go, or began drawing a level (`revision`): a reader of which are drawn — held at a level,
 *  `HeldComponent.level` from -1 to 0 or more — reads them again only once it moved
 *  (`grass/blades/groundClipmap.ts`, `GroundHeld`). */
export type HeldComponents = (HeldComponent | undefined)[] & { revision: number }

/** What a page's streaming listener threw, which the terrain goes past (`reportUncaught`). */
const reportStreamingThrown = (error: unknown) =>
  reportUncaught("A terrain's streaming listener threw; the terrain went on", error)

/** Tells the listeners of the terrain `state` holds that a component was loaded or let go, from
 *  inside the engine's own work — a frame, its module's stop, a world's end —: what one throws is
 *  reported and the next told all the same (`Listeners.tell`), as the physics tells its handlers,
 *  so a page's throw never stops the work that told it. */
export const tellStreaming = (state: TerrainState, event: TerrainStreamingEvent) =>
  state.streaming.tell(reportStreamingThrown, event)

/** A component loaded or let go by the streaming (`Terrain.onStreaming`). */
export type TerrainStreamingEvent = {
  /** The component's place on the grid, along x and z. */
  readonly x: number
  /** The component's place on the grid along z. */
  readonly z: number
  /** Whether it was loaded (drawn and solid) or let go (neither). */
  readonly loaded: boolean
}

/** What the world tells a terrain of a view it draws — the main one, or one beside it
 *  (`world.addView`): its eye in world space, the scale of an error on its screen (`lod.ts`,
 *  `lodScale`) and whether it is a perspective one. */
export type TerrainView = {
  readonly eye: ArrayLike<number>
  readonly scale: number
  readonly perspective: boolean
}

/** What lays a grass's ground cover on a terrain's material (`TerrainState.cover`). */
export interface TerrainCover {
  /** What the components wear for the page's `material`: a copy of it that covers, or itself. */
  wear(material: Material): Material
  /** Lets go of the copy and of the page's material: the terrain lets its components go. */
  end(): void
}

/**
 * WHAT A TERRAIN HOLDS BETWEEN FRAMES: its samples, the components it holds and the views it last
 * chose their levels for; `pending` keeps the frames choosing while a write or a hand-over has
 * not settled, `edges` names the components whose sides are to be drawn again.
 */
export type TerrainState = {
  readonly data: TerrainSamples
  /** The page's material (`Terrain.material`): what it gave, what its collision wears. */
  material: Material
  /** What its components wear: `material`, or the copy of it its grass's ground cover lays the
   *  bottom of the blades' canopy on (`cover`); made again by `wearCover`. */
  worn: Material
  /** What lays the grass's ground cover on `material` (`grass/groundCover.ts`), none while no
   *  blades grow on it. */
  cover: TerrainCover | null
  /** Whether what its components wear is to be made again (`followCover`): a grass that starts
   *  or stops covering, or a change of the page's material its copy cannot follow in place — done
   *  at its next frame, none once it leaves its world. */
  coverMoved: boolean
  /** The node its meshes hang under: the terrain itself. */
  readonly root: Object3D
  readonly held: HeldComponents
  loadingRange: number
  /** Whether its held components are solid (`collision.ts`). */
  readonly collision: boolean
  /** The views last chosen for, five numbers each — whether perspective, the scale, the local eye —,
   *  written each frame; `viewCount` of them. */
  views: Float64Array
  viewCount: number
  /** The streaming sources, local `(x, z, reach)` triples — the views' eyes first while the camera
   *  is a source, then the shapes of the page's own sources (`world.partition()`,
   *  `../terrain/frame.ts`) —, written each frame; `sourceCount` of them. A source that moved,
   *  came, went or reaches otherwise is a moved view. */
  sources: Float64Array
  sourceCount: number
  pending: boolean
  /** The frames it worked at — a view or a source moved, a write or a build waited —: what grows on
   *  it looks again at each (`fieldFrame`, `grass/grassField.ts`), a still terrain's still. */
  worked: number
  readonly edges: Uint8Array
  /** The resource the world draws a mesh from now, none while it draws it from no row
   *  (`../../session/world/drawnFrom.ts`): a mesh is handed over to its level once drawn from the
   *  resource that level's keeper is drawn from. */
  readonly drawnFrom: (mesh: Mesh) => object | undefined
  readonly streaming: ReturnType<typeof createListeners<[event: TerrainStreamingEvent]>>
  /** What lets go of the world it is bound to (`createTerrain`), none while unbound — its module
   *  off included. */
  detach: (() => void) | null
  /** What takes it out of its world's terrains, which its module builds and releases
   *  (`WorldTerrains`, `createTerrain`), once it leaves its world; none where no world holds it. */
  forget: (() => void) | null
  /** The budget its world's terrains build in, and what grows on them (`grass/grassCode.ts`):
   *  none while unbound. */
  clock: FrameClock | null
  /** What grows on it (`grass/grassCode.ts`): its end is theirs, whatever runs. */
  readonly grasses: Set<{ dispose(): void }>
  /** What waits for a component's collision, by its rank (`Terrain.solidAt`, `ground.ts`): none
   *  while nothing waits, so a load costs one test. */
  solid: Map<number, SolidWaiter[]> | null
  /** Whether it left its world for good (`solidAbandoned`): never solid again, so what would wait
   *  for its collision is refused at once. */
  left: boolean
}

/** The state of a terrain of `data`, under `root`, drawn in `material`, solid if `collision`. */
export function terrainState(
  data: TerrainSamples,
  root: Object3D,
  material: Material,
  drawnFrom: (mesh: Mesh) => object | undefined,
  collision = true,
): TerrainState {
  const count = data.grid.componentsX * data.grid.componentsZ
  return {
    data,
    material,
    worn: material,
    cover: null,
    coverMoved: false,
    root,
    held: Object.assign(new Array<HeldComponent | undefined>(count), { revision: 0 }),
    loadingRange: Infinity,
    collision,
    views: new Float64Array(5),
    viewCount: 0,
    sources: new Float64Array(3),
    sourceCount: 0,
    pending: true,
    worked: 0,
    edges: new Uint8Array(count),
    drawnFrom,
    streaming: createListeners<[event: TerrainStreamingEvent]>(),
    detach: null,
    forget: null,
    clock: null,
    grasses: new Set(),
    solid: null,
    left: false,
  }
}
