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
import { alphaModeOf } from '../../../../../sdk-core/src/contracts/material.ts'
import { DEFAULT_SHININESS } from '../../../../../sdk-core/src/world/material/defaults.ts'
import { KIND_FAMILIES } from '../../world/materials/surface.ts'
import { metalRoughFamily, shininessRoughness } from '../../../materials/surface/surfaceModel.ts'
import type { SurfaceFamily } from '../../../geometry/pages/surface.ts'
import { skip, type ExportContext } from './context.ts'
import { textureInfo } from './textures.ts'
import { EXTENSION_MAPS, physicalExtensions } from './materialExtensions.ts'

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

/** The metal-rough image: one picture holds both (blue metal, green roughness), so two different
 *  maps keep the roughness map's (told, `metal-rough-split`). */
function metalRoughMap(context: ExportContext, m: Material) {
  const metal = m.metalnessMap as Texture | undefined,
    rough = m.roughnessMap as Texture | undefined
  if (metal?.isTexture && rough?.isTexture && metal.image !== rough.image)
    skip(context, m, 'metal-rough-split')
  return textureInfo(context, rough?.isTexture ? rough : metal)
}

/** The base colour, metalness and roughness `family` reads. */
function pbr(context: ExportContext, m: Material, family: SurfaceFamily, unlit: boolean) {
  const metalRough = metalRoughFamily(family) && !unlit
  const shininess = typeof m.shininess === 'number' ? m.shininess : DEFAULT_SHININESS
  const base = textureInfo(context, m.map),
    packed = metalRough ? metalRoughMap(context, m) : undefined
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
  const peak = Math.max(...glow)
  if (!(peak > 0)) return { factor: undefined, strength: undefined }
  if (peak <= 1) return { factor: glow, strength: undefined }
  return { factor: glow.map((c) => c / peak), strength: peak }
}

/** The normal, occlusion and emissive maps and the emission of a lit material. */
function litFields(context: ExportContext, m: Material) {
  const normal = textureInfo(context, m.normalMap),
    occlusion = textureInfo(context, m.aoMap),
    emissive = textureInfo(context, m.emissiveMap)
  const scale =
    typeof m.normalScale === 'number'
      ? m.normalScale
      : (m.normalScale as { x?: number } | undefined)?.x
  const strength = m.aoMapIntensity as number | undefined
  const { factor, strength: glow } = emission(m)
  if (glow !== undefined) context.writer.use('KHR_materials_emissive_strength')
  return {
    fields: {
      ...(normal && {
        normalTexture: { ...normal, ...(scale !== undefined && scale !== 1 && { scale }) },
      }),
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

/** The glTF material of `m`. */
function written(context: ExportContext, m: Material) {
  const family = KIND_FAMILIES[m.kind] ?? 'standard'
  const unlit = family === 'basic' || family === 'shadow' || m.shadingModel === 'unlit'
  tellLosses(context, m, family)
  const pbrMetallicRoughness = pbr(context, m, family, unlit)
  const lit = unlit ? { fields: {}, extensions: {} } : litFields(context, m)
  const mode = alphaModeOf(m)
  if (unlit) context.writer.use('KHR_materials_unlit')
  const extensions = {
    ...(unlit ? { KHR_materials_unlit: {} } : {}),
    ...lit.extensions,
    ...(!unlit && metalRoughFamily(family) ? physicalExtensions(context, m) : {}),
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

/** The rank of `m`'s glTF material, written once; `undefined` for a material of a domain that
 *  draws no surface (told, `material-domain`): its primitives wear glTF's default material. */
export function materialOf(context: ExportContext, m: Material) {
  if (context.materials.has(m)) return context.materials.get(m)
  let rank: number | undefined
  if (m.domain !== 'surface') skip(context, m, 'material-domain')
  else rank = context.writer.json.materials!.push(written(context, m)) - 1
  context.materials.set(m, rank)
  return rank
}
