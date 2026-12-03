import { boxTransform } from '../../../../math/src/geometry/box.ts'
import { letGoAll } from '../../../../math/src/sequence/lists.ts'
import { sameMatrixBits } from '../../../../math/src/matrix/matrixElements.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../contracts/distanceFieldAbi.ts'
import { DEFAULT_LIGHT_GROUPS_MASK } from '../../contracts/lightGroupsAbi.ts'
import { buildMeshImprints, isTracked, moveMeshImprints } from './imprintScene.ts'
import { mipOf, imprintIsAllocated, type Imprint, type MeshImprints } from './imprintTypes.ts'
import { askAgain, lookAgain } from './planMemo.ts'
import { atlasPages, createPageAllocator } from './pageAllocator.ts'
import { clearRow, writeRow } from './placementTable.ts'
import { isMapped, type Placement, type SurfaceAtlas } from './state.ts'
import { removeImprintFromAtlas } from './virtualSurface.ts'

/**
 * THE PLACEMENTS OF THE SCENE the surface atlas follows, and the mesh imprints each has while it is
 * near enough to be seen: a placement is a mesh at a matrix. It is told to the cache when it is made,
 * moved, changed or removed (`setPlacement`, `removePlacement`, `invalidatePlacement`); whether it has
 * mesh imprints is the cache's to decide, from its distance (`cullPlacements`, `placementCull.ts`).
 */

/** A placement of a mesh, as the scene tells it. */
export interface PlacementSource {
  /** Its matrix, metres, by column. */
  readonly world: ArrayLike<number>
  /** The imprints of its mesh. */
  readonly imprints: MeshImprints
  /** The same for placements of one mesh with the same materials — whose imprints may copy one
   *  another —, none for a placement whose imprints copy no other; -1 by default. */
  readonly shareId?: number
  /** Whether its mesh lights the scene by its emission: it keeps smaller imprints. */
  readonly emissive?: boolean
  /** Whether its material is opaque or masked, true by default: a translucent one has no imprints. */
  readonly opaqueOrMasked?: boolean
  /** The mask of the light groups of its object, channel 0 alone by default: a light lights its imprints only
   *  where it shares one (`../../contracts/lightGroupsAbi.ts`). */
  readonly lightGroups?: number
}

/** What a move reads its mesh's box in: every placement of a turning group moves each image. */
const MESH_BOX = new Float64Array(6)

/** Puts the box of `placement` in the world, centimetres, and its greater half side. */
function updateBounds(placement: Placement) {
  const { min, max } = placement.mesh
  for (let k = 0; k < 3; k++) {
    MESH_BOX[k] = min[k]
    MESH_BOX[k + 3] = max[k]
  }
  const bounds = placement.bounds
  boxTransform(bounds, 0, MESH_BOX, 0, placement.world)
  for (let k = 0; k < 6; k++) bounds[k] *= CM
  placement.extentMax =
    0.5 * Math.max(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2])
}

/** The cull judges `placement` again at the next image (`cullPlacements`), from its row written again
 *  (`placementTable.ts`): it was made, moved, or given or robbed of its mesh imprints, which its verdict, held until the
 *  eyes travel past it, does not know. */
function cullAgain(cache: SurfaceAtlas, placement: Placement) {
  cache.culling.watch.disarm(placement.id)
  cache.culling.due.add(placement.id)
  writeRow(cache.culling.table, placement)
}

/** Adds the imprints of `placement` to the scene: its mesh imprints instance, and its imprints. They come
 *  with no page; the law asks for them in the image that follows. A placement whose imprints are refused
 *  is marked as one that cannot have any. */
export function addMeshImprints(cache: SurfaceAtlas, placement: Placement) {
  if (placement.meshImprints >= 0) return
  const built = buildMeshImprints(
    placement.id,
    placement.world,
    placement.mesh,
    cache.settings,
    placement,
  )
  if (!built) {
    placement.validMeshImprints = false
    cache.changes.groups.add(placement.id)
    cullAgain(cache, placement)
    return
  }
  const { instance, imprints } = built
  instance.firstImprint = cache.imprints.addSpan(imprints.length, (offset) => imprints[offset])
  const index = cache.meshImprints.addSpan(1, () => instance)
  instance.index = index
  imprints.forEach((imprint, offset) => {
    imprint.meshImprints = index
    cache.changes.imprints.add(instance.firstImprint + offset)
  })
  askAgain(cache, instance)
  cache.changes.meshImprints.add(index)
  cache.changes.placements.add(placement.id)
  cache.changes.groups.add(placement.id)
  placement.meshImprints = index
  placement.visible = true
  cullAgain(cache, placement)
}

/** Removes the imprints of `placement` from the scene: they leave the atlas, and the imprints and the mesh
 *  imprints leave their tables. The placement is no longer visible unless it is itself being removed. */
export function removeMeshImprints(cache: SurfaceAtlas, placement: Placement, hide = true) {
  if (placement.meshImprints < 0) return
  const instance = cache.meshImprints.at(placement.meshImprints)
  for (let at = instance.firstImprint; at < instance.firstImprint + instance.numImprints; at++)
    removeImprintFromAtlas(cache, at)
  askAgain(cache, instance)
  cache.imprints.removeSpan(instance.firstImprint, instance.numImprints)
  cache.meshImprints.removeSpan(placement.meshImprints, 1)
  cache.changes.meshImprints.add(placement.meshImprints)
  cache.changes.placements.add(placement.id)
  cache.changes.groups.add(placement.id)
  placement.meshImprints = -1
  if (hide) placement.visible = false
  cullAgain(cache, placement)
}

/** Removes every placement's imprints, and forgets who copies whom. */
export function removeAllMeshImprints(cache: SurfaceAtlas) {
  for (const placement of cache.placements.values()) removeMeshImprints(cache, placement)
  cache.sharing.clear()
}

/**
 * Makes the atlas the size the settings ask for, and the kind (`compressed`: its albedo, normal and
 * emission in blocks), under the pre-exposure the imprints' light is stored with and in the format `light` it is stored in: when it is not that size, that kind, that
 * pre-exposure or that format already, every imprint leaves it, and an empty atlas takes its place. Whether it was remade: the textures of the atlas must be made again.
 */
export function updateAtlasSize(
  cache: SurfaceAtlas,
  compressed: boolean,
  preExposure: number,
  light: string,
) {
  const pages = atlasPages(cache.settings)
  if (
    pages === cache.atlasPages &&
    compressed === cache.compressed &&
    preExposure === cache.preExposure &&
    light === cache.light
  )
    return false
  removeAllMeshImprints(cache)
  cache.allocator = createPageAllocator(pages, pages)
  cache.atlasPages = pages
  cache.compressed = compressed
  cache.preExposure = preExposure
  cache.light = light
  return true
}

/** The imprints a move places, reused: every placement of a turning group moves each image. */
const MOVED_IMPRINTS: Imprint[] = []

/** Moves the imprints of `placement` to its matrix, and tells the tables; the law looks again at what it said of them,
 *  the eyes taken in their new space (`planMemo.ts`). The instance keeps the update clock of the move
 *  (`MeshImprintsInstance.movedAt`), which goes up with its imprints' records. */
function moveImprints(cache: SurfaceAtlas, placement: Placement) {
  if (placement.meshImprints < 0) return
  const instance = cache.meshImprints.at(placement.meshImprints)
  // Written in place, cut to its count, and its imprints let go after the move with its store kept:
  // emptied by `length = 0`, it gave its store back and the next move made one, at each image.
  const count = instance.numImprints
  for (let k = 0; k < count; k++) MOVED_IMPRINTS[k] = cache.imprints.at(instance.firstImprint + k)
  if (MOVED_IMPRINTS.length !== count) MOVED_IMPRINTS.length = count
  const placed = moveMeshImprints(instance, MOVED_IMPRINTS, placement.world)
  letGoAll(MOVED_IMPRINTS)
  if (!placed) return
  instance.movedAt = cache.frame
  lookAgain(cache, instance)
  cache.changes.meshImprints.add(placement.meshImprints)
  for (let at = instance.firstImprint; at < instance.firstImprint + instance.numImprints; at++)
    cache.changes.imprints.add(at)
}

/** Gives `placement` the light groups `mask`: its imprints' records are written again, nothing else of them changes. */
function setChannels(cache: SurfaceAtlas, placement: Placement, mask: number) {
  if (placement.lightGroups === mask) return
  placement.lightGroups = mask
  if (placement.meshImprints < 0) return
  const instance = cache.meshImprints.at(placement.meshImprints)
  instance.lightGroups = mask
  for (let at = instance.firstImprint; at < instance.firstImprint + instance.numImprints; at++)
    cache.changes.imprints.add(at)
}

/**
 * Tells the cache that the placement `id` — a small whole number, the placement's rank in the table
 * that takes it to its mesh imprints — is a mesh at a matrix. A placement the cache follows already
 * with the same mesh and properties is moved; another is made anew. A placement whose largest face is
 * too small for an imprint is not followed at all. Whether the cache follows it.
 */
export function setPlacement(cache: SurfaceAtlas, id: number, source: PlacementSource) {
  const emissive = source.emissive ?? false
  const shareId = source.shareId ?? -1
  const opaqueOrMasked = source.opaqueOrMasked ?? true
  const lightGroups = source.lightGroups ?? DEFAULT_LIGHT_GROUPS_MASK
  const known = cache.placements.get(id)
  if (
    known &&
    known.mesh === source.imprints &&
    known.shareId === shareId &&
    known.emissive === emissive &&
    known.opaqueOrMasked === opaqueOrMasked
  ) {
    // A placement told again at the very bits of its matrix (its channels or its surfaces changed) did not move: its
    // bounds, its record, its cull and its imprints stand.
    if (!sameMatrixBits(known.world, source.world)) {
      known.world.set(source.world)
      updateBounds(known)
      cullAgain(cache, known)
      cache.changes.groups.add(id)
      moveImprints(cache, known)
    }
    setChannels(cache, known, lightGroups)
    return true
  }
  if (known) removePlacement(cache, id)
  if (!isTracked(source.world, source.imprints, cache.settings, emissive)) return false
  const placement: Placement = {
    id,
    order: cache.placementsMade++,
    world: Float64Array.from(source.world),
    mesh: source.imprints,
    shareId,
    emissive,
    opaqueOrMasked,
    lightGroups,
    bounds: new Float64Array(6),
    extentMax: 0,
    visible: false,
    validMeshImprints: true,
    meshImprints: -1,
  }
  updateBounds(placement)
  cache.placements.set(id, placement)
  cullAgain(cache, placement)
  cache.changes.groups.add(id)
  return true
}

/** Forgets the placement `id`: its imprints leave the scene, and its verdict the cull's watch. */
export function removePlacement(cache: SurfaceAtlas, id: number) {
  const placement = cache.placements.get(id)
  if (!placement) return
  removeMeshImprints(cache, placement, false)
  cache.culling.watch.disarm(placement.id)
  clearRow(cache.culling.table, id)
  cache.placements.delete(id)
  cache.changes.groups.add(id)
}

/** The placement `id` changed its surface — a material, a texture —: every page of its imprints that is
 *  in the atlas is captured again, the oldest request first. */
export function invalidatePlacement(cache: SurfaceAtlas, id: number) {
  const placement = cache.placements.get(id)
  if (!placement || placement.meshImprints < 0) return
  // The setting gates what a change of a mesh asks, never what a page read that landed (`recaptureInvalidated`): the refresh follows only what changed every imprint, and a landing has no other way to its readers.
  if (!cache.settings.surfaceAtlasImprintCaptureEnableInvalidation) return
  const instance = cache.meshImprints.at(placement.meshImprints)
  for (let at = instance.firstImprint; at < instance.firstImprint + instance.numImprints; at++) {
    const imprint = cache.imprints.at(at)
    if (!imprintIsAllocated(imprint)) continue
    for (let level = imprint.minResLevel; level <= imprint.maxResLevel; level++) {
      const mip = mipOf(imprint, level)
      if (mip.spanSize === 0) continue
      for (let local = 0; local < mip.spanSize; local++) {
        const index = mip.spanOffset + local
        if (isMapped(cache.pages.at(index))) cache.recapture.add(cache.frame, index)
      }
    }
  }
}
