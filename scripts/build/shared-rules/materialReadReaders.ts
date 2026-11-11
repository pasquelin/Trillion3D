// What reads each word of a surface (`materialReadWords.ts`), as Unreal's material editor greys out
// an input by the pass that samples it (`IsPropertyActive`): each word's reader in the opaque passes
// that draw a surface — the rasters, their cutout and the resolve (`shadeWgsl.ts`) — and in the
// transparent pass's fragment (`fragmentWgsl.ts`) that draws a blended or transmitting one, each
// cited to the shader that reads it.
import type { GraphOutput } from '../../../packages/sdk-core/src/world/material/graph/outputs.ts'
import type { MaterialBlend } from '../../../packages/sdk-core/src/llm/materialBlend.ts'
import type {
  MATERIAL_FLAG,
  MATERIAL_RECORD,
} from '../../../packages/sdk-browser/src/materials/table/materialLayout.ts'
import {
  PIXEL_MODEL,
  shadingModelOfName,
} from '../../../packages/sdk-browser/src/materials/surface/pixelModel.ts'

/** How a surface's passes read it: its blend (`materialBlend`'s but the transmission, which
 *  `translucent` says: masked where it cuts at its `alphaTest` or its graph wires `opacityMask`, a
 *  sky drawn opaque by the sky pass), whether it is lit — its family lit and its model not the unlit
 *  one —, whether the transparent pass draws it (blended or transmitting) and whether it transmits,
 *  whether it is two-sided, a dashed line, the shading model its record names, and the outputs the
 *  graph it wears wires — none where it wears none. */
export interface WordReading {
  readonly blend: Exclude<MaterialBlend, 'transmissive'>
  readonly lit: boolean
  readonly translucent: boolean
  readonly transmits: boolean
  readonly twoSided: boolean
  readonly dashed: boolean
  readonly model?: string
  readonly wired?: readonly GraphOutput[]
}

/** Whether the passes of a surface read under a reading read a word. */
type Rule = (r: WordReading) => boolean
/** What reads a word: the opaque passes of a surface they draw, and the transparent pass's
 *  fragment of one it draws (`WordReading.translucent`). A rule alone is read alike by both. */
type Reader = Rule | { readonly opaque: Rule; readonly blend: Rule }

const always: Rule = () => true
const never: Rule = () => false
/** A layer that holds out adds no colour: its coverage alone is read (`fsBlendHoldout`). */
const coloured: Rule = (r) => r.blend !== 'alphaHoldout'
/** Its coverage: by the blend, the holdout and the cutout (`maskKeep`: `saturate(m.opacity)`). */
const covered: Rule = (r) => r.blend !== 'opaque'
const masked: Rule = (r) => r.blend === 'mask'
/** Its lighting, opaque or blended (the blend's cloth and coat, `physicalWgsl.ts`). */
const lighted: Rule = (r) => r.lit && coloured(r)
/** What the transparent pass alone reads. */
const seeThrough: Reader = { opaque: never, blend: always }
/** Its volume, which its transmissive layer reads (`transmitStagesWgsl.ts`), and no other. */
const transmitted: Reader = { opaque: never, blend: (r) => r.transmits }
/** The transparent pass's lighting of a lit surface. */
const seeThroughLit: Reader = { opaque: never, blend: (r) => r.lit }
/** The tessellation, of the opaque and masked passes alone. */
const tessellated: Reader = { opaque: always, blend: never }
const wires =
  (output: GraphOutput): Rule =>
  (r) =>
    r.wired?.includes(output) === true

/** The number of the pixel model the surface's record names (`shadingModelOfName`), if any. */
const modelOf = (r: WordReading) => shadingModelOfName(r.model)
/** Whether the record names one of `models` (`PIXEL_MODEL`'s numbers). */
const isModel = (r: WordReading, models: readonly number[]) => models.includes(modelOf(r) ?? -1)
/** The models a pixel carries: a two-sided lit surface of none of them is a thin sheet
 *  (`shadeWgsl.ts`, its block of `mmModel` 0). */
const PIXEL_MODELS: readonly number[] = Object.values(PIXEL_MODEL)
/** Lit but by a model whose pixel holds another value in the word's place (`materialModelWgsl.ts`):
 *  the eye's iris distance in the metalness's. */
const heldBy =
  (...models: number[]): Rule =>
  (r) =>
    lighted(r) && !isModel(r, models)
/** The models whose pixels read the thin subsurface's opacity of the model word, as Unreal's
 *  `IsSubsurfaceShadingModel` (`MaterialShared.h`) reads it: the subsurface, the skin, the profile
 *  (its threshold too) and the eye, whose byte is its iris (`materialModelStatements`). */
const OPACITY_MODELS = [
  PIXEL_MODEL.subsurface,
  PIXEL_MODEL.skin,
  PIXEL_MODEL.profile,
  PIXEL_MODEL.eye,
]
/** A two-sided lit sheet, of no pixel model (`shadeWgsl.ts`'s `DOUBLE_SIDED&&mmModel==0u` block). */
const sheet: Rule = (r) => lighted(r) && r.twoSided && !isModel(r, PIXEL_MODELS)
const thinOpacity: Rule = (r) => sheet(r) || (lighted(r) && isModel(r, OPACITY_MODELS))
/** The thin transmission's colour and map: in the opaque resolve, a sheet's, or the subsurface and
 *  skin models' (`materialModelWgsl.ts`; the hair, the eye, the profile and the toon hold another
 *  value in its place, the record the map of a sheet and the subsurface model alone); in the
 *  transparent pass, every lit layer's (`fragmentWgsl.ts`'s `thinSubsurface`, which the light loop
 *  transmits by, `lightLoopWgsl.ts`), whatever its model. */
const thinColour: Reader = {
  opaque: (r) => sheet(r) || (lighted(r) && isModel(r, [PIXEL_MODEL.subsurface, PIXEL_MODEL.skin])),
  blend: lighted,
}
/** Its lobes, which a graph it wears gives per pixel in place of its record's (`physicalLobes`). */
const lobed: Rule = (r) => lighted(r) && r.wired === undefined

/** What reads each field of the material record (`MATERIAL_RECORD`) but the packed ones, read field
 *  by field (`MODEL_READERS`, `FLAG_READERS`). */
export const RECORD_READERS: Readonly<
  Record<Exclude<keyof typeof MATERIAL_RECORD.at, 'model' | 'flags'>, Reader>
> = {
  baseColor: coloured,
  opacity: covered,
  cut: (r) => masked(r) || r.dashed,
  alphaTest: masked,
  metalness: heldBy(PIXEL_MODEL.eye),
  roughness: lighted,
  normalScale: lighted,
  normalScaleY: lighted,
  tangentNormalScaleY: lighted,
  aoIntensity: lighted,
  dash: always,
  sprite: always,
  emissive: coloured,
  lineWidth: always,
  subsurface: thinColour,
  mapIndex: always,
  emissiveIndex: coloured,
  roughnessIndex: lighted,
  metalnessIndex: heldBy(PIXEL_MODEL.eye),
  normalIndex: lighted,
  aoIndex: lighted,
  subsurfaceMap: thinColour,
  lobes: lobed,
  transmission: seeThrough,
  invIor: transmitted,
  thickness: transmitted,
  graph: always,
  attenuation: transmitted,
  channels: always,
  irisDistance: lighted,
}

/** What reads each field of the model word (`MODEL_WORD`): its lane — the model, the fog opt-out and
 *  the clouds the blend's fragments read (`fragmentWgsl.ts`) — apart, its model lit by nothing in its
 *  lighting mode (`LIGHTLESS_MODEL`, its kind's model else) read by their lighting. */
export const MODEL_READERS: Readonly<Record<string, Reader>> = {
  laneModel: seeThroughLit,
  fogFree: seeThrough,
  cloudFog: seeThrough,
  dither: masked,
  translucentShadow: seeThroughLit,
  translucencyLighting: seeThroughLit,
  normalCurvature: lighted,
  subsurfaceOpacity: thinOpacity,
  subsurfaceProfile: lighted,
  shadingModel: lighted,
  masked: always,
}

/** What reads each bit of the flags (`MATERIAL_FLAG`). */
export const FLAG_READERS: Readonly<Record<keyof typeof MATERIAL_FLAG, Reader>> = {
  fogPerPixel: seeThrough,
  contactShadows: seeThroughLit,
  sky: always,
}

/** The members of a surface its passes read off it rather than off its records, and what reads
 *  each: its sides, flat normals, responsiveness and vertex colours (the rasters, the colour lane);
 *  how the transparent pass composes, sorts and shadows it, and lights it; the program's settings of
 *  the outputs its graph wires; its relief (the tessellation); the model its graph picks; a Phong
 *  surface's highlight. Any other member reaches a pass through a record alone. */
export const MEMBER_READERS: Readonly<Record<string, Reader>> = {
  side: always,
  flatShading: always,
  responsive: always,
  vertexColors: always,
  water: always,
  blending: seeThrough,
  twoSidedPasses: seeThrough,
  translucencyPass: seeThrough,
  transparentShadow: seeThrough,
  translucentShadowDensityScale: seeThroughLit,
  translucentShadowStartOffset: seeThroughLit,
  translucentSelfShadowDensityScale: seeThroughLit,
  translucentSelfShadowSecondDensityScale: seeThroughLit,
  translucentSelfShadowSecondOpacity: seeThroughLit,
  translucentBackscatteringExponent: seeThroughLit,
  translucentMultipleScatteringExtinction: seeThroughLit,
  allowNegativeEmissive: (r) => coloured(r) && wires('emissive')(r),
  maxWorldPositionOffset: wires('worldPositionOffset'),
  alwaysEvaluateWorldPositionOffset: wires('worldPositionOffset'),
  displacement: tessellated,
  displacementMap: tessellated,
  modelFromGraph: lighted,
  shininess: lighted,
  specular: lighted,
}

/** Whether `reader` reads its word of a surface read as `r`: the transparent pass's reader where
 *  that pass draws it, the opaque passes' else. */
export const reads = (reader: Reader, r: WordReading) =>
  typeof reader === 'function' ? reader(r) : r.translucent ? reader.blend(r) : reader.opaque(r)
