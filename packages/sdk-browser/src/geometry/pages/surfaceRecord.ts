/**
 * THE ONE SURFACE RECORD OF A MATERIAL, written by its owner from what it declares.
 *
 * A world material (`../../session/world/materials/surface.ts`), a table material
 * (`../../scene/host/prepared/materials.ts`) and a material a page creates (`../../session/host/pageObjects.ts`) each
 * declare their surface once, in the engine's words, and get back the record every mesh wearing
 * them holds and every reader reads in place — the page rows, the tile pools, the transparent
 * items, the proxy surfaces. The declaration is an argument, never kept: there is no second object
 * per material to copy from or to follow. A rewrite fills the same record again and journals it
 * (`surfaceWrites.ts`), so a holder sees the new fields with no lookup and a consumer visits only
 * the records written.
 *
 * What each family reads of a declaration is decided here once: Lambert lit apart, Phong
 * as the physical model at the roughness of its exponent, the others unlit
 * (`../../materials/surface/surfaceModel.ts`); a field a family does not read is left at its silent value.
 */
import { holdSubsurfaceProfile } from '../../lighting/subsurfaceProfile/registry.ts'
import { holdToonProfile } from '../../lighting/toon/registry.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import { Color } from '../../../../sdk-core/src/world/math/color.ts'
import {
  isThinTranslucentGraph,
  isWaterGraph,
  GRAPH_SHADING_MODELS,
} from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import { DEFAULT_IOR, DEFAULT_SHININESS } from '../../../../sdk-core/src/world/material/defaults.ts'
import { DEFAULT_LIT_FROM } from '../../../../sdk-core/src/world/constants/index.ts'
import { Releasable } from '../../../../sdk-core/src/runtime/releasable.ts'
import { SURFACE_MODEL } from '../../materials/surface/surfaceModelWord.ts'
import { familyModel, shininessRoughness } from '../../materials/surface/surfaceFamilyModel.ts'
import {
  GRAPH_FAMILIES,
  litFamily,
  metalRoughFamily,
  unreadMapRefusal,
} from '../../../../sdk-core/src/world/material/surfaceFamily.ts'
import { PIXEL_MODEL, shadingModelOfName } from '../../materials/surface/pixelModel.ts'
import type { PageSurface, SurfaceFamily } from './surface.ts'
import type { SurfaceDeclaration, SurfaceColour } from './surfaceDeclaration.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import { wiresOutput } from '../../../../sdk-core/src/world/material/graph/closures.ts'
import { surfaceWritten } from './surfaceWrites.ts'

type Rgb = [number, number, number]

const WHITE: SurfaceColour = { r: 1, g: 1, b: 1 }
/** A Phong surface's highlight colour when it declares none. */
const PHONG_SPECULAR = new Color(0x111111)
/** The families that carry a base colour: a normal or depth surface shows something else. */
const UNCOLOURED = new Set<SurfaceFamily>(['normal', 'depth'])

const rgb = (colour: SurfaceColour): Rgb => [colour.r, colour.g, colour.b]
const mapIf = (on: boolean, texture: Texture | null | undefined) =>
  on ? (texture ?? undefined) : undefined
const valueIf = (on: boolean, value: number | undefined, fallback: number, off = 0) =>
  on ? (value ?? fallback) : off
const colourIf = (on: boolean, colour: SurfaceColour | undefined, fallback: number): Rgb =>
  on && colour ? rgb(colour) : [fallback, fallback, fallback]

/** What a surface of `family` reads, decided once per declaration; a sky surface reads what an unlit
 *  one reads, its base colour and its emissive, whatever its family. */
function reading(d: SurfaceDeclaration) {
  const { family } = d,
    shaded = d.sky !== true,
    lit = litFamily(family) && shaded,
    side = d.side ?? 'front'
  return {
    model: familyModel(family),
    lit,
    emits: lit || !shaded,
    side,
    standard: metalRoughFamily(family) && shaded,
    physical: family === 'physical' && shaded,
    sheet: lit && side === 'double',
  }
}
type Reading = ReturnType<typeof reading>

/** The subsurface colour of a cloth's faces (`sheet`) or of a pixel model that holds one (`coloured`: the skin, the thin subsurface):
 *  its colour, white where its graph wires the colour (the graph gives its value per pixel), black where it has none. */
const thinColour = (d: SurfaceDeclaration, sheet: boolean, coloured: boolean): Rgb =>
  sheet && d.graph && wiresOutput(d.graph, 'subsurfaceColor')
    ? [1, 1, 1]
    : colourIf(sheet || coloured, d.subsurfaceColor, 0)

/** Whether a model holds a subsurface colour of the material's: the skin and the thin subsurface. */
const holdsColour = (model: number | undefined) =>
  model === PIXEL_MODEL.skin || model === PIXEL_MODEL.subsurface

/** Whether a material's shading model `name` is its own, which its graph's `shadingModel` output
 *  then does not change: any model but `fromMaterialExpression` (`MaterialShadingModel`). */
export const namesShadingModel = (name: unknown) =>
  name !== undefined && name !== 'fromMaterialExpression'

/** Whether its graph's `shadingModel` output decides its pixels' model: where it says
 *  `fromMaterialExpression`, or names no model and its graph wires that output
 *  (`MaterialShadingModel`). */
const modelFromGraph = (d: SurfaceDeclaration) =>
  d.shadingModel === 'fromMaterialExpression' ||
  (!namesShadingModel(d.shadingModel) && !!d.graph?.outputs.shadingModel)

/** The shading model a lit standard surface gives its pixels without a graph's (`pixelModelOfName`); none where its graph decides. */
const modelOf = (d: SurfaceDeclaration, { lit, standard }: Reading) => {
  const model =
    d.shadingModel === 'fromMaterialExpression' ? undefined : shadingModelOfName(d.shadingModel)
  return lit && (standard || model === GRAPH_SHADING_MODELS.unlit) ? model : undefined
}

/** The opacity byte of a thin subsurface or of a shading model: an eye's is one minus its iris mask. */
const modelOpacity = (d: SurfaceDeclaration, model: number | undefined) =>
  saturate(model === PIXEL_MODEL.eye ? 1 - (d.irisMask ?? 1) : (d.subsurfaceOpacity ?? 1))

/** The row of the profile table its pixels read: the toon profile's on the toon model, the subsurface profile's on any other. */
const profileRow = (
  into: PageSurface,
  d: SurfaceDeclaration,
  model: number | undefined,
  lit: boolean,
) => {
  const toon = lit && model === PIXEL_MODEL.toon
  // Each row is held by the record (given back when it is declared again or disposed): the toon row, the default profile's, 0, where the toon surface
  // names none — the record counts as a user of the toon tables while it is toon —, and the subsurface row of a lit surface that is not toon.
  const row = holdToonProfile(into, d.toonProfile, toon)
  const subsurface = holdSubsurfaceProfile(into, lit && !toon ? d.subsurfaceProfile : undefined)
  return toon ? row : subsurface
}

/** Its fog, where its light comes from (`litFrom`) and its shadows, its cutout and its vertex offset. */
const renderSettings = (d: SurfaceDeclaration) => ({
  fog: d.fog !== false,
  cloudFog: d.fog !== false && d.cloudFog === true,
  computeFogPerPixel: d.computeFogPerPixel === true,
  contactShadows: d.contactShadows === true,
  translucentLocalLightShadow: d.translucentLocalLightShadow === true,
  translucentLocalLightShadowQuality: d.translucentLocalLightShadowQuality ?? 0,
  litFrom: d.litFrom ?? DEFAULT_LIT_FROM,
  translucencyPass: d.translucencyPass ?? 'afterDepthOfField',
  allowNegativeEmissive: d.allowNegativeEmissive === true,
  opacityMaskClipValue: d.opacityMaskClipValue,
  ditherOpacityMask: d.ditherOpacityMask === true,
  transparentShadow: d.transparentShadow === true,
  translucentShadowDensityScale: d.translucentShadowDensityScale,
  translucentShadowStartOffset: d.translucentShadowStartOffset,
  translucentSelfShadowDensityScale: d.translucentSelfShadowDensityScale,
  translucentSelfShadowSecondDensityScale: d.translucentSelfShadowSecondDensityScale,
  translucentSelfShadowSecondOpacity: d.translucentSelfShadowSecondOpacity,
  translucentBackscatteringExponent: d.translucentBackscatteringExponent,
  translucentMultipleScatteringExtinction: d.translucentMultipleScatteringExtinction,
  normalCurvatureToRoughness: d.normalCurvatureToRoughness === true,
  maxWorldPositionOffset: d.maxWorldPositionOffset ?? 0,
  alwaysEvaluateWorldPositionOffset: d.alwaysEvaluateWorldPositionOffset === true,
})

/** Its colours, its glow scaled by its intensity, its metal and roughness — a Phong surface's
 *  read off its exponent —, its side and alpha. */
function factors(into: PageSurface, d: SurfaceDeclaration, reader: Reading) {
  const { lit, emits, side, standard, sheet } = reader
  const model = modelOf(d, reader)
  const emissive = emits ? d.emissive : undefined,
    glow = emissive ? (d.emissiveIntensity ?? 1) : 0
  return {
    baseColor: rgb(UNCOLOURED.has(d.family) ? WHITE : (d.color ?? WHITE)),
    metalness: valueIf(standard, d.metalness, 0),
    roughness: standard
      ? (d.roughness ?? 1)
      : d.family === 'phong'
        ? shininessRoughness(d.shininess ?? DEFAULT_SHININESS)
        : 1,
    lit,
    ...renderSettings(d),
    responsive: d.responsive,
    sky: d.sky === true,
    side,
    alphaTest: d.alphaTest ?? 0,
    emissive: emissive ? (rgb(emissive).map((c) => c * glow) as Rgb) : ([0, 0, 0] as Rgb),
    subsurfaceColor: thinColour(d, sheet, holdsColour(model)),
    subsurfaceOpacity: sheet || model !== undefined ? modelOpacity(d, model) : 1,
    shadingModel: model,
    irisDistance: model === PIXEL_MODEL.eye ? saturate(d.irisDistance ?? 0.1) : 0,
    modelFromGraph: modelFromGraph(d),
    subsurfaceProfile: profileRow(into, d, model, lit),
    vertexColors: d.vertexColors === true,
  }
}

/** Its map slots, each read only by a model that samples it. */
function slots(d: SurfaceDeclaration, reader: Reading) {
  const { model, lit, emits, standard, physical, sheet } = reader
  return {
    map:
      model === SURFACE_MODEL.matcap ? mapIf(true, d.matcap) : mapIf(d.family !== 'normal', d.map),
    metalnessMap: mapIf(standard, d.metalnessMap),
    roughnessMap: mapIf(standard, d.roughnessMap),
    normalMap: mapIf(lit, d.normalMap),
    aoMap: mapIf(lit, d.aoMap),
    emissiveMap: mapIf(emits, d.emissiveMap),
    subsurfaceMap: mapIf(sheet || modelOf(d, reader) === PIXEL_MODEL.subsurface, d.subsurfaceMap),
    anisotropyMap: mapIf(physical, d.anisotropyMap),
    clearcoatMap: mapIf(physical, d.clearcoatMap),
    clearcoatRoughnessMap: mapIf(physical, d.clearcoatRoughnessMap),
    clearcoatNormalMap: mapIf(physical, d.clearcoatNormalMap),
    specularIntensityMap: mapIf(
      physical && d.specularIntensity !== undefined,
      d.specularIntensityMap,
    ),
    displacementMap: mapIf(d.displacement !== undefined, d.displacementMap),
  }
}

/** Its displacement: the numbers it declares, only with the height they displace by — a map or the
 *  `displacement` output of its graph; a surface that declares either alone is drawn flat. */
const displaced = (d: SurfaceDeclaration) => ({
  displacement:
    d.displacement && (d.displacementMap || d.graph?.outputs.displacement)
      ? d.displacement
      : undefined,
})

/** Its normal factors, the base map's and the clear coat's alike (glTF writes both maps in one
 *  convention). A page that stores no tangent (`FLAG_TANGENT`) has every engine pass rebuild the
 *  frame from its triangle, which turns the second factor of a surface written for vertex tangents
 *  (`forVertexTangents`); a pass reading vertex tangents takes the factor as written, turned only
 *  where the surface was written for a rebuilt frame. */
function relief(d: SurfaceDeclaration, { lit }: Reading) {
  const scale = (lit && d.normalScale) || undefined,
    written = d.forVertexTangents,
    coat = d.clearcoatNormalScale
  /** A second factor `y` in a rebuilt frame, then on vertex tangents. */
  const frames = (y: number) => [written ? -y : y, written === false ? -y : y] as const
  const [normalScaleY, tangentNormalScaleY] = frames(scale ? scale.y : 1)
  const [coatY, clearcoatTangentNormalScaleY] = frames(coat?.y ?? 1)
  return {
    normalScale: scale ? scale.x : 1,
    normalScaleY,
    tangentNormalScaleY,
    aoIntensity: valueIf(lit, d.aoMapIntensity, 1, 1),
    clearcoatNormalScale: [coat?.x ?? 1, coatY] as [number, number],
    clearcoatTangentNormalScaleY,
  }
}

/** Whether it is thin translucent: a lit surface whose graph wires a thin translucent output.
 *  Its record transmits (transmission one), which draws it as a thin layer; the layer reads the
 *  graph's outputs, not the amount. */
const thinOf = (d: SurfaceDeclaration, lit: boolean) =>
  lit && GRAPH_FAMILIES.has(d.family) && isThinTranslucentGraph(d.graph?.outputs)

/** Its physical lobes and volume: silent on any other family. Zero says "no attenuation" without
 *  shipping an infinity as far as a uniform. */
function lobes(d: SurfaceDeclaration, { physical, lit }: Reading) {
  const transmission = thinOf(d, lit) ? 1 : valueIf(physical, d.transmission, 0)
  return {
    anisotropy: valueIf(physical, d.anisotropy, 0),
    anisotropyRotation: valueIf(physical, d.anisotropyRotation, 0),
    clearcoat: valueIf(physical, d.clearcoat, 0),
    clearcoatRoughness: valueIf(physical, d.clearcoatRoughness, 0),
    specularIntensity: physical ? d.specularIntensity : undefined,
    transmission,
    // Glass stands a hair before what is behind it, which one sample of the map cannot tell apart at a
    // grazing sun: it takes the opaque surfaces' trace unless it says otherwise.
    translucentDirectionalLightShadowQuality:
      d.translucentDirectionalLightShadowQuality ?? (transmission > 0 ? 1 : 0),
    ior: valueIf(physical, d.ior, DEFAULT_IOR, DEFAULT_IOR),
    // A glTF material refracts only when it declares its ior, or its graph wires a refraction: the
    // default 1.5 is there for Fresnel, and bending every transmissive surface by it would distort
    // what never asked to.
    refracts: physical && (d.ior !== undefined || !!d.graph?.outputs.refraction),
    thickness: valueIf(physical, d.thickness, 0),
    attenuationDistance:
      physical && Number.isFinite(d.attenuationDistance) ? d.attenuationDistance! : 0,
    attenuationColor: colourIf(physical, d.attenuationColor, 1),
  }
}

/** Its cloth: the sheen of a physical surface, which the cloth shading model draws (fuzz colour, cloth
 *  amount, their maps) unless a transmission or a clear coat takes the surface first — the model is
 *  one or the other. Silent on any other surface. */
function cloth(d: SurfaceDeclaration, { physical }: Reading) {
  const on =
    physical && (d.sheen ?? 0) > 0 && !((d.transmission ?? 0) > 0) && !((d.clearcoat ?? 0) > 0)
  return {
    sheen: on ? 1 : 0,
    sheenColor: colourIf(on, d.sheenColor, 0),
    sheenRoughness: valueIf(on, d.sheenRoughness, 0),
    sheenColorMap: mapIf(on, d.sheenColorMap),
    sheenRoughnessMap: mapIf(on, d.sheenRoughnessMap),
  }
}

/** What a line or a sprite draws: its width, a dashed line's dash and gap, a sprite's turn. */
const shape = (d: SurfaceDeclaration) => ({
  lineWidth: d.lineWidth ?? 0,
  ...(typeof d.dashSize === 'number' ? { dashSize: d.dashSize, gapSize: d.gapSize ?? 0 } : {}),
  ...(d.sprite === true
    ? { sprite: { rotation: d.rotation ?? 0, sizeAttenuation: d.sizeAttenuation !== false } }
    : {}),
})

/** The raster facts of `d`, and what a Phong surface's highlight is drawn with. */
const raster = (d: SurfaceDeclaration) => ({
  name: d.name ?? '',
  family: d.family,
  opacity: d.sky === true ? 1 : (d.opacity ?? 1),
  // A shadow catcher is the image behind it, darkened where a shadow falls: always blended. A sky
  // surface is out of every opaque pass (depth, shadow, cache), kept in the plan of the blends only to be drawn by the sky pass
  // (`blend/sceneRefresh.ts`: its own view of the expansion), opaque and tested against the opaque depth, writing none.
  transparent: d.transparent === true || d.family === 'shadow' || d.sky === true,
  blending: d.sky === true ? 'normal' : (d.blending ?? 'normal'),
  twoSidedPasses: d.twoSidedPasses === true,
  flatShading: d.flatShading === true,
  forVertexTangents: d.forVertexTangents,
  shininess: d.family === 'phong' ? (d.shininess ?? DEFAULT_SHININESS) : undefined,
  specular: d.family === 'phong' ? rgb(d.specular ?? PHONG_SPECULAR) : undefined,
})

/** Its graph, on a family that draws the material's colour. */
const graphOf = (d: SurfaceDeclaration) => ({
  graph: GRAPH_FAMILIES.has(d.family) ? d.graph : undefined,
})

/** Whether it is thin water: a lit surface whose graph wires a water output. */
const waterOf = (d: SurfaceDeclaration, { lit }: Reading) => ({
  water: lit && GRAPH_FAMILIES.has(d.family) && isWaterGraph(d.graph?.outputs),
})

/** The members of a surface `into` declared `d`; a map its model never reads is refused by name. */
function members(into: PageSurface, d: SurfaceDeclaration) {
  const unread = unreadMapRefusal(d.family, d)
  if (unread) throw new Error(unread)
  const read = reading(d)
  return Object.assign(
    {},
    factors(into, d, read),
    slots(d, read),
    relief(d, read),
    lobes(d, read),
    cloth(d, read),
    displaced(d),
    { model: read.model },
    graphOf(d),
    waterOf(d, read),
    shape(d),
    raster(d),
  )
}

/** The record of a surface declared `d`, at version 0: its members defined at once, as members
 *  given one by one past a few made it a dictionary, every read of it a lookup by name. A
 *  declaration again writes the same members (`redeclareSurface`), and it stays as it was made. */
export function declareSurface(d: SurfaceDeclaration): PageSurface {
  const record = new Releasable() as PageSurface
  const made = Object.assign({ version: 0 }, members(record, d))
  return Object.defineProperties(record, Object.getOwnPropertyDescriptors(made))
}

/** Fills `record` again from `d`, in place, and journals the write: every holder sees it. */
export function redeclareSurface(record: PageSurface, d: SurfaceDeclaration) {
  Object.assign(record, members(record, d))
  surfaceWritten(record)
}
