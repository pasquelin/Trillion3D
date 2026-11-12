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
  /** What the session draws, read live — a source joined in place adds its materials, one let go
   *  takes them away (`EngineContext.draws`): the prepared surfaces of its sources are the scene's
   *  materials, and a drawable is named by the manifest primitive its source draws. */
  draws: readonly DrawSource[]
  engine: Engine
  onDispose?: (release: () => void) => void
}

/** The engine refuses by name a class `alpha` moves to that its drawables cannot join — or, for a
 *  blended drawable given another blended surface, which its forward copies wear, no class move at
 *  all, the surface it cannot take. */
function refuseClass(engine: Engine, id: string, alpha: AlphaChange) {
  const why = engine.materialClassRefusal(alpha)
  const what =
    alpha.from === alpha.to
      ? `give its ${alpha.to} drawables material ${id}`
      : `move material ${id} from ${alpha.from} to ${alpha.to}`
  if (why)
    throw new EngineError('MATERIAL_CLASS_CHANGE', `${engine.id} cannot ${what}: ${why}`, {
      id,
      from: alpha.from,
      to: alpha.to,
      engine: engine.id,
    })
}

/** Whether `held` lists the sources `now` does, in its order. */
const sameSources = (held: readonly DrawSource[], now: readonly DrawSource[]) =>
  held.length === now.length && held.every((draw, at) => draw === now[at])

/** The scene's materials by table rank: the surfaces built from each, the ranks each texture
 *  serves, the drawables by the primitive name a page gives, and the values the file carried —
 *  each rank's read once into `imported`, the first time a source wears it. */
function materialIndex(draws: readonly DrawSource[], imported: Map<number, SceneMaterial>) {
  const worn = new Map<number, Set<PageSurface>>()
  const wearers = new Map<Texture, Set<number>>()
  const drawables = new Map<string, Set<DrawSource>>()
  for (const draw of draws) {
    const name = primitiveName({ meshes: draw.mesh, primitives: draw.primitives })
    // A placement's own material is no drawable's to give (`DrawSource.base`).
    if (name && !draw.base) drawables.set(name, (drawables.get(name) ?? new Set()).add(draw))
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
  for (const rank of ranks)
    if (!imported.has(rank)) imported.set(rank, read(rank, surfaces.get(rank)![0]))
  return { surfaces, wearers, ranks, imported: ranks.map((rank) => imported.get(rank)!), drawables }
}
type MaterialIndex = ReturnType<typeof materialIndex>

/** The scene's index over `draws`, read live: built at the first call — most pages never ask —,
 *  again once the session draws other sources, a model joined in place or a source let go
 *  (`EngineContext.draws`). Each rank's file values are read the first time it is listed — before
 *  any write, so the file's — and kept whatever the session draws since. */
function liveIndex(draws: readonly DrawSource[]) {
  let held: MaterialIndex | undefined
  let indexed: readonly DrawSource[] = []
  const imported = new Map<number, SceneMaterial>()
  return () => {
    if (held && sameSources(indexed, draws)) return held
    indexed = [...draws]
    return (held = materialIndex(draws, imported))
  }
}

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
 * Sets a material's values live, from the next frame; every check runs before any write. Values
 * written as the material holds them write nothing and ask the engine nothing (`write`): a page
 * that writes a material at every tick leaves a still view at rest.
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
  // material cut at zero is an opaque one; a cutoff named as it is held moves nothing.
  const cutoff = cutoffOf(worn[0], patch),
    to = alphaModeOf(alphaModeFields(mode, cutoff))
  const cut = alphaMoves(from, to, cutoff !== worn[0].alphaTest)
  const alpha = cut ? { surfaces: worn, from, to } : undefined
  if (patch.tiling) refuseSharedTiling(id, rank, worn, scene().wearers, patch.tiling)
  // A created material no drawable wears yet is written alone: no engine draws it.
  const drawn = !created.has(id) || wearers.has(id)
  if (drawn && alpha && to !== from) refuseClass(engine, id, alpha)
  let moved = false
  for (const surface of worn) if (write(surface, patch, cut ? to : undefined)) moved = true
  if (drawn && moved) engine.refreshMaterials(true, alpha)
}

/** Whether `declaration` is one of the surfaces of created material `made`. */
function ofMade(made: ReadonlyMap<string, PageSurface>, declaration: DrawSource['declaration']) {
  for (const surface of made.values()) if (surface === declaration) return true
  return false
}

/** Whether each drawable of `drawn` wears created material `id` already — counted among its
 *  wearers, dressed in one of its surfaces —: asked before any variant or assignment is made. */
function wornAlready(
  { wearing }: Writes,
  drawn: ReadonlySet<DrawSource>,
  id: string,
  made: ReadonlyMap<string, PageSurface>,
) {
  for (const mesh of drawn)
    if (wearing.get(mesh) !== id || !ofMade(made, mesh.declaration)) return false
  return true
}

/** Drawable `primitive` (`mesh/primitive`, as the manifest names it) wears created material `id`
 *  from the next frame, in its geometry's variant and its alpha mode's draw class (#846); refused
 *  by name before any write. */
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
  // Worn already by every drawable the primitive names: nothing to wear, no engine told.
  if (wornAlready(writes, drawn, id, made)) return
  // A variant built for this drawable is kept only once nothing refused it.
  const variants = new Map(made)
  const alpha = assignment(variants, drawn)
  refuseClass(engine, id, alpha)
  created.set(id, variants)
  for (const mesh of drawn) wear(writes, mesh, id)
  for (const [draw, surface] of alpha.meshes) draw.wear(surface)
  engine.wearSurface(alpha)
  engine.refreshMaterials(true, alpha)
}

/**
 * Public API of the scene's materials, the shape of the light API (`lightApi.ts`). A material is
 * one entry of the cache's material table, keyed by its rank there, never by a primitive: setting
 * it writes every surface the scene built from that entry — one per geometry variant — in place,
 * and the engine reads them again at the next frame (`refreshMaterials`), no second upload path
 * and no new GPU memory. Moved to another draw class, opaque, masked or blended, its drawables go
 * where the open would put them (#846): into or out of the blended pass, they join the session
 * again in their new class, drawn in the old one until they have; an engine they cannot join —
 * a drawable no rows place, a blend pass the session was refused — refuses it by name
 * (`MATERIAL_CLASS_CHANGE`), before any write. A page creates materials too (#847), each a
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
  const scene = liveIndex(draws)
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
      setMaterial(writes, worn, rank, id, patch)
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
