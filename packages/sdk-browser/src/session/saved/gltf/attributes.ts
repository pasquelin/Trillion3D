/**
 * A geometry's per-vertex lists as glTF accessors, by semantic: the names the engine gives a glTF
 * semantic when it loads one (`SEMANTIC_NAMES`) read back — `position` as `POSITION`, `color` as
 * `COLOR_0`, the UV sets `uv` to `uv7` as `TEXCOORD_n` numbered from 0 without a gap, as glTF
 * requires (`uv` and `uv2` are `TEXCOORD_0` and `TEXCOORD_1`; `Wearer.sets` remaps the maps) —,
 * any other list as an application-specific `_NAME`. Each is written as 32-bit floats, read as the
 * numbers it stands for (a normalised list scaled back), at the width glTF requires: three for a
 * position or a normal, four for a tangent, two for a UV set; a normal's and a tangent's direction
 * unit length and a tangent's sign ±1, 1 where it holds none, as glTF requires of both (an 8-bit
 * normal read back is only near unit). A skin's joints and weights are written four influences a
 * set, `JOINTS_n` and `WEIGHTS_n`, whatever the width the engine holds them at (`skinStreams`).
 */
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { VertexAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { skinStreams } from '../../../../../sdk-core/src/world/geometry/skin.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { normalizeVector3 } from '../../../../../math/src/vector/vector.ts'
import { SEMANTIC_NAMES } from '../../../scene/host/prepared/geometry.ts'
import { ARRAY_BUFFER } from './document.ts'
import type { ExportContext, HeldSkin } from './context.ts'

/** A skin list, joints or weights, which the skin sets write. */
const SKIN = /^skin(?:Index|Weight)\d*$/
/** The engine UV set a `TEXCOORD_n` semantic of `SEMANTIC_NAMES` names: `n`. */
const UV_SET = /^TEXCOORD_(\d+)$/
/** The glTF semantic of each engine list name, skins apart. */
const SEMANTICS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SEMANTIC_NAMES)
    .filter(([, name]) => !SKIN.test(name))
    .map(([semantic, name]) => [name, semantic]),
)

/** The width glTF reads `semantic` at, or `null` for a list it cannot hold. */
function widthOf(semantic: string, attribute: VertexAttribute) {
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

/** `attribute`'s numbers as `semantic` is written: a normal's and a tangent's direction unit
 *  length (a zero one kept), a tangent's sign ±1 — a tangent held without one is right-handed. */
function written(attribute: VertexAttribute, semantic: string, width: number) {
  const tangent = semantic === 'TANGENT'
  const values = floats(attribute, width, tangent ? 1 : 0)
  if (tangent || semantic === 'NORMAL')
    for (let at = 0; at < values.length; at += width) {
      normalizeVector3(values, at)
      if (tangent) values[at + 3] = Math.sign(values[at + 3]) || 1
    }
  return values
}

/** `geometry`'s skin as `context.geometrySkins` holds it: the skin its lists make (`skinStreams`)
 *  where they pair and hold an influence; `null` otherwise: its bones bend nothing. */
export function pairedSkin(geometry: Geometry): HeldSkin | null {
  try {
    const skin = skinStreams(geometry)
    return skin.width > 0 ? { skin } : null
  } catch {
    return null
  }
}

/** The joints and weights of `skin`, `geometry`'s (`pairedSkin`), four influences a set: what a
 *  mesh its bones bend reads. */
export function skinAccessors(
  context: ExportContext,
  geometry: Geometry,
  skin: ReturnType<typeof skinStreams>,
) {
  const out: Record<string, number> = {}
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
 *  meshes wear it, its UV sets numbered without a gap (`context.uvSets`). A list of another vertex
 *  count than the positions' is left out: glTF reads one count. */
export function geometryAccessors(context: ExportContext, geometry: Geometry) {
  const known = context.attributes.get(geometry)
  if (known) return known
  const { writer } = context
  const count = geometry.attributes.position.count
  const out: Record<string, number> = {}
  const sets: [set: number, rank: number][] = []
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (SKIN.test(name) || attribute.count !== count) continue
    const semantic = SEMANTICS[name] ?? `_${name.toUpperCase()}`
    const width = widthOf(semantic, attribute)
    if (width === null) continue
    const values = written(attribute, semantic, width)
    const rank = writer.accessor(values, width, ARRAY_BUFFER, semantic === 'POSITION')
    const set = UV_SET.exec(semantic)
    if (set) sets.push([Number(set[1]), rank])
    else out[semantic] = rank
  }
  sets.sort(([a], [b]) => a - b)
  sets.forEach(([, rank], n) => (out[`TEXCOORD_${n}`] = rank))
  context.uvSets.set(
    geometry,
    sets.map(([set]) => set),
  )
  context.attributes.set(geometry, out)
  return out
}
