/**
 * A geometry's per-vertex lists as glTF accessors, by semantic: the names the engine gives a glTF
 * semantic when it loads one (`SEMANTIC_NAMES`) read back — `position` as `POSITION`, `uv` as
 * `TEXCOORD_0`, `uv1` as `TEXCOORD_1`, `color` as `COLOR_0` —, any other list as an
 * application-specific `_NAME`. Each is written as 32-bit floats, read as the numbers it stands for
 * (a normalised list scaled back), at the width glTF requires: three for a position or a normal,
 * four for a tangent (its sign 1 where it holds none), two for a UV set. A skin's joints and
 * weights are written four influences a set, `JOINTS_n` and `WEIGHTS_n`, whatever the width the
 * engine holds them at (`skinStreams`).
 */
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { VertexAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { skinStreams } from '../../../../../sdk-core/src/world/geometry/skin.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { SEMANTIC_NAMES } from '../../../scene/host/prepared/geometry.ts'
import { ARRAY_BUFFER } from './document.ts'
import type { ExportContext } from './context.ts'

/** A skin list, joints or weights, which the skin sets write. */
const SKIN = /^skin(?:Index|Weight)\d*$/
/** The glTF semantic of each engine list name, skins apart. */
export const SEMANTICS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SEMANTIC_NAMES)
    .filter(([, name]) => !SKIN.test(name))
    .map(([semantic, name]) => [name, semantic]),
)

/** The width glTF reads `semantic` at, or `null` for a list it cannot hold. */
export function widthOf(semantic: string, attribute: VertexAttribute) {
  if (semantic === 'POSITION' || semantic === 'NORMAL') return 3
  if (semantic === 'TANGENT') return 4
  if (semantic.startsWith('TEXCOORD_')) return 2
  if (semantic === 'COLOR_0') return attribute.itemSize >= 4 ? 4 : 3
  return attribute.itemSize <= 4 ? attribute.itemSize : null
}

/** `attribute`'s numbers as floats, `width` a vertex, `pad` past the vertex's own. */
function floats(attribute: VertexAttribute, width: number, pad: number) {
  const count = attribute.count
  return attribute.readInto(new Float32Array(count * width), 0, width, 0, count, width, pad)
}

/** The joints and weights of `geometry`'s skin, four influences a set, written once: what a mesh
 *  its bones bend reads. None when its lists do not pair. */
export function skinAccessors(context: ExportContext, geometry: Geometry) {
  const known = context.skinSets.get(geometry)
  if (known) return known
  const out: Record<string, number> = {}
  context.skinSets.set(geometry, out)
  let skin: ReturnType<typeof skinStreams>
  try {
    skin = skinStreams(geometry)
  } catch {
    return out
  }
  const count = geometry.attributes.position.count
  for (let set = 0; set < ceilDiv(skin.width, 4); set++) {
    const joints = new Uint16Array(count * 4),
      weights = new Float32Array(count * 4)
    for (let v = 0; v < count; v++)
      for (let c = 0, influence = set * 4; c < 4 && influence < skin.width; c++, influence++) {
        joints[v * 4 + c] = skin.read(v, influence, false)
        weights[v * 4 + c] = skin.read(v, influence, true)
      }
    out[`JOINTS_${set}`] = context.writer.accessor(joints, 4, ARRAY_BUFFER)
    out[`WEIGHTS_${set}`] = context.writer.accessor(weights, 4, ARRAY_BUFFER)
  }
  return out
}

/** The accessor of each list of `geometry` by semantic but its skin's, written once however many
 *  meshes wear it. A list of another vertex count than the positions' is left out: glTF reads one
 *  count. */
export function geometryAccessors(context: ExportContext, geometry: Geometry) {
  const known = context.attributes.get(geometry)
  if (known) return known
  const { writer } = context
  const count = geometry.attributes.position.count
  const out: Record<string, number> = {}
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (SKIN.test(name) || attribute.count !== count) continue
    const semantic = SEMANTICS[name] ?? `_${name.toUpperCase()}`
    const width = widthOf(semantic, attribute)
    if (width === null) continue
    // A tangent held without its sign is a right-handed one: 1.
    const values = floats(attribute, width, semantic === 'TANGENT' ? 1 : 0)
    out[semantic] = writer.accessor(values, width, ARRAY_BUFFER, semantic === 'POSITION')
  }
  context.attributes.set(geometry, out)
  return out
}
