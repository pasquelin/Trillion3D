/**
 * The host geometries of the prepared scene, viewed on the binary the cache published beside its
 * document through the layout the scene tables carry (`TableDocument`): no glTF is parsed, and no
 * value is decoded that the compiler has not already laid out.
 *
 * Every rule below is the one the host loader applied when it built the same scene, because the
 * scene the engine draws is proven by being the same scene: an attribute is viewed, not copied,
 * inside a copy of its view; a run shared by two primitives is one host attribute; two primitives
 * naming the same runs are one host geometry; an interleaved view is one host buffer per slice;
 * and the local box is the one the positions declare, not one recomputed from them.
 */
import type {
  TableDocument,
  TablePrimitive,
} from '../../../../../sdk-core/src/scene/core/tableDocuments.ts'
import { Box3 } from '../../../../../sdk-core/src/world/math/box3.ts'
import { Sphere } from '../../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { normalisedScale, preparedAccessors, type PreparedBinary } from './accessors.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'

/** The host's attribute names for the glTF semantics it knows; any other is lower-cased. A glTF
 *  export reads them the other way (`../../../modules/gltfExport/attributes.ts`). */
export const SEMANTIC_NAMES: Readonly<Record<string, string>> = {
  POSITION: 'position',
  NORMAL: 'normal',
  TANGENT: 'tangent',
  TEXCOORD_0: 'uv',
  TEXCOORD_1: 'uv1',
  TEXCOORD_2: 'uv2',
  TEXCOORD_3: 'uv3',
  TEXCOORD_4: 'uv4',
  TEXCOORD_5: 'uv5',
  TEXCOORD_6: 'uv6',
  TEXCOORD_7: 'uv7',
  COLOR_0: 'color',
  WEIGHTS_0: 'skinWeight',
  JOINTS_0: 'skinIndex',
}
/** A set of runs as the loader keys it: semantics in order, each with its accessor rank. */
const runs = (set: Readonly<Record<string, number>>) =>
  Object.keys(set)
    .sort()
    .map((semantic) => `${semantic}:${set[semantic]};`)
    .join('')

/** The morph targets of a primitive, laid on its geometry as the loader lays them: one list per
 *  morphed attribute, zero displacement standing in for an absent target semantic. */
function morph(
  geometry: Geometry,
  declared: TablePrimitive,
  attributeOf: ReturnType<typeof preparedAccessors>,
) {
  const targets = declared.targets ?? []
  for (const [semantic, name] of MORPHED) {
    if (!targets.some((target) => target[semantic] !== undefined)) continue
    geometry.morphAttributes[name] = targets.map((target) =>
      target[semantic] !== undefined
        ? attributeOf(target[semantic])
        : new BufferAttribute(
            new Float32Array(
              (geometry.attributes.position?.count ?? 0) * (name === 'color' ? 4 : 3),
            ),
            name === 'color' ? 4 : 3,
          ),
    )
  }
  if (Object.keys(geometry.morphAttributes).length) geometry.morphTargetsRelative = true
}

/** The attributes a morph target may move, by glTF semantic and host name. */
const MORPHED = [
  ['POSITION', 'position'],
  ['NORMAL', 'normal'],
  ['COLOR_0', 'color'],
] as const

/** A run's declared corner, at the scale a normalised run is read at. */
function corner(document: TableDocument, rank: number, which: 'min' | 'max') {
  const accessor = document.accessors[rank]
  const scale = accessor.normalized ? normalisedScale(accessor.componentType) : 1
  const at = accessor[which]
  return at && [at[0] * scale, at[1] * scale, at[2] * scale]
}

/** The box the positions declare, grown by the largest displacement a morph target declares
 *  (the loader's rule: not conservative, but the size of the shapes it blends). */
function bound(document: TableDocument, geometry: Geometry, declared: TablePrimitive) {
  const position = declared.attributes.POSITION
  const low = position === undefined ? null : corner(document, position, 'min')
  const high = position === undefined ? null : corner(document, position, 'max')
  if (!low || !high) return
  const displacement = [0, 0, 0]
  for (const target of declared.targets ?? []) {
    if (target.POSITION === undefined) continue
    const [min, max] = [
      corner(document, target.POSITION, 'min'),
      corner(document, target.POSITION, 'max'),
    ]
    if (!min || !max) continue
    for (let c = 0; c < 3; c++)
      displacement[c] = Math.max(displacement[c], Math.max(Math.abs(min[c]), Math.abs(max[c])))
  }
  if (declared.targets)
    for (let c = 0; c < 3; c++) {
      low[c] -= displacement[c]
      high[c] += displacement[c]
    }
  geometry.boundingBox = new Box3(
    new Vector3(low[0], low[1], low[2]),
    new Vector3(high[0], high[1], high[2]),
  )
  // The core's sphere of the box (`sphereFromBounds`): an empty box gives the empty sphere.
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new Sphere())
}

/** The host's attribute name of a glTF semantic: a skin's joints and weights are numbered. */
function attributeName(semantic: string) {
  const skin = /^(JOINTS|WEIGHTS)_(\d+)$/.exec(semantic)
  return (
    SEMANTIC_NAMES[semantic] ??
    (skin
      ? `${skin[1] === 'JOINTS' ? 'skinIndex' : 'skinWeight'}${skin[2]}`
      : semantic.toLowerCase())
  )
}

/**
 * The geometry of each primitive of `document`, built on first request and shared after it; its
 * vertices are read by `binary` when a reader loads them (`Geometry.loadVertices`).
 */
export function preparedGeometries(document: TableDocument, binary: PreparedBinary) {
  const attributeOf = preparedAccessors(document, binary)
  const geometries = new Map<string, Geometry>()
  return (mesh: number, primitive: number): Geometry => {
    const declared = document.meshes[mesh].primitives[primitive]
    const semantics = Object.keys(declared.attributes)
    const key = `${declared.indices}:${runs(declared.attributes)}${(declared.targets ?? [])
      .map((target) => `:${runs(target)}`)
      .join('')}`
    let geometry = geometries.get(key)
    if (geometry) return geometry
    geometry = new Geometry()
    geometry._owner = 'host'
    for (const semantic of semantics) {
      const name = attributeName(semantic)
      if (!(name in geometry.attributes))
        geometry.setAttribute(name, attributeOf(declared.attributes[semantic]))
    }
    if (declared.indices !== null)
      geometry.setIndex(attributeOf(declared.indices) as BufferAttribute)
    bound(document, geometry, declared)
    morph(geometry, declared, attributeOf)
    geometries.set(key, geometry)
    return geometry
  }
}
