/**
 * THE MATERIAL SLOTS OF A COMPILED MODEL, AND WHAT ONE PLACEMENT WEARS IN THEM: a slot per material
 * of the mesh, an override per placement, the mesh's own where none is set.
 *
 * A slot is a material of the model's table that one of its drawn meshes wears, named by its rank
 * there — the id `world.materials()` lists it by — and its name in the file. A placement keeps the
 * page's material for each slot it dresses (`PlacementMaterials`), hears it while in a world, and
 * tells its world when one is set or written: the world draws the placement's meshes of that slot
 * from a variant of their source that wears it (`placedMaterials.ts`), the other placements left
 * as they are.
 */
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'
import { tableRankOf } from '../../../scene/host/prepared/materials.ts'
import { meshes } from '../../../scene/meshes.ts'
import type { ModelRecord } from './loadedModel.ts'

/** A material slot of a compiled model, and what this placement wears in it. */
export interface ModelMaterialSlot {
  /** Its rank in the model's material table: the id `world.materials()` lists it by. */
  readonly index: number
  /** Its name in the file, `''` for none. */
  readonly name: string
  /** What this placement wears in it (`setMaterial`), `null` for the file's material. */
  readonly material: Material | null
}

/** The slots of each record, by rank, made once. */
const slotsOf = new WeakMap<ModelRecord, readonly { index: number; name: string }[]>()

/** The slots `record`'s drawn meshes wear, by rank: each table material one of them wears. */
export function recordSlots(record: ModelRecord) {
  let slots = slotsOf.get(record)
  if (slots) return slots
  const named = new Map<number, string>()
  for (const mesh of meshes(record.scene.source)) {
    const surface = [mesh.material].flat()[0] as PageSurface | undefined
    const index = surface && tableRankOf(surface)
    if (index !== undefined && !named.has(index)) named.set(index, surface!.name)
  }
  slots = [...named].sort(([a], [b]) => a - b).map(([index, name]) => ({ index, name }))
  slotsOf.set(record, slots)
  return slots
}

/** The rank of `slot` among `record`'s slots — a rank, or a name, the first slot bearing it —,
 *  refused by name when the model has none such. */
export function slotRank(record: ModelRecord, slot: number | string) {
  const found = recordSlots(record).find(({ index, name }) =>
    typeof slot === 'number' ? index === slot : name === slot,
  )
  if (!found)
    throw new EngineError(
      'UNKNOWN_MATERIAL',
      `the model ${record.manifestUrl} has no material slot ${String(slot)}`,
      { slot, manifestUrl: record.manifestUrl },
    )
  return found.index
}

/**
 * What one placement wears in its model's slots: the page's material for each slot it dresses, by
 * rank. While its placement is in a world (`hear`), each is heard, and a write to one is told as a
 * new dress is (`tell`): the world reads it again, and `version` moves.
 */
export class PlacementMaterials {
  /** The material worn in each slot dressed, by rank. */
  readonly worn = new Map<number, Material>()
  /** How many changes its world was told of: what a reader compares in O(1) to know the dress
   *  moved — a slot dressed, or a worn material written while heard. */
  version = 0
  private readonly tell: () => void
  private hearing = false
  constructor(tell: () => void) {
    this.tell = () => {
      this.version++
      tell()
    }
  }
  /** `slot` wears `material`, or its file's again for `null`. */
  set(slot: number, material: Material | null) {
    if (this.worn.get(slot) === (material ?? undefined)) return
    // Heard again whole: one material may dress two slots.
    const hearing = this.hearing
    this.hear(false)
    if (material) this.worn.set(slot, material)
    else this.worn.delete(slot)
    this.hear(hearing)
    this.tell()
  }
  /** Its materials are heard (`on`), or no longer: only a placement in a world is. */
  hear(on: boolean) {
    if (on === this.hearing) return
    this.hearing = on
    for (const material of this.worn.values())
      if (on) material._listeners.subscribe(this.tell)
      else material._listeners.unsubscribe(this.tell)
  }
}
