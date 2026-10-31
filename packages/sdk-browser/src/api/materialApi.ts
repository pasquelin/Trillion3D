import type { Engine } from '../session/engine/types.ts'
import { runtimeMaterials, unknownMaterial } from './runtimeMaterials.ts'
import type { PageSurface } from '../geometry/pages/surface.ts'
import type { Texture } from '../../../sdk-core/src/world/texture/texture.ts'
import { alphaModeFields, tableRankOf } from '../scene/host/prepared/materials.ts'
import { materialTextures } from '../scene/meshes.ts'
import type { DrawSource } from '../geometry/selection/drawSource.ts'
import { primitiveName } from '../scene/primitiveLookup.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { alphaModeOf } from '../../../sdk-core/src/contracts/material.ts'
import { alphaMoves, type AlphaChange } from '../placement/engineSceneUpdates.ts'
import { asksTransparentShadow } from '../materials/surface/transparentShadow.ts'
import {
  cutoffOf,
  invalid,
  read,
  validate,
  write,
  type SceneMaterial,
  type SceneMaterialPatch,
} from './materialValues.ts'
import { assignment, PLAIN } from './createdMaterials.ts'
import { countBy } from '../../../math/src/sequence/counts.ts'

type Inputs = {
  check: () => void
  /** What the session draws: the prepared surfaces of its sources are the scene's materials, and
   *  a drawable is named by the manifest primitive its source draws. */
  draws: readonly DrawSource[]
  engine: Engine
  onDispose?: (release: () => void) => void
}

/** The engine refuses by name a class `alpha` moves to that it lays out at open. */
function refuseClass(engine: Engine, id: string, alpha: AlphaChange) {
  const why = engine.materialClassRefusal(alpha)
  if (why)
    throw new EngineError(
      'MATERIAL_CLASS_CHANGE',
      `${engine.id} cannot move material ${id} from ${alpha.from} to ${alpha.to}: ${why}`,
      { id, from: alpha.from, to: alpha.to, engine: engine.id },
    )
}

/** The engine rereads its surfaces; false when it cannot for this change, and only a new
 *  session will draw it. */
const refreshed = (engine: Engine, alpha?: AlphaChange) =>
  engine.refreshMaterials(true, alpha) !== false

/** The scene's materials by table rank: the surfaces built from each, the ranks each texture
 *  serves, the drawables by the primitive name a page gives, and the values the file carried. */
function materialIndex(draws: readonly DrawSource[]) {
  const worn = new Map<number, Set<PageSurface>>()
  const wearers = new Map<Texture, Set<number>>()
  const drawables = new Map<string, Set<DrawSource>>()
  for (const draw of draws) {
    const name = primitiveName({ meshes: draw.mesh, primitives: draw.primitives })
    if (name) drawables.set(name, (drawables.get(name) ?? new Set()).add(draw))
    for (const surface of [draw.declaration].flat()) {
      const rank = tableRankOf(surface)
      if (rank === undefined) continue
      worn.set(rank, (worn.get(rank) ?? new Set()).add(surface))
      for (const texture of materialTextures(surface))
        wearers.set(texture, (wearers.get(texture) ?? new Set()).add(rank))
    }
  }
  const surfaces = new Map([...worn].map(([rank, set]) => [rank, [...set]]))
  const ranks = [...surfaces.keys()].sort((a, b) => a - b)
  // What the scene file carried: a page resets a material from it.
  const imported = ranks.map((rank) => read(rank, surfaces.get(rank)![0]))
  return { surfaces, wearers, ranks, imported, drawables }
}
type MaterialIndex = ReturnType<typeof materialIndex>

/** Refused by name: tiling a map another material samples would tile both. */
function refuseSharedTiling(
  id: string,
  rank: number | string,
  worn: readonly PageSurface[],
  wearers: MaterialIndex['wearers'],
  tiling: SceneMaterialPatch['tiling'],
) {
  const textures = worn.flatMap((surface) => [...materialTextures(surface)])
  if (!textures.length) throw invalid(rank, 'tiling', tiling)
  const shared = textures.find((texture) => (wearers.get(texture)?.size ?? 1) > 1)
  if (shared)
    throw new EngineError(
      'MATERIAL_TEXTURE_SHARED',
      `material ${id} shares its map ${shared.name} with another material: tiling it would tile both`,
      { id, texture: shared.name, materials: [...wearers.get(shared)!].map(String) },
    )
}

/** What a material write needs: the engine, the scene's index, the materials a page created,
 *  the one each mesh wears, and how many meshes wear each. */
type Writes = {
  engine: Engine
  scene: () => MaterialIndex
  created: Map<string, Map<string, PageSurface>>
  wearing: Map<DrawSource, string>
  wearers: Map<string, number>
}

/** `mesh` wears created material `id` from now on, leaving the one it wore, if any. */
function wear({ wearing, wearers }: Writes, mesh: DrawSource, id: string) {
  const before = wearing.get(mesh)
  if (before === id) return
  if (before !== undefined) countBy(wearers, before, -1)
  wearing.set(mesh, id)
  countBy(wearers, id, 1)
}

/**
 * Sets a material's values live, from the next frame; every check runs before any write. False
 * when the engine cannot take it in place, and only a new session will.
 */
function setMaterial(
  writes: Writes,
  worn: PageSurface[],
  rank: number | string,
  id: string,
  patch: SceneMaterialPatch,
) {
  const { engine, scene, created, wearers } = writes
  validate(rank, patch)
  const from = alphaModeOf(worn[0]),
    mode = patch.alphaMode ?? from
  // The mode the surfaces are drawn in once written, by the one rule (`alphaModeOf`): a masked
  // material cut at zero is an opaque one.
  const to = alphaModeOf(alphaModeFields(mode, cutoffOf(worn[0], patch)))
  const cut = alphaMoves(from, to, patch.alphaCutoff !== undefined)
  // The shadow of a surface that casts by its opacity reads that opacity: no cut moved, its mode stays.
  const shadow =
    patch.opacity !== undefined &&
    patch.opacity !== worn[0].opacity &&
    asksTransparentShadow(worn[0])
  const alpha = cut || shadow ? { surfaces: worn, from, to } : undefined
  if (patch.tiling) refuseSharedTiling(id, rank, worn, scene().wearers, patch.tiling)
  // A created material no drawable wears yet is written alone: no engine draws it.
  const drawn = !created.has(id) || wearers.has(id)
  if (drawn && alpha && to !== from) refuseClass(engine, id, alpha)
  for (const surface of worn) write(surface, patch, cut ? to : undefined)
  return drawn ? refreshed(engine, alpha) : true
}

/** Drawable `primitive` (`mesh/primitive`, as the manifest names it) wears created material `id`
 *  from the next frame, in its geometry's variant and its alpha mode's draw class (#846); refused
 *  by name before any write. False when the engine only draws it in a new session. */
function assignMaterial(writes: Writes, primitive: string, id: string) {
  const { engine, scene, created } = writes
  const made = created.get(id)
  if (!made) return unknownMaterial(id)
  // The table's wearers are indexed as imported, before a mesh wears another.
  const drawn = scene().drawables.get(primitive)
  if (!drawn)
    throw new EngineError('UNKNOWN_SCENE_NODE', `the scene draws no primitive ${primitive}`, {
      primitive,
    })
  // A variant built for this drawable is kept only once nothing refused it.
  const variants = new Map(made)
  const alpha = assignment(variants, drawn)
  refuseClass(engine, id, alpha)
  created.set(id, variants)
  for (const mesh of drawn) wear(writes, mesh, id)
  for (const [draw, surface] of alpha.meshes) draw.wear(surface)
  engine.wearSurface(alpha)
  return refreshed(engine, alpha)
}

/**
 * Public API of the scene's materials, the shape of the light API (`lightApi.ts`). A material is
 * one entry of the cache's material table, keyed by its rank there, never by a primitive: setting
 * it writes every surface the scene built from that entry — one per geometry variant — in place,
 * and the engine reads them again at the next frame (`refreshMaterials`), no second upload path
 * and no new GPU memory. Moved to another draw class, opaque, masked or blended, its drawables go
 * where the open would put them (#846); an engine that lays that class out at open refuses it by
 * name (`MATERIAL_CLASS_CHANGE`), before any write. A page creates materials too (#847), each a
 * host surface of its own, set and read as a scene material is, that a drawable is given to wear
 * (`assignMaterial`).
 */
export function createExplorerMaterialApi(inputs: Inputs) {
  const { check, draws, engine } = inputs
  /** The materials the page created, by id no table rank takes, each its surface per geometry
   *  variant a drawable asked (`PLAIN` first): a write reaches them all (`preparedMaterials`). */
  const runtime = runtimeMaterials(check, engine),
    { created } = runtime
  inputs.onDispose?.(runtime.dispose)
  /** Built at the first call, not at open: most pages never ask. Before any write, so the values
   *  it keeps as imported are the file's. */
  let held: MaterialIndex | undefined
  const scene = () => (held ??= materialIndex(draws))
  /** The created material each assigned mesh wears: a change to one worn reaches the engine. */
  const writes: Writes = { engine, scene, created, wearing: new Map(), wearers: new Map() }
  const required = (id: string) => {
    const made = created.get(id)
    if (made) return { rank: id, worn: [...made.values()] }
    const rank = Number(id)
    // An id is the rank as listed: '', ' 1' or '1.0' would name a rank by accident.
    const worn = String(rank) === id ? scene().surfaces.get(rank) : undefined
    if (!worn) throw new EngineError('UNKNOWN_MATERIAL', `the scene has no material ${id}`, { id })
    return { rank, worn }
  }
  return {
    /** The scene's materials as they are now, in table order; each a detached copy. */
    materials(): SceneMaterial[] {
      check()
      const { ranks, surfaces } = scene()
      const listed = ranks.map((rank) => read(rank, surfaces.get(rank)![0]))
      for (const [id, variants] of created) listed.push(read(id, variants.get(PLAIN)!))
      return listed
    },
    /** One material as it is now, a detached copy; an unknown id is refused by name. */
    material(id: string): SceneMaterial {
      check()
      const { rank, worn } = required(id)
      return read(rank, worn[0])
    },
    /** The materials as the scene file carried them, whatever was set since: detached copies. */
    importedMaterials: (): SceneMaterial[] => (check(), structuredClone(scene().imported)),
    setMaterial(id: string, patch: SceneMaterialPatch) {
      check()
      const { rank, worn } = required(id)
      return setMaterial(writes, worn, rank, id, patch)
    },
    createMaterial: runtime.createMaterial,
    /** Decoded map bytes admitted or pending, bounded by RUNTIME_MAP_BYTES_CEILING. */
    materialMapBytes: () => (check(), runtime.mapBytes()),
    /** Drop an unused runtime material; reassign its drawables before dropping it. */
    dropMaterial(id: string) {
      check()
      if (writes.wearers.has(id))
        throw new EngineError('UNSUPPORTED_SCENE_UPDATE', 'material is still assigned', { id })
      runtime.drop(id)
    },
    assignMaterial: (primitive: string, id: string) => (
      check(),
      assignMaterial(writes, primitive, id)
    ),
  }
}
