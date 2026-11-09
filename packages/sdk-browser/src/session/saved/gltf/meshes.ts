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
import { decomposeMatrix4 } from '../../../../../math/src/matrix/matrix4Trs.ts'
import { ELEMENT_ARRAY_BUFFER, type GltfPrimitive } from './document.ts'
import { rankOf, skip, type ExportContext } from './context.ts'
import { geometryAccessors, skinAccessors } from './attributes.ts'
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

/** One drawn range, `start` to `end` of the indices (of the vertices with none), its material. */
type Range = { start: number; end: number; material: Material | undefined }

/** The ranges `geometry` is drawn in, within its draw range: its groups when the mesh wears a
 *  list of materials, the whole range with the one material otherwise. */
function drawnRanges(geometry: Geometry, worn: Material | Material[]): Range[] {
  const total = geometry.index ? geometry.index.count : geometry.attributes.position.count
  const from = Math.max(0, geometry.drawRange.start)
  const to = Math.min(total, geometry.drawRange.start + geometry.drawRange.count)
  if (!Array.isArray(worn)) return [{ start: from, end: to, material: worn }]
  const groups = geometry.groups.length
    ? geometry.groups
    : [{ start: 0, count: total, materialIndex: 0 }]
  return groups
    .map((group) => ({
      start: Math.max(group.start, from),
      end: Math.min(group.start + group.count, to),
      material: worn[group.materialIndex],
    }))
    .filter((range) => range.end > range.start && range.material)
}

/** The accessor of the indices of `range`, or none for every vertex of a list that has none. */
function indicesOf(context: ExportContext, geometry: Geometry, { start, end }: Range) {
  const index = geometry.index
  if (!index && start === 0 && end === geometry.attributes.position.count) return undefined
  const key = `indices ${rankOf(context, geometry)} ${start} ${end}`
  const known = context.meshes.get(key)
  if (known !== undefined) return known
  // One pass sizes the list, then one copy writes it: the indices held, or the run of vertices.
  const read = index?.array.subarray(start, end)
  let widest = end - 1
  if (read) {
    widest = 0
    for (let i = 0; i < read.length; i++) if (read[i] > widest) widest = read[i]
  }
  const Words = widest < SHORT_INDEX_LIMIT ? Uint16Array : Uint32Array
  const stored = read ? new Words(read) : new Words(end - start)
  if (!read) for (let i = 0; i < stored.length; i++) stored[i] = start + i
  const rank = context.writer.accessor(stored, 1, ELEMENT_ARRAY_BUFFER)
  context.meshes.set(key, rank)
  return rank
}

/** The lists one primitive reads: the colours only for a material that asks for them. */
const readLists = (lists: Record<string, number>, material: Material | undefined) =>
  Object.fromEntries(
    Object.entries(lists).filter(
      ([semantic]) => semantic !== 'COLOR_0' || material?.vertexColors === true,
    ),
  )

/** The rank of the glTF mesh `mesh` draws, bent by its bones when `skinned`; none for a sprite or a
 *  geometry with nothing to draw (told). */
export function meshOf(context: ExportContext, mesh: Mesh, skinned: boolean) {
  const { geometry } = mesh
  const mode = MODES[mesh.primitive]
  if (mode === undefined) return void skip(context, mesh, 'sprite')
  if (!geometry.attributes.position?.count) return void skip(context, geometry, 'empty-geometry')
  const worn = mesh.material as Material | Material[]
  const materials = (Array.isArray(worn) ? worn : [worn]).map((m) => rankOf(context, m))
  const key = `mesh ${rankOf(context, geometry)} ${materials} ${mode} ${skinned}`
  const known = context.meshes.get(key)
  if (known !== undefined) return known
  const lists = {
    ...geometryAccessors(context, geometry),
    ...(skinned && skinAccessors(context, geometry)),
  }
  const morphs = morphsOf(context, geometry)
  const wearer = { sets: context.uvSets.get(geometry)!, tangents: 'TANGENT' in lists }
  const primitives = drawnRanges(geometry, worn).map((range): GltfPrimitive => {
    const material = range.material?.isMaterial ? range.material : undefined
    const rank = material && materialOf(context, material, wearer)
    const indices = indicesOf(context, geometry, range)
    return {
      attributes: readLists(lists, material),
      ...(morphs.targets.length > 0 && { targets: morphs.targets }),
      ...(indices !== undefined && { indices }),
      ...(rank !== undefined && { material: rank }),
      ...(mode !== MODES.triangles && { mode }),
    }
  })
  if (!primitives.length) return void skip(context, geometry, 'empty-geometry')
  const entry = {
    ...(geometry.name && { name: geometry.name }),
    primitives,
    ...morphFields(mesh, morphs),
  }
  const rank = context.writer.json.meshes!.push(entry) - 1
  context.meshes.set(key, rank)
  return rank
}

/** The `EXT_mesh_gpu_instancing` of `mesh`'s drawn placements, one at least: each matrix as its
 *  translation, rotation and scale. */
export function instancesOf(context: ExportContext, mesh: InstancedMesh) {
  const count = mesh.count
  const matrices = mesh.instanceMatrix.array
  const t = new Float32Array(count * 3),
    r = new Float32Array(count * 4),
    s = new Float32Array(count * 3)
  for (let i = 0; i < count; i++)
    decomposeMatrix4(
      matrices.subarray(i * 16, i * 16 + 16),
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
