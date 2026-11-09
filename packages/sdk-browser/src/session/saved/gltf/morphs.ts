/**
 * A geometry's morph targets as glTF writes them (`primitive.targets`): what the engine draws of
 * them (`drawnDeformation`) — as many targets as its positions' list holds
 * (`morphAttributes.position`), each how far it moves `POSITION`, with its `min` and `max`, and
 * `NORMAL` where the normals' list has that target — as 32-bit float displacements whatever the
 * geometry holds, an absolute target less its rest list: the engine's one read of a delta
 * (`morphDelta`). The readers take them back as they are (`scene/host/prepared/geometry.ts`, the
 * compiler's `compiler/pages/record/deform.rs`), so a round trip gives the same displacements. A
 * list the engine does not morph (a UV set, the colours, the tangents) is told and left out. The
 * weights are the influences of the mesh a glTF mesh was first written for, a node's own where
 * they differ; the names the engine gives the targets (`Mesh.updateMorphTargets`) are
 * `extras.targetNames`.
 */
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { morphDelta } from '../../../../../sdk-core/src/world/geometry/drawnDeformation.ts'
import { ARRAY_BUFFER } from './document.ts'
import { skip, type ExportContext, type GltfMorphs } from './context.ts'
import { geometryAccessors } from './attributes.ts'

/** The semantic of each list a target moves that the engine draws: the positions, their normals. */
const DRAWN = new Map([
  ['position', 'POSITION'],
  ['normal', 'NORMAL'],
])

/** The morphed lists of `geometry` written, as `[name, semantic]`, and how many targets: its
 *  positions' list's, which the engine counts its targets by. Any other list is told by name and
 *  left out, and so is one whose rest list is not written, one with a target of another vertex
 *  count or width than its rest list, and normals without the positions' targets; normals past
 *  them are told, the ones the engine draws written. */
function morphedLists(context: ExportContext, geometry: Geometry) {
  const rest = geometryAccessors(context, geometry)
  const fits = (name: string) => {
    const base = geometry.attributes[name]
    return (
      DRAWN.get(name)! in rest &&
      geometry.morphAttributes[name].every(
        (t) => t.count === base.count && t.itemSize === base.itemSize,
      )
    )
  }
  const positions = geometry.morphAttributes.position?.length ?? 0
  const count = positions && fits('position') ? positions : 0
  const lists: [name: string, semantic: string][] = []
  for (const [name, targets] of Object.entries(geometry.morphAttributes)) {
    if (!targets.length) continue
    const drawn = DRAWN.has(name) && count > 0 && fits(name)
    if (drawn) lists.push([name, DRAWN.get(name)!])
    if (!drawn || targets.length > count) skip(context, geometry, 'morph-targets', name)
  }
  return { lists, count }
}

/** How far target `t` of list `name` moves each vertex, three numbers a vertex: 0 past the
 *  numbers the list holds (a position two wide moves no z). */
function displacements(geometry: Geometry, name: string, t: number) {
  const count = geometry.attributes.position.count
  const held = Math.min(3, geometry.attributes[name].itemSize)
  const out = new Float32Array(count * 3)
  for (let v = 0; v < count; v++)
    for (let c = 0; c < held; c++) out[v * 3 + c] = morphDelta(geometry, name, t, v, c)
  return out
}

/** The names the engine gives `geometry`'s `count` targets (`Mesh.updateMorphTargets`): its first
 *  morphed list's, a target without one named by its rank; none when no target is named. */
function namesOf(geometry: Geometry, count: number) {
  const first = Object.values(geometry.morphAttributes)[0] ?? []
  if (!first.some((target) => target.name)) return undefined
  return Array.from({ length: count }, (_, t) => first[t]?.name || String(t))
}

/** `geometry`'s morph targets, written once however many meshes wear it: as many as its
 *  positions' list holds, none when it moves no position the engine draws. */
export function morphsOf(context: ExportContext, geometry: Geometry): GltfMorphs {
  const known = context.morphs.get(geometry)
  if (known) return known
  const { writer } = context
  const { lists, count } = morphedLists(context, geometry)
  const targets = Array.from({ length: count }, (_, t) => {
    const target: Record<string, number> = {}
    for (const [name, semantic] of lists) {
      if (!geometry.morphAttributes[name][t]) continue
      const values = displacements(geometry, name, t)
      target[semantic] = writer.accessor(values, 3, ARRAY_BUFFER, semantic === 'POSITION')
    }
    return target
  })
  const names = count > 0 ? namesOf(geometry, count) : undefined
  const written = { targets, ...(names && { names }) }
  context.morphs.set(geometry, written)
  return written
}

/** `mesh`'s morph weights for `count` targets: its influences, 0 where it holds none. */
const weightsOf = (mesh: Mesh, count: number) =>
  Array.from({ length: count }, (_, t) => mesh.morphTargetInfluences?.[t] ?? 0)

/** What the glTF mesh first written for `mesh` says of its targets `morphs`: the weights `mesh`
 *  wears them at, their names; nothing for a mesh without targets. */
export function morphFields(mesh: Mesh, { targets, names }: GltfMorphs) {
  if (!targets.length) return {}
  return {
    weights: weightsOf(mesh, targets.length),
    ...(names && { extras: { targetNames: names } }),
  }
}

/** The weights of the node of `mesh`, wearing glTF mesh `rank`, where they differ from the mesh's
 *  own; none where they do not. */
export function nodeWeights(context: ExportContext, mesh: Mesh, rank: number) {
  const worn = context.writer.json.meshes![rank].weights
  if (!worn) return undefined
  const own = weightsOf(mesh, worn.length)
  return own.some((weight, t) => weight !== worn[t]) ? own : undefined
}
