import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { jsonCopy } from '../../../../sdk-core/src/runtime/jsonCopy.ts'
import { log } from '../../diagnostic/events/log.ts'
import { families } from '../../session/host/families.ts'
import type { SavedTerrain } from '../../session/saved/format.ts'
import type { World } from '../../session/world/world.ts'
import type { WorldTerrains } from './worldTerrains.ts'

/**
 * A TERRAIN A SAVED SCENE DECLARED WHILE ITS MODULE WAS OFF: a node holding the saved form it was
 * read from — its options and what was written into it, its material itself — and nothing else: no
 * component, mesh or collision made, its family not fetched. A save writes it back as it was read
 * (`_saved`); the module's start builds the terrain it declares in its place (`declareTerrain`).
 */
class DeclaredTerrain extends Group {
  /** Always `true`: a terrain declared, not built (a built one is a `Terrain`). */
  readonly isDeclaredTerrain = true as const
  readonly #saved: SavedTerrain
  readonly #material: Material
  /** @internal Made by a saved scene's read (`declareTerrain`). */
  constructor(saved: SavedTerrain, material: Material) {
    super()
    this.#saved = saved
    this.#material = material
  }
  /** @internal What a saved scene writes of it: a copy of the saved form it was read from, plain
   *  data already (`declareTerrain`), its material itself (`../../session/saved/write.ts`). */
  _saved() {
    return { ...structuredClone(this.#saved), material: this.#material }
  }
}

/** Whether `node` stands in `scene`'s tree. */
function inScene(node: Object3D, scene: Object3D) {
  for (let at: Object3D | null = node; at; at = at.parent) if (at === scene) return true
  return false
}

/** `land`, which its making added to the scene, put where `node` stands instead: under its parent,
 *  before its next sibling, wearing its name, pose, flags and user data (`Object3D.copy`), its
 *  children moved under it; `node` taken out. */
function standIn(node: DeclaredTerrain, land: Object3D) {
  const parent = node.parent!
  land.removeFromParent()
  land.copy(node, false)
  land.add(...node.children)
  const after = parent.children.slice(parent.children.indexOf(node) + 1)
  parent.remove(node)
  // The terrain, then each sibling after it added again in its order: its world hears it once.
  parent.add(land, ...after)
}

/**
 * The terrain `saved` describes, wearing `material`, read into `world` while its module is off
 * (`terrains.on`): declared, never built (`DeclaredTerrain`), and held among the world's terrains.
 * At the module's next start its family is fetched and the terrain built as a saved scene read
 * while the module runs builds it (`readTerrain`), standing in for the declared node (`standIn`).
 * The module stopped again before its family arrived, it stays declared until the next start; taken
 * out of the world's scene by then, it is let go, never built; a saved form the terrain refuses is
 * told, and stays declared. A family that does not load is told on the world's error channel
 * (`familyRefusals`) and asked again at the next start.
 */
export function declareTerrain(
  world: World,
  terrains: WorldTerrains,
  saved: SavedTerrain,
  material: Material,
) {
  const form = jsonCopy(saved)
  const node = new DeclaredTerrain(form, material)
  let asked = false
  const forget = terrains.hold({
    build() {
      if (asked) return
      asked = true
      families.terrain.load().then(
        (code) => {
          asked = false
          if (!terrains.on) return
          if (!inScene(node, world.scene)) return forget()
          let land: Object3D
          try {
            land = code.readTerrain(world, form, material)
          } catch (error) {
            log.warn('scene: a saved terrain does not read, kept declared', {
              node: node.name,
              error,
            })
            return
          }
          forget()
          standIn(node, land)
        },
        () => void (asked = false),
      )
    },
    // Declared, it holds nothing to let go.
    release() {},
  })
  return node
}
