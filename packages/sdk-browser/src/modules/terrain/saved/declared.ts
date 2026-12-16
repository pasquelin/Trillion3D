import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { hangsUnder } from '../../../../../sdk-core/src/world/object/hangsUnder.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { jsonCopy } from '../../../../../sdk-core/src/runtime/jsonCopy.ts'
import { families } from '../../../session/host/families.ts'
import type { SavedTerrain } from '../../../session/saved/format.ts'
import type { World } from '../../../session/world/world.ts'
import type { WorldTerrains } from '../worldTerrains.ts'
import { checkSavedTerrain } from '../shape.ts'

/**
 * A TERRAIN A SAVED SCENE DECLARED WHILE ITS MODULE WAS OFF: a node holding the saved form it was
 * read from — its options and what was written into it, its material itself — and nothing else: no
 * component, mesh or collision made, its family not fetched. It holds itself among its world's
 * terrains: at the module's next start its family is fetched and the terrain built as a saved scene
 * read while the module runs builds it (`readTerrain`), standing in for it (`standIn`); the module
 * stopped again before its family arrived, it stays declared until the next start; not in the
 * world's scene yet — a read still under way adds its nodes once all are made —, it stays held, and
 * is built once it is (`_build`, which the read asks once it added it); one the page took out of
 * the scene, not disposed, and puts back after the module started stays declared until the
 * module's next start, nothing watching it come back. A family that does not
 * load is told on the world's error channel (`familyRefusals`) and asked again at the next start.
 * It leaves its world as a terrain does, disposed or destroyed: its world's terrains forget it, and
 * what it holds goes with it. A save writes it back as it was read (`_saved`).
 */
class DeclaredTerrain extends Group {
  /** Always `true`: a terrain declared, not built (a built one is a `Terrain`). */
  readonly isDeclaredTerrain = true as const
  readonly #saved: SavedTerrain
  readonly #material: Material
  readonly #forget: () => void
  /** @internal The terrain built in its place (`standIn`), none before: what a read that takes it
   *  out of the scene ends in its stead, it being destroyed (`../../../session/saved/read.ts`). */
  _builtAs: Group | null = null
  /** @internal What it tells the terrain built in its place: the volumes of the read that made it,
   *  which named it, name the terrain (`followVolumes`, `../../../session/saved/read.ts`); none
   *  where no volume names it. It holds those volumes alone, nothing else of the read. */
  _stood: ((land: Group) => void) | null = null
  /** @internal Its terrain built in its place if the module runs, its family fetched first: once it
   *  stands in the world's scene, else when it is added. What its module's start runs, and what the
   *  read that made it asks once it added it to the scene (`../../../session/saved/read.ts`). */
  readonly _build: () => void
  /** @internal Made by a saved scene's read (`declareTerrain`): `saved`, plain data already. */
  constructor(world: World, terrains: WorldTerrains, saved: SavedTerrain, material: Material) {
    super()
    this.#saved = saved
    this.#material = material
    let asked = false
    this._build = () => {
      if (asked || !terrains.on) return
      asked = true
      families.terrain.load().then(
        (code) => {
          asked = false
          if (!terrains.on || !hangsUnder(this, world.scene)) return
          // Checked as it was read: its terrain refuses nothing of it.
          const land = code.readTerrain(world, saved, material)
          standIn(this, land)
          this._builtAs = land
          this._stood?.(land)
          // Told once: the volumes it holds are let go with it, whoever keeps this node.
          this._stood = null
        },
        () => void (asked = false),
      )
    }
    // Declared, it holds nothing to let go.
    this.#forget = terrains.hold({ build: this._build, release() {}, end() {} })
  }
  /** @internal What a saved scene writes of it: a copy of the saved form it was read from, plain
   *  data already (`declareTerrain`), its material itself (`../../../session/saved/write.ts`). */
  _saved() {
    return { ...structuredClone(this.#saved), material: this.#material }
  }
  /** Leaves its world, as a terrain's `dispose` does: its world's terrains forget it, never built,
   *  and it leaves its parent. */
  dispose() {
    this.#forget()
    this.removeFromParent()
  }
  /** Destroyed, alone or with a node above it (`destroy`): its world's terrains forget it. */
  protected override _destroying() {
    this.#forget()
  }
}

/** `land`, which its making added to the scene, put where `node` stands instead: under its parent,
 *  before its next sibling, wearing its name, pose, flags and user data (`Object3D.copy`) and its
 *  body — the very one, its handlers with it —, its children moved under it; `node`, childless and
 *  bodiless, taken out and destroyed — its world's terrains forget it, and its saved form goes with
 *  it. */
function standIn(node: DeclaredTerrain, land: Group) {
  const parent = node.parent!
  land.removeFromParent()
  land.copy(node, false)
  const body = node.physics
  node.physics = null
  land.physics = body
  for (const child of [...node.children]) land.add(child)
  const after = parent.children.slice(parent.children.indexOf(node) + 1)
  parent.remove(node)
  // The terrain, then each sibling after it added again in its order.
  parent.add(land)
  for (const sibling of after) parent.add(sibling)
  node.destroy()
}

/**
 * The terrain `saved` describes, wearing `material`, read into `world` while its module is off
 * (`terrains.on`): declared, never built (`DeclaredTerrain`), held among the world's terrains and
 * built at the module's start. A saved form the terrain refuses is refused at once, as one read
 * while the module runs is (`checkSavedTerrain`).
 */
export function declareTerrain(
  world: World,
  terrains: WorldTerrains,
  saved: SavedTerrain,
  material: Material,
) {
  checkSavedTerrain(saved)
  return new DeclaredTerrain(world, terrains, jsonCopy(saved), material)
}
