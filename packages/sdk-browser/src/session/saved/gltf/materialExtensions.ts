/**
 * THE KHR_MATERIALS_* A METAL-ROUGH MATERIAL'S PARAMETERS MAP TO, each the inverse of the reading
 * the compiler gives the extension (`asset-compiler-rust/src/compiler/tables/physical.rs`,
 * `materials.rs`): the same parameter names, so a material exported then compiled is the material
 * the page made. An extension is written when its parameter switches it on — a factor above zero, a
 * declared index or specular, a map — never for a silent one.
 */
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Color } from '../../../../../sdk-core/src/world/math/color.ts'
import type { ExportContext } from './context.ts'
import { textureInfo } from './textures.ts'

/** A number parameter of `m`, `undefined` when it holds none. */
const numberOf = (m: Material, field: string) =>
  typeof m[field] === 'number' ? (m[field] as number) : undefined
/** A colour parameter of `m` as linear `[r, g, b]`, `undefined` when it holds none. */
const colourOf = (m: Material, field: string) =>
  (m[field] as Color | undefined)?.isColor ? (m[field] as Color).toArray() : undefined
/** Whether `m`'s number `field` is above zero. */
const above = (m: Material, field: string) => (numberOf(m, field) ?? 0) > 0
/** Whether `m` holds a texture in `field`. */
const holds = (m: Material, field: string) =>
  (m[field] as { isTexture?: boolean } | null)?.isTexture === true
/** A scale written as a number or as the `x` of a vector. */
export const scaleOf = (value: unknown) =>
  typeof value === 'number' ? value : ((value as { x?: number } | null)?.x ?? undefined)

/** The object of the entries `entries` defines, the others left out. */
const defined = (entries: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined))

type Write = (context: ExportContext, m: Material) => Record<string, unknown>
const map = (context: ExportContext, m: Material, field: string) => textureInfo(context, m[field])

const volume: Write = (context, m) => {
  const distance = numberOf(m, 'attenuationDistance')
  return {
    thicknessFactor: numberOf(m, 'thickness'),
    thicknessTexture: map(context, m, 'thicknessMap'),
    attenuationDistance: distance !== undefined && Number.isFinite(distance) ? distance : undefined,
    attenuationColor: colourOf(m, 'attenuationColor'),
  }
}
const clearcoat: Write = (context, m) => {
  const normal = map(context, m, 'clearcoatNormalMap'),
    scale = scaleOf(m.clearcoatNormalScale)
  return {
    clearcoatFactor: numberOf(m, 'clearcoat'),
    clearcoatTexture: map(context, m, 'clearcoatMap'),
    clearcoatRoughnessFactor: numberOf(m, 'clearcoatRoughness'),
    clearcoatRoughnessTexture: map(context, m, 'clearcoatRoughnessMap'),
    clearcoatNormalTexture: normal && { ...normal, ...(scale !== undefined && { scale }) },
  }
}
const iridescence: Write = (context, m) => {
  const range = m.iridescenceThicknessRange as readonly number[] | undefined
  return {
    iridescenceFactor: numberOf(m, 'iridescence'),
    iridescenceTexture: map(context, m, 'iridescenceMap'),
    iridescenceIor: numberOf(m, 'iridescenceIOR'),
    iridescenceThicknessMinimum: range?.[0],
    iridescenceThicknessMaximum: range?.[1],
    iridescenceThicknessTexture: map(context, m, 'iridescenceThicknessMap'),
  }
}

/** Each extension: its name, whether `m` switches it on, and what it writes. */
const EXTENSIONS: readonly (readonly [string, (m: Material) => boolean, Write])[] = [
  [
    'KHR_materials_transmission',
    (m) => above(m, 'transmission'),
    (context, m) => ({
      transmissionFactor: numberOf(m, 'transmission'),
      transmissionTexture: map(context, m, 'transmissionMap'),
    }),
  ],
  ['KHR_materials_ior', (m) => numberOf(m, 'ior') !== undefined, (_, m) => ({ ior: m.ior })],
  [
    'KHR_materials_volume',
    (m) => above(m, 'thickness') || holds(m, 'thicknessMap') || above(m, 'attenuationDistance'),
    volume,
  ],
  ['KHR_materials_clearcoat', (m) => above(m, 'clearcoat'), clearcoat],
  [
    'KHR_materials_sheen',
    (m) => above(m, 'sheen'),
    (context, m) => ({
      sheenColorFactor: colourOf(m, 'sheenColor'),
      sheenColorTexture: map(context, m, 'sheenColorMap'),
      sheenRoughnessFactor: numberOf(m, 'sheenRoughness'),
      sheenRoughnessTexture: map(context, m, 'sheenRoughnessMap'),
    }),
  ],
  [
    'KHR_materials_specular',
    (m) =>
      numberOf(m, 'specularIntensity') !== undefined || colourOf(m, 'specularColor') !== undefined,
    (context, m) => ({
      specularFactor: numberOf(m, 'specularIntensity'),
      specularTexture: map(context, m, 'specularIntensityMap'),
      specularColorFactor: colourOf(m, 'specularColor'),
      specularColorTexture: map(context, m, 'specularColorMap'),
    }),
  ],
  ['KHR_materials_iridescence', (m) => above(m, 'iridescence'), iridescence],
  [
    'KHR_materials_anisotropy',
    (m) => above(m, 'anisotropy'),
    (context, m) => ({
      anisotropyStrength: numberOf(m, 'anisotropy'),
      anisotropyRotation: numberOf(m, 'anisotropyRotation'),
      anisotropyTexture: map(context, m, 'anisotropyMap'),
    }),
  ],
  [
    'KHR_materials_dispersion',
    (m) => above(m, 'dispersion'),
    (_, m) => ({ dispersion: m.dispersion }),
  ],
  [
    'EXT_materials_bump',
    (m) => holds(m, 'bumpMap'),
    (context, m) => ({
      bumpFactor: numberOf(m, 'bumpScale'),
      bumpTexture: map(context, m, 'bumpMap'),
    }),
  ],
]

/** The map fields the extensions write: any other texture a material holds beyond the core
 *  slots has no place in glTF. */
export const EXTENSION_MAPS: ReadonlySet<string> = new Set([
  'transmissionMap',
  'thicknessMap',
  'clearcoatMap',
  'clearcoatRoughnessMap',
  'clearcoatNormalMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'specularIntensityMap',
  'specularColorMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'anisotropyMap',
  'bumpMap',
])

/** The extensions `m`'s parameters switch on, each declared used. */
export function physicalExtensions(context: ExportContext, m: Material) {
  const out: Record<string, unknown> = {}
  for (const [name, on, write] of EXTENSIONS)
    if (on(m)) {
      out[name] = defined(write(context, m))
      context.writer.use(name)
    }
  return out
}
