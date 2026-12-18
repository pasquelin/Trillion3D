import { Group, type Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import type { World } from '../../../session/world/world.ts'
import { worldPartsOf } from '../../../session/world/session.ts'
import { families } from '../../../session/host/families.ts'
import { markHelper } from '../../../session/world/helperMark.ts'
import { markInternal } from '../../../../../sdk-core/src/world/object/internalNode.ts'
import type { Terrain } from '../terrain.ts'
import type { TerrainState } from '../state.ts'
import type { TerrainLayer } from '../layers.ts'
import {
  bladesAt,
  changedBlades,
  checkedGrass,
  writtenBlades,
  type CheckedGrass,
  type GrassBladesChanges,
  type TerrainGrassOptions,
} from './grassOptions.ts'
import { createField, dropField, fieldDensity, fieldFrame } from './grassField.ts'
import type { GrassField } from './grassPieces.ts'
import { changeBlades, holdBlades, type GrassBladesEntry } from './bladesStore.ts'
import { holdGroundCover } from './groundCover.ts'
import { createMeadowPushers, type MeadowPushers, type PusherOptions } from './blades/pushersApi.ts'

/**
 * THE TERRAIN GRASS FAMILY: the code of `terrain.grass`, a chunk of its own that a page growing no
 * grass never downloads (`../../../session/host/families.ts`).
 */

/**
 * GRASS GROWN ON A TERRAIN WHERE A LAYER IS PAINTED (`terrain.grass`): each variety laid on each
 * component — cut into subsections past 65 536 copies — on a jittered grid or a Halton sequence of
 * its density, each point kept where the layer's weight is not below a number drawn, set on the
 * terrain's surface, scaled, turned and aligned as drawn from the seed of its piece
 * (`grassBuild.ts`). A piece grows once an eye comes within 1.3 times its variety's end cull
 * distance and its component is drawn, the nearest first, a column of its grid at a time in the
 * world's terrain budget (`grassField.ts`), and is let go past 1.4 times, the standing pieces looked
 * at 64 a frame once an eye moved (`grassReach.ts`); a write of heights, weights or holes over a
 * component grows its pieces again, written into the copies they had where those hold them, else
 * drawn until the new ones are: never an image without them. A variety whose model is copied no more
 * — destroyed, or found to stream by cells — is told once by name on the world's notices
 * (`grass-variety-left-out`) and left out, its copies let go; the rest grows on. Each piece's copies
 * are one model's instances under `node`, a child of the terrain the terrain carries: drawn, culled
 * and faded per copy on the GPU, decoration (no collision), passed by a pick and a query
 * (`world.raycast`, `world.raycastNow`; `helpers` meets it), never saved — the page grows its grass
 * again. The terrain module's part `grass` switched off — or the module — lets every copy go and
 * stops it growing, its handle and its node kept; switched on again, it grows anew. A variety of
 * blades grows no copy: while its grass grows it is held among the world's blades
 * (`WorldTerrains.blades`, `./bladesStore.ts`) — its terrain, its layer and its fields, frozen —,
 * which the GPU's code draws, and let go as its grass's copies are; its fields change live
 * (`setVariety`), nothing grown again.
 */
export class TerrainGrass {
  /** The node its copies hang under: a child of its terrain, its pieces' instances its children. */
  readonly node: Group
  readonly #field: GrassField
  readonly #stop: () => void
  readonly #change: (index: number, changes: GrassBladesChanges) => void
  readonly #pushers: MeadowPushers
  #disposed = false
  /** @internal Made by `terrain.grass` (`createGrass`). */
  constructor(
    field: GrassField,
    stop: () => void,
    change: (index: number, changes: GrassBladesChanges) => void,
    pushers: MeadowPushers,
  ) {
    this.node = field.node
    this.#field = field
    this.#stop = stop
    this.#change = change
    this.#pushers = pushers
  }
  /**
   * Makes `node` bend this grass's blades as a body does — a sphere of `options.radius` metres
   * about its origin, where it meets the blades between the ground and their tips (`PusherOptions`),
   * the blades laid along the way it moves and away from its path, standing back
   * up by the world's clock —: a node with no body, a page's animation or a thing it moves. The
   * world's moving bodies and the possessed character push the blades with no call. A node added
   * again takes its new radius; a node destroyed pushes no more from the next frame. Refused by
   * name (`INVALID_GRASS`): a node that is no node of the scene or is destroyed, a radius that is
   * not metres above 0, at most 8, a grass disposed.
   */
  addPusher(node: Object3D, options: PusherOptions) {
    if (this.#disposed)
      throw new EngineError('INVALID_GRASS', 'Terrain grass: a disposed grass takes no pusher', {})
    this.#pushers.add(node, options)
  }
  /** `node` bends this grass's blades no more (`addPusher`): whether it did. */
  removePusher(node: Object3D) {
    return this.#pushers.remove(node)
  }
  /**
   * Changes the variety of blades the page wrote at rank `index` of `varieties`: `changes` laid
   * over it as if the page had written it so (`GrassBladesChanges`: a field left out keeps its
   * value, one given as `undefined` goes back to its default; `blades` field by field) — its shape,
   * colours, light, density, distances, shadows, `heightLayer` —, live: no blade is grown again, no
   * clipmap sent again; the world's blades (`EngineContext.grassBlades`) hold its new fields from
   * the next frame, their `revision` one more. Refused by name (`INVALID_GRASS`), nothing changed,
   * as its grass's making refuses a field — out of its range, of a variety of copies, a
   * `heightLayer` its terrain does not paint —, and: an `index` naming none of its varieties, a
   * variety of copies (grown again with its grass), `layer` (its grass's: grow the grass again),
   * a grass disposed.
   */
  setVariety(index: number, changes: GrassBladesChanges) {
    if (this.#disposed)
      throw new EngineError('INVALID_GRASS', 'Terrain grass: a disposed grass changes no more', {
        index,
      })
    this.#change(index, changes)
  }
  /** The copies grown now, every standing piece's — a variety of blades grows none, the GPU drawing
   *  them. Copies the page destroyed itself under `node`
   *  count as none: no world draws them, though their piece stands until it is let go or grown
   *  again. */
  get instanceCount() {
    const { standing } = this.#field
    let count = 0
    for (let k = 0; k < standing.length; k++) {
      const grown = standing[k]!.grown
      if (grown?._alive) count += grown.count
    }
    return count
  }
  /** Whether work is left — a piece within reach of an eye still to grow, outgrown copies waiting
   *  for their successors, or standing pieces still to look at since an eye moved —: the frames go
   *  on. */
  get growing() {
    return this.#field.pending
  }
  /** Lets every copy go — those standing and the outgrown ones waiting, each destroyed once —, lets
   *  its blades go from the world's and stops growing; its node is destroyed with it. A second
   *  call does nothing. Its terrain disposed or destroyed disposes it, its node destroyed ends it
   *  (`_end`), at once, whether its module runs or not. */
  dispose() {
    this._end()
    if (this.node._alive) this.node.destroy()
  }
  /** @internal Every copy let go and its growing stopped, its node left to what ends it: what its
   *  node's destruction runs (`GrassNode`). A second call does nothing. */
  _end() {
    if (this.#disposed) return
    this.#disposed = true
    this.#stop()
    this.#pushers.clear()
    dropField(this.#field)
  }
}

/** The node a grass's copies hang under: destroyed — by the page, or with a node above it —, it
 *  ends its grass (`TerrainGrass._end`), told before its copies are walked. */
class GrassNode extends Group {
  /** Its grass, once it is made (`createGrass`). */
  grass: TerrainGrass | null = null
  protected override _destroying() {
    this.grass?._end()
  }
}

/** What the world's parts are, a stand-in's none, and the settings a grass hears its density in. */
type Parts = ReturnType<typeof worldPartsOf>
export type Settings = NonNullable<Parts>['switches']['settings']

/** The field of `grass` on the terrain `state` holds at `density`, its copies hung under `node`,
 *  `parts` telling whether the world draws a piece's copies and hearing a variety left out. */
function grassField(
  state: TerrainState,
  grass: CheckedGrass,
  density: number,
  node: GrassNode,
  parts: Parts,
) {
  return createField(state, grass, density, node, {
    drawn: (copies) => !!parts?.runtime.modelDrawn(copies),
    // Told once a variety, on the world's notices: what cannot grow is left out, the rest grows.
    leftOut: (variety, reason) =>
      parts?.diagnostic.notices.say(
        'grass-variety-left-out',
        `Terrain grass "${grass.name}": variety ${variety} is left out, its model copied no more ` +
          `(${reason}); the rest grows on`,
        { kind: 'warning', grass: grass.name, variety, reason },
      ),
  })
}

/** What grows the grass of `field` at `first`'s density and stops it: `grow` follows its frames in
 *  its terrain's budget, which its terrain's module may have made anew, hears the density — a
 *  density written while it did not grow laid out first — and holds its varieties of blades among
 *  the world's (`blades`, none in a world of no modules, a stand-in, whose images draw none), their
 *  ground cover laid on its terrain's surface (`holdGroundCover`, the world's density read from
 *  `foliage`); `stop` follows neither and lets them go. */
function grassLife(
  world: World,
  state: TerrainState,
  field: GrassField,
  settings: Settings | undefined,
  first: number,
  blades: ReturnType<typeof bladesOf>,
  foliage: Settings | undefined,
) {
  let density = first
  let stops: ((() => void) | undefined)[] = []
  const grow = () => {
    const now = settings?.get('grassDensityScale') ?? 1
    if (now !== density) fieldDensity(field, (density = now))
    stops = [
      world.beforeFrame(() => {
        if (fieldFrame(field, state.clock!)) world.invalidate()
      }),
      settings?.watch('grassDensityScale', (written) => {
        fieldDensity(field, (density = written))
        world.invalidate()
      }),
      blades.store && holdBlades(blades.store, blades.entries),
      blades.store && holdGroundCover(world, state, foliage, blades.entries),
    ]
  }
  const stop = () => {
    stops.forEach((end) => end?.())
    stops = []
  }
  return { grow, stop }
}

/** `life` held among the world's terrains (`parts`'), which the module's grass part grows and
 *  releases — its `field` let go as it is released —, grown at once where the part runs or the
 *  world has no modules (a stand-in), which grows it for good; returns what forgets it. */
function heldGrass(
  world: World,
  parts: Parts,
  life: ReturnType<typeof grassLife>,
  field: GrassField,
) {
  const { grow, stop } = life
  const terrains = parts?.modules?.terrains
  const forget = terrains?.holdGrass({
    grow() {
      grow()
      world.invalidate()
    },
    release() {
      stop()
      dropField(field)
    },
  })
  if (!terrains || terrains.grass) grow()
  return forget
}

/** The varieties of blades of `grass` on `land` as the world's blades hold them (`entries`), and
 *  that store (`parts`', `WorldTerrains.blades`), none in a world of no modules (a stand-in). */
function bladesOf(
  land: Terrain,
  state: TerrainState,
  grass: CheckedGrass,
  parts: Parts,
  pushers: MeadowPushers,
) {
  const store = parts?.modules?.terrains?.blades
  const entries = grass.blades.map((variety): GrassBladesEntry => ({
    land,
    samples: state.data,
    layer: grass.layer,
    grass: grass.name,
    variety,
    pushers,
  }))
  return { store, entries }
}

/** What changes the variety of blades of `options` at a rank (`TerrainGrass.setVariety`): checked
 *  over its fields as last written (`changedBlades`), its entry's variety replaced
 *  (`changeBlades`) — the store's `revision` one more where it holds it — and `world` drawn again. */
function bladesChanger(
  world: World,
  layers: readonly TerrainLayer[],
  scaled: boolean,
  written: ReturnType<typeof writtenBlades>,
  { store, entries }: ReturnType<typeof bladesOf>,
) {
  // A rank `bladesAt` lets through is a variety of blades: one of these entries.
  const byRank = new Map(entries.map((entry) => [entry.variety.rank, entry]))
  return (index: number, changes: GrassBladesChanges) => {
    const next = changedBlades(bladesAt(index, written), changes, index, scaled, layers)
    written[index] = next.written
    changeBlades(store, byRank.get(index)!, next.checked)
    world.invalidate()
  }
}

/**
 * Grass of `options` grown on `land` in `world` (`TerrainGrass`), its density the world's
 * (`world.foliage.grassDensityScale`) unless it scales with none: a new density grows it anew.
 * Its varieties of blades are held among the world's blades while it grows (`grassLife`), never
 * grown here.
 * Refused by name (`INVALID_GRASS`): a layer the terrain does not paint, a variety drawing neither
 * a compiled model nor blades, a field of the other kind of variety, a field out of its range or of
 * another kind — a range no list of two ordered numbers, a colour no three numbers from 0 to 1, a
 * flag not `true` or `false`, a `name` no text —, anything but a terrain standing in a world
 * (`terrain.create`, not disposed).
 */
export function createGrass(world: World, land: Terrain, options: TerrainGrassOptions) {
  // The terrain's family arrived with the terrain: the state of a terrain it made, none else.
  const state = families.terrain.get()?.heldStateOf(land)
  if (!state?.detach || !state.clock)
    throw new EngineError('INVALID_GRASS', 'Terrain grass: a terrain standing in a world', {})
  const grass = checkedGrass(options, state.data.layers)
  // Copied before anything grows: a throw past this point would leave grass no handle can stop.
  const written = writtenBlades(options.varieties)
  const parts = worldPartsOf(world)
  const foliage = parts?.switches.settings
  const settings = grass.enableDensityScaling ? foliage : undefined
  // Made by its terrain for itself, never saved; passed by a pick and a query.
  const node = markHelper(markInternal(new GrassNode()))
  node.name = `terrain grass ${grass.name}`
  const density = settings?.get('grassDensityScale') ?? 1
  const field = grassField(state, grass, density, node, parts)
  const pushers = createMeadowPushers()
  const blades = bladesOf(land, state, grass, parts, pushers)
  const life = grassLife(world, state, field, settings, density, blades, foliage)
  const forget = heldGrass(world, parts, life, field)
  const change = bladesChanger(
    world,
    state.data.layers,
    grass.enableDensityScaling,
    written,
    blades,
  )
  const handle = new TerrainGrass(
    field,
    () => {
      life.stop()
      forget?.()
      state.grasses.delete(handle)
    },
    change,
    pushers,
  )
  // Its terrain's end is its end (`Terrain.dispose`), its node's too (`GrassNode`).
  state.grasses.add(handle)
  node.grass = handle
  land.add(node)
  world.invalidate()
  return handle
}
