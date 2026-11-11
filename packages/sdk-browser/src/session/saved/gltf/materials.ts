/**
 * A world material as a glTF 2.0 metal-rough material: base colour and opacity, metalness and
 * roughness, the normal, occlusion and emissive maps, the emission past 1 as
 * `KHR_materials_emissive_strength`, the alpha mode and cutoff, the sides, and the physical
 * parameters as their `KHR_materials_*` (`materialExtensions.ts`). A kind is written as the engine
 * lights it (`KIND_FAMILIES`): a basic, line, point or sprite kind as `KHR_materials_unlit`, a
 * Lambert surface as a rough dielectric, a Phong one at the roughness its exponent reads as.
 */
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { AFFINE } from '../../../../../sdk-core/src/texture/contract.ts'
import { alphaModeOf } from '../../../../../sdk-core/src/contracts/material.ts'
import { DEFAULT_SHININESS } from '../../../../../sdk-core/src/world/material/defaults.ts'
import {
  KIND_FAMILIES,
  metalRoughFamily,
} from '../../../../../sdk-core/src/world/material/surfaceFamily.ts'
import { shininessRoughness } from '../../../materials/surface/surfaceFamilyModel.ts'
import type { SurfaceFamily } from '../../../geometry/pages/surface.ts'
import { reliefOf } from '../../world/materials/relief.ts'
import { skip, type ExportContext, type Wearer } from './context.ts'
import { textureInfo } from './textures.ts'
import { metalRoughPicture } from './pictures.ts'
import { normalTexture } from './normalMaps.ts'
import { EXTENSION_MAPS, physicalExtensions } from './materialExtensions.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'

/** The map fields of the core material. */
const CORE_MAPS = new Set([
  'map',
  'metalnessMap',
  'roughnessMap',
  'normalMap',
  'aoMap',
  'emissiveMap',
])
/** The families glTF draws as the engine does: metal-rough, unlit, and the matte Lambert. */
const DRAWN_AS_IS = new Set<SurfaceFamily>(['standard', 'physical', 'basic', 'lambert'])
/** The shading models a metal-rough glTF material is: the default and the unlit. */
const PLAIN_MODELS = new Set([undefined, 'defaultLit', 'unlit'])

/** The words a texture info and its sampler hold besides the picture and its placement: its UV
 *  set, its addressing and filters. */
const READ_WORDS = ['channel', 'wrapS', 'wrapT', 'minFilter', 'magFilter'] as const
/** Whether `a` and `b` are read alike: one texture info and sampler can say both, their placements
 *  the same matrix (`transform`), whatever numbers and order composed it. */
const readAlike = (a: Texture, b: Texture) =>
  READ_WORDS.every((word) => a[word] === b[word]) &&
  AFFINE.every((entry) => a.transform[entry] === b.transform[entry])

/** The texture `m` holds in `field`, or none. */
const mapOf = (m: Material, field: string) =>
  (m[field] as Texture | null | undefined)?.isTexture ? (m[field] as Texture) : undefined

/** The metal-rough texture info. glTF reads the roughness in the green of one picture, the
 *  metalness in its blue, as the engine reads its roughness map's green and its metalness map's
 *  blue: one picture read alike in both slots is written as it is; otherwise the two maps are
 *  packed in one picture (`metalRoughPicture`), a slot left empty white there. Two maps of other
 *  sizes or read otherwise cannot share one: the roughness map is packed alone (told,
 *  `metal-rough-split`). */
function metalRoughMap(context: ExportContext, m: Material, wearer: Wearer) {
  const metal = mapOf(m, 'metalnessMap'),
    rough = mapOf(m, 'roughnessMap')
  const alike = !!metal && !!rough && readAlike(metal, rough)
  if (alike && metal.image === rough.image && metal.flipY === rough.flipY)
    return textureInfo(context, m, 'roughnessMap', wearer)
  const split =
    !!metal && !!rough && !(alike && metal.width === rough.width && metal.height === rough.height)
  if (split) skip(context, m, 'metal-rough-split')
  const kept = split ? undefined : metal
  if (!rough && !kept) return undefined
  const field = rough ? 'roughnessMap' : 'metalnessMap'
  return textureInfo(context, m, field, wearer, metalRoughPicture(context, rough, kept))
}

/** The base colour, metalness and roughness `family` reads. */
function pbr(
  context: ExportContext,
  m: Material,
  family: SurfaceFamily,
  unlit: boolean,
  wearer: Wearer,
) {
  const metalRough = metalRoughFamily(family) && !unlit
  const shininess = typeof m.shininess === 'number' ? m.shininess : DEFAULT_SHININESS
  const base = textureInfo(context, m, 'map', wearer),
    packed = metalRough ? metalRoughMap(context, m, wearer) : undefined
  return {
    baseColorFactor: [...m.color.toArray(), m.opacity],
    metallicFactor: metalRough ? m.metalness : 0,
    roughnessFactor: metalRough
      ? m.roughness
      : family === 'phong'
        ? shininessRoughness(shininess)
        : 1,
    ...(base && { baseColorTexture: base }),
    ...(packed && { metallicRoughnessTexture: packed }),
  }
}

/** The emission, `emissive` times `emissiveIntensity`: a factor within [0, 1] and, past 1, the
 *  strength it is divided by. */
function emission(m: Material) {
  const glow = m.emissive.toArray().map((c) => c * m.emissiveIntensity)
  const peak = maxOf(glow)
  if (!(peak > 0)) return { factor: undefined, strength: undefined }
  if (peak <= 1) return { factor: glow, strength: undefined }
  return { factor: glow.map((c) => c / peak), strength: peak }
}

/** The normal, occlusion and emissive maps and the emission of a lit material. */
function litFields(context: ExportContext, m: Material, wearer: Wearer) {
  const relief = reliefOf(m),
    scale = relief.normalScale ?? { x: 1, y: 1 }
  const normal = normalTexture(context, m, 'normalMap', scale, wearer),
    occlusion = textureInfo(context, m, 'aoMap', wearer),
    emissive = textureInfo(context, m, 'emissiveMap', wearer)
  const strength = relief.aoMapIntensity
  const { factor, strength: glow } = emission(m)
  if (glow !== undefined) context.writer.use('KHR_materials_emissive_strength')
  return {
    fields: {
      ...(normal && { normalTexture: normal }),
      ...(occlusion && {
        occlusionTexture: {
          ...occlusion,
          ...(strength !== undefined && strength !== 1 && { strength }),
        },
      }),
      ...(emissive && factor && { emissiveTexture: emissive }),
      ...(factor && { emissiveFactor: factor }),
    },
    extensions:
      glow === undefined ? {} : { KHR_materials_emissive_strength: { emissiveStrength: glow } },
  }
}

/** Tells what of `m` glTF cannot hold: its kind, its graph, a back side, a blending, a map. */
function tellLosses(context: ExportContext, m: Material, family: SurfaceFamily) {
  const plain = PLAIN_MODELS.has(m.shadingModel as string | undefined)
  // A shader material's code is the page's own: the engine draws it as the default surface.
  if (!DRAWN_AS_IS.has(family) || !plain || m.kind === 'shader') skip(context, m, 'material-kind')
  if (m.graph) skip(context, m, 'material-graph')
  if (m.side === 'back') skip(context, m, 'material-side')
  if (m.blending !== 'normal') skip(context, m, 'material-blending')
  for (const [field, value] of Object.entries(m))
    if ((value as Texture | null)?.isTexture && !CORE_MAPS.has(field) && !EXTENSION_MAPS.has(field))
      skip(context, m, 'material-map', field)
}

/** The glTF material of `m` worn by `wearer`. */
function written(context: ExportContext, m: Material, wearer: Wearer) {
  const family = KIND_FAMILIES[m.kind] ?? 'standard'
  const unlit = family === 'basic' || family === 'shadow' || m.shadingModel === 'unlit'
  tellLosses(context, m, family)
  const pbrMetallicRoughness = pbr(context, m, family, unlit, wearer)
  const lit = unlit ? { fields: {}, extensions: {} } : litFields(context, m, wearer)
  const mode = alphaModeOf(m)
  if (unlit) context.writer.use('KHR_materials_unlit')
  const extensions = {
    ...(unlit ? { KHR_materials_unlit: {} } : {}),
    ...lit.extensions,
    ...(!unlit && metalRoughFamily(family) ? physicalExtensions(context, m, wearer) : {}),
  }
  return {
    ...(typeof m.name === 'string' && m.name && { name: m.name }),
    pbrMetallicRoughness,
    ...lit.fields,
    ...(mode === 'blend' && { alphaMode: 'BLEND' }),
    ...(mode === 'mask' && { alphaMode: 'MASK', alphaCutoff: m.alphaTest }),
    ...(m.side !== 'front' && { doubleSided: true }),
    ...(Object.keys(extensions).length && { extensions }),
  }
}

/** The rank of `m`'s glTF material as `wearer` wears it, written once per entry its wearers make
 *  of it (their UV sets, their tangents); `undefined` for a material of a domain that draws no
 *  surface (told, `material-domain`): its primitives wear glTF's default material. */
export function materialOf(context: ExportContext, m: Material, wearer: Wearer) {
  if (m.domain !== 'surface') return void skip(context, m, 'material-domain')
  const entry = written(context, m, wearer)
  const key = JSON.stringify(entry)
  let ranks = context.materials.get(m)
  if (!ranks) context.materials.set(m, (ranks = new Map()))
  let rank = ranks.get(key)
  if (rank === undefined) ranks.set(key, (rank = context.writer.json.materials!.push(entry) - 1))
  return rank
}
