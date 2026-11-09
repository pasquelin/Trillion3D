/**
 * A geometry's morph targets as glTF writes them (`primitive.targets`): per target, how far it
 * moves each list a glTF target may move — `POSITION` with its `min` and `max`, `NORMAL`,
 * `TANGENT` (its sign apart), `TEXCOORD_n`, `COLOR_0` — as 32-bit float displacements whatever
 * the geometry holds, an absolute target less its rest list: the engine's one read of a delta
 * (`morphDelta`). The readers take them back as they are (`scene/host/prepared/geometry.ts`, the
 * compiler's `compiler/pages/record/deform.rs`), so a round trip gives the same displacements.
 * Every target moves `POSITION`, by zero where it moves none, as both readers read a target
 * without one: no primitive holds an empty target. The weights are the influences of the mesh a
 * glTF mesh was first written for, a node's own where they differ; the names the engine gives the
 * targets (`Mesh.updateMorphTargets`) are `extras.targetNames`.
 */
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { morphDelta } from '../../../../../sdk-core/src/world/geometry/drawnDeformation.ts'
import { ARRAY_BUFFER } from './document.ts'
import { skip, type ExportContext, type GltfMorphs } from './context.ts'
import { SEMANTICS, geometryAccessors, widthOf } from './attributes.ts'

/** The morphed lists of `geometry` glTF holds, as `[name, semantic, width]`: those of a glTF
 *  semantic (`SEMANTICS`: each one a target may move). Any other is told by name and left out: a
 *  list glTF does not morph (a skin, a list of the page's own), one whose rest list is not
 *  written, or one with a target of another vertex count or width than its rest list. */
function morphedLists(context: ExportContext, geometry: Geometry) {
  const rest = geometryAccessors(context, geometry)
  const lists: [name: string, semantic: string, width: number][] = []
  for (const [name, targets] of Object.entries(geometry.morphAttributes)) {
    if (!targets.length) continue
    const semantic = SEMANTICS[name] as string | undefined
    const base = geometry.attributes[name]
    const fits =
      semantic !== undefined &&
      semantic in rest &&
      targets.every((t) => t.count === base.count && t.itemSize === base.itemSize)
    if (!fits) skip(context, geometry, 'morph-targets', name)
    else lists.push([name, semantic, semantic === 'TANGENT' ? 3 : widthOf(semantic, base)!])
  }
  return lists
}

/** How far target `t` of list `name` moves each vertex, `width` numbers a vertex: 0 past the
 *  numbers the list holds (a position two wide moves no z). */
function displacements(geometry: Geometry, name: string, t: number, width: number) {
  const count = geometry.attributes.position.count
  const held = Math.min(width, geometry.attributes[name].itemSize)
  const out = new Float32Array(count * width)
  for (let v = 0; v < count; v++)
    for (let c = 0; c < held; c++) out[v * width + c] = morphDelta(geometry, name, t, v, c)
  return out
}

/** The names the engine gives `geometry`'s `count` targets (`Mesh.updateMorphTargets`): its first
 *  morphed list's, a target without one named by its rank; none when no target is named. */
function namesOf(geometry: Geometry, count: number) {
  const first = Object.values(geometry.morphAttributes)[0] ?? []
  if (!first.some((target) => target.name)) return undefined
  return Array.from({ length: count }, (_, t) => first[t]?.name || String(t))
}

/** `geometry`'s morph targets, written once however many meshes wear it: as many as its longest
 *  written list holds, none when it morphs nothing glTF holds. */
export function morphsOf(context: ExportContext, geometry: Geometry): GltfMorphs {
  const known = context.morphs.get(geometry)
  if (known) return known
  const { writer } = context
  const lists = morphedLists(context, geometry)
  const count = Math.max(0, ...lists.map(([name]) => geometry.morphAttributes[name].length))
  const zero = () => new Float32Array(geometry.attributes.position.count * 3)
  let still: number | undefined
  const targets = Array.from({ length: count }, (_, t) => {
    const target: Record<string, number> = {}
    for (const [name, semantic, width] of lists) {
      if (!geometry.morphAttributes[name][t]) continue
      const values = displacements(geometry, name, t, width)
      target[semantic] = writer.accessor(values, width, ARRAY_BUFFER, semantic === 'POSITION')
    }
    target.POSITION ??= still ??= writer.accessor(zero(), 3, ARRAY_BUFFER, true)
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
