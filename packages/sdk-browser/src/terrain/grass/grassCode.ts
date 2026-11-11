import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { World } from '../../session/world/world.ts'
import { worldPartsOf } from '../../session/world/session.ts'
import { families } from '../../session/host/families.ts'
import { markHelper, markInternal } from '../../session/world/helperMark.ts'
import type { Terrain } from '../terrain.ts'
import { checkedGrass, type TerrainGrassOptions } from './grassOptions.ts'
import { createField, dropField, fieldDensity, fieldFrame, type GrassField } from './grassField.ts'

/**
 * THE TERRAIN GRASS FAMILY: the code of `terrain.grass`, a chunk of its own that a page growing no
 * grass never downloads (`../../session/host/families.ts`).
 */

/**
 * GRASS GROWN ON A TERRAIN WHERE A LAYER IS PAINTED (`terrain.grass`), as the reference's landscape
 * grass type: each variety laid on each component — cut into subsections past 65 536 copies —
 * on a jittered grid or a Halton sequence of its density, each point kept where the layer's weight
 * is not below a number drawn, set on the terrain's surface, scaled, turned and aligned as drawn
 * from the seed of its piece (`grassBuild.ts`). A piece grows once an eye comes within 1.3 times
 * its variety's end cull distance and its component is drawn, and is let go past 1.4 times, the
 * nearest first, a column of its grid at a time in the world's terrain budget (`grassField.ts`); a
 * write of heights, weights or holes over a component grows its pieces again, written into the
 * copies they had where those hold them, else drawn until the new ones are: never an image
 * without them. Each piece's copies are one model's instances under `node`, a
 * child of the terrain the terrain carries: drawn, culled and faded per copy on the GPU, decoration
 * (no collision), passed by a pick and a query (`world.raycast`, `world.raycastNow`; `helpers` meets
 * it), as the reference's grass is neither selectable nor collides, never saved — the page grows its
 * grass again.
 */
export class TerrainGrass {
  /** The node its copies hang under: a child of its terrain, its pieces' instances its children. */
  readonly node: Group
  readonly #field: GrassField
  readonly #stop: () => void
  #disposed = false
  /** @internal Made by `terrain.grass` (`createGrass`). */
  constructor(field: GrassField, stop: () => void) {
    this.node = field.node
    this.#field = field
    this.#stop = stop
  }
  /** The copies grown now, every piece's. */
  get instanceCount() {
    let count = 0
    for (const piece of this.#field.pieces) count += piece.grown?.count ?? 0
    return count
  }
  /** Whether a piece within reach of an eye is still to grow: the frames go on growing it. */
  get growing() {
    return this.#field.pending
  }
  /** Lets every copy go and stops growing; its node leaves the terrain. The terrain's own
   *  `dispose` disposes it at its next frame. */
  dispose() {
    if (this.#disposed) return
    this.#disposed = true
    this.#stop()
    dropField(this.#field)
    this.node.destroy()
  }
}

/**
 * Grass of `options` grown on `land` in `world` (`TerrainGrass`), its density the world's
 * (`world.foliage.grassDensityScale`) unless it scales with none: a new density grows it anew.
 * Refused by name (`INVALID_GRASS`): a layer the terrain does not paint, a variety drawing no
 * compiled model or out of its ranges, anything but a terrain standing in a world (`terrain.create`,
 * not disposed).
 */
export function createGrass(world: World, land: Terrain, options: TerrainGrassOptions) {
  // The terrain's family arrived with the terrain: the state of a terrain it made, none else.
  const state = families.terrain.get()?.heldStateOf(land),
    clock = state?.clock
  if (!state?.detach || !clock)
    throw new EngineError('INVALID_GRASS', 'Terrain grass: a terrain standing in a world', {})
  const grass = checkedGrass(options, state.data.layers)
  const parts = worldPartsOf(world)
  const settings = grass.enableDensityScaling ? parts?.switches.settings : undefined
  // Made by its terrain for itself, never saved; passed by a pick and a query, as the reference's
  // grass is neither selectable nor collides.
  const node = markHelper(markInternal(new Group()))
  node.name = `terrain grass ${grass.name}`
  const density = settings?.get('grassDensityScale') ?? 1
  const field = createField(
    state,
    grass,
    density,
    node,
    (copies) => !!parts?.runtime.modelDrawn(copies),
  )
  const stops = [
    world.beforeFrame(() => {
      // Its terrain disposed lets it go with it.
      if (!state.detach) handle.dispose()
      else if (fieldFrame(field, clock)) world.invalidate()
    }),
    settings?.watch('grassDensityScale', (density) => {
      fieldDensity(field, density)
      world.invalidate()
    }),
  ]
  const handle = new TerrainGrass(field, () => stops.forEach((stop) => stop?.()))
  land.add(node)
  world.invalidate()
  return handle
}
