/**
 * A mesh as a glTF mesh: one primitive per range it draws with one material — each geometry group
 * with the material of its rank when the mesh wears a list, the whole drawn range otherwise —, its
 * lists written once per geometry (`attributes.ts`), its indices once per range. A geometry worn by
 * several meshes with the same materials is one glTF mesh, with its morph targets (`morphs.ts`).
 * The vertex colours are read only by a material that asks for them, and the skin sets only by a
 * mesh bent by its bones, as the engine reads them. A material is written for the primitive
 * wearing it (`Wearer`): its maps name the primitive's UV sets, its normal maps are bent in its
 * tangents' frame. An instanced mesh's placements are `EXT_mesh_gpu_instancing`'s.
 */
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Mesh, Primitive } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { InstancedMesh } from '../../../../../sdk-core/src/world/object/instancedMesh.ts'
import type { Skeleton } from '../../../../../sdk-core/src/world/animation/skeleton.ts'
import { isSkinIndex } from '../../../../../sdk-core/src/world/geometry/skin.ts'
import {
  ALL_CORNERS,
  cornerSpan,
  drawnGroups,
  drawnLength,
  leftOutGroups,
  missingVertices,
  type CornerRange,
} from '../../../../../sdk-core/src/world/geometry/corners.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { entryOf } from '../../../../../math/src/sequence/counts.ts'
import { decomposeMatrix4 } from '../../../../../math/src/matrix/matrix4Trs.ts'
import { ELEMENT_ARRAY_BUFFER, type GltfPrimitive } from './document.ts'
import { rankOf, skip, type ExportContext, type HeldSkin } from './context.ts'
import { geometryAccessors, pairedSkin, skinAccessors } from './attributes.ts'
import { materialOf } from './materials.ts'
import { morphFields, morphsOf } from './morphs.ts'

/** The glTF mode of each way a mesh reads its geometry; a sprite has none. */
const MODES: Record<Primitive, number | undefined> = {
  points: 0,
  lineSegments: 1,
  lineLoop: 2,
  lineStrip: 3,
  triangles: 4,
  sprite: undefined,
}
/** The largest index a 16-bit list holds: its maximum is glTF's primitive restart. */
const SHORT_INDEX_LIMIT = 65535

/** One range a mesh is drawn in, the corners `from` to `to` of its index (of its vertices with
 *  none), and its material. */
type Range = { from: number; to: number; material: Material | undefined }
/** What a range writes: the key of its accessor, the glTF mode it is drawn in, and the `length`
 *  corners it holds, the groups `drawnGroups` reads of `range` as `reading` — read already as
 *  `corners` where the geometry's index names a missing vertex (`missingVertices`). */
type Written = {
  key: string
  mode: number | undefined
  reading: Primitive
  range: CornerRange
  length: number
  corners: ArrayLike<number> | undefined
}

/** The ranges `geometry` is drawn in, within the corners its draw range covers (`cornerSpan`): its
 *  groups, each the corners it covers, when the mesh wears a list of materials, the whole range
 *  with the one material otherwise. */
function drawnRanges(geometry: Geometry, worn: Material | Material[]): Range[] {
  const { from, to } = cornerSpan(geometry)
  if (!Array.isArray(worn)) return [{ from, to, material: worn }]
  const groups = geometry.groups.length ? geometry.groups : [{ ...ALL_CORNERS, materialIndex: 0 }]
  return groups
    .map((group) => {
      const covered = cornerSpan(geometry, group)
      return {
        from: Math.max(covered.from, from),
        to: Math.min(covered.to, to),
        material: worn[group.materialIndex],
      }
    })
    .filter((range) => range.material)
}

/** What `range` writes of `geometry`'s corners read as `reading`, nothing where it draws no group
 *  (`drawnLength`). Where a group names a vertex the geometry does not hold (`leftOutGroups`, the
 *  geometry told), the groups drawn, a strip's and a loop's as segments, keyed by the range and the
 *  reading; else the whole groups as the index holds them, keyed by the corners they span, which
 *  another reading of those shares — a strip's and a loop's every corner. */
function writtenCorners(
  context: ExportContext,
  geometry: Geometry,
  { from, to }: Range,
  reading: Primitive,
): Written | undefined {
  const rank = rankOf(context, geometry)
  const strip = reading === 'lineStrip' || reading === 'lineLoop'
  const range = { start: from, count: to - from }
  const left = leftOutGroups(geometry, reading, range)
  if (left) skip(context, geometry, 'missing-vertices')
  const drawn = drawnLength(geometry, reading, range)
  if (!drawn) return undefined
  if (left) {
    const mode = strip ? MODES.lineSegments : MODES[reading]
    const key = `indices ${rank} ${from} ${to} ${reading}`
    const corners = drawnGroups(geometry, reading, range)
    return { key, mode, reading, range, length: drawn, corners }
  }
  // A strip and a loop write every corner, in their own mode.
  const read = strip ? 'points' : reading,
    length = strip ? drawnLength(geometry, read, range) : drawn
  const key = `indices ${rank} ${from} ${from + length}`
  const corners = missingVertices(geometry) && drawnGroups(geometry, read, range)
  return { key, mode: MODES[reading], reading: read, range, length, corners }
}

/** The ranges of `drawnRanges` that draw something read as `reading`, each with what it writes
 *  (`writtenCorners`). */
function writtenRanges(
  context: ExportContext,
  geometry: Geometry,
  worn: Material | Material[],
  reading: Primitive,
) {
  return drawnRanges(geometry, worn).flatMap((range) => {
    const written = writtenCorners(context, geometry, range, reading)
    return written ? [{ material: range.material, written }] : []
  })
}

/** The accessor of the corners `written`, written once, the corners read then unless read already;
 *  none where they are every vertex of a list that has no index, in order. */
function indicesOf(context: ExportContext, geometry: Geometry, written: Written) {
  const known = context.meshes.get(written.key)
  if (known !== undefined) return known
  const { range, length } = written
  if (!geometry.index && length === geometry.attributes.position.count) return undefined
  const corners = written.corners ?? drawnGroups(geometry, written.reading, range)
  // Without an index, the corners are the vertices in order from the range's start.
  const widest = geometry.index ? maxOf(corners) : range.start + length - 1
  const Words = widest < SHORT_INDEX_LIMIT ? Uint16Array : Uint32Array
  const rank = context.writer.accessor(new Words(corners), 1, ELEMENT_ARRAY_BUFFER)
  context.meshes.set(written.key, rank)
  return rank
}

/** The lists one primitive reads: the colours only for a material that asks for them. */
const readLists = (lists: Record<string, number>, material: Material | undefined) =>
  Object.fromEntries(
    Object.entries(lists).filter(
      ([semantic]) => semantic !== 'COLOR_0' || material?.vertexColors === true,
    ),
  )

/** How `mesh`'s bones bend it in the export: `outside` where a bone is not exported, the mesh
 *  written unbent; where every bone is, its geometry's skin (`context.geometrySkins`), its lists
 *  paired at the first mesh that asks (`pairedSkin`); none without a bone or a skin list, or with
 *  lists that do not pair. */
function bonesOf(context: ExportContext, mesh: Mesh): HeldSkin | 'outside' | undefined {
  const { geometry } = mesh,
    bones = mesh.skeleton?.bones
  if (!bones?.length || !Object.keys(geometry.attributes).some(isSkinIndex)) return undefined
  if (!bones.every((bone) => context.exported.has(bone))) return 'outside'
  return entryOf(context.geometrySkins, geometry, pairedSkin) ?? undefined
}

/** Writes the glTF mesh of `mesh` drawing `ranges`, its skin sets where `held`, its lists and
 *  morph targets: a primitive a range. Returns its rank. */
function writeEntry(
  context: ExportContext,
  mesh: Mesh,
  ranges: ReturnType<typeof writtenRanges>,
  held: HeldSkin | undefined,
) {
  const { geometry } = mesh
  const skin = held ? (held.sets ??= skinAccessors(context, geometry, held.skin)) : {}
  const lists = { ...geometryAccessors(context, geometry), ...skin }
  const morphs = morphsOf(context, geometry)
  const wearer = { sets: context.uvSets.get(geometry)!, tangents: 'TANGENT' in lists }
  const primitives = ranges.map(({ material: worn, written }): GltfPrimitive => {
    const material = worn?.isMaterial ? worn : undefined
    const rank = material && materialOf(context, material, wearer)
    const indices = indicesOf(context, geometry, written)
    return {
      attributes: readLists(lists, material),
      ...(morphs.targets.length > 0 && { targets: morphs.targets }),
      ...(indices !== undefined && { indices }),
      ...(rank !== undefined && { material: rank }),
      ...(written.mode !== MODES.triangles && { mode: written.mode }),
    }
  })
  const entry = {
    ...(geometry.name && { name: geometry.name }),
    primitives,
    ...morphFields(mesh, morphs),
  }
  return context.writer.json.meshes!.push(entry) - 1
}

/** The glTF mesh `mesh` draws: its rank, and whether its bones bend it (`bonesOf`); none for a
 *  sprite or a geometry with nothing to draw (told). A mesh bent by a bone outside the export is
 *  told so before the notes of its lists and materials, each time it is written. */
export function meshOf(context: ExportContext, mesh: Mesh) {
  const { geometry, primitive } = mesh
  if (primitive === 'sprite') return void skip(context, mesh, 'sprite')
  if (!geometry.attributes.position?.count) return void skip(context, geometry, 'empty-geometry')
  const worn = mesh.material as Material | Material[]
  const bones = bonesOf(context, mesh)
  const held = bones === 'outside' ? undefined : bones,
    skinned = !!held
  const materials = (Array.isArray(worn) ? worn : [worn]).map((m) => rankOf(context, m))
  const key = `mesh ${rankOf(context, geometry)} ${materials} ${MODES[primitive]} ${skinned}`
  const known = context.meshes.get(key)
  const ranges = known === undefined ? writtenRanges(context, geometry, worn, primitive) : []
  // A mesh none of whose ranges draws writes no list, skin set, material or mesh, as one without
  // positions.
  if (known === undefined && !ranges.length) return void skip(context, geometry, 'empty-geometry')
  if (bones === 'outside') skip(context, mesh, 'skin-outside')
  if (known !== undefined) return { rank: known, skinned }
  const rank = writeEntry(context, mesh, ranges, held)
  context.meshes.set(key, rank)
  return { rank, skinned }
}

/** The `EXT_mesh_gpu_instancing` of `mesh`'s drawn placements (`shown`, `shownPlacements`), one at
 *  least: each matrix as its translation, rotation and scale. */
export function instancesOf(context: ExportContext, mesh: InstancedMesh, shown: number[]) {
  const count = shown.length
  const matrices = mesh.instanceMatrix.array
  const t = new Float32Array(count * 3),
    r = new Float32Array(count * 4),
    s = new Float32Array(count * 3)
  for (let i = 0; i < count; i++)
    decomposeMatrix4(
      matrices.subarray(shown[i] * 16, shown[i] * 16 + 16),
      t.subarray(i * 3, i * 3 + 3),
      r.subarray(i * 4, i * 4 + 4),
      s.subarray(i * 3, i * 3 + 3),
    )
  const { writer } = context
  writer.use('EXT_mesh_gpu_instancing')
  const attributes = {
    TRANSLATION: writer.accessor(t, 3),
    ROTATION: writer.accessor(r, 4),
    SCALE: writer.accessor(s, 3),
  }
  return { EXT_mesh_gpu_instancing: { attributes } }
}

/** Gives each skinned node its skin, once every bone has its node: the bones' nodes in joint
 *  order and their inverse bind matrices, one skin per skeleton. */
export function writeSkins(context: ExportContext) {
  const { writer } = context
  const written = new Map<Skeleton, number>()
  for (const [node, skeleton] of context.skins) {
    let rank = written.get(skeleton)
    if (rank === undefined) {
      const joints = skeleton.bones.map((bone) => context.nodes.get(bone)!)
      const inverseBindMatrices = writer.accessor(Float32Array.from(skeleton.boneInverses), 16)
      rank = writer.json.skins!.push({ joints, inverseBindMatrices }) - 1
      written.set(skeleton, rank)
    }
    node.skin = rank
  }
}
