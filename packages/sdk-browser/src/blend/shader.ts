import { declaredLightingWgsl } from '../lighting/direct/declaredLightingWgsl.ts'
import {
  NO_TRANSLUCENT_MATERIAL_SHADOW,
  TRANSLUCENT_SHADOW_DEFAULT,
  asksOfItsOwn,
  translucentShadowLabel,
  type TranslucentShadow,
} from '../lighting/direct/shadowWgsl.ts'
import { translucentGiWgsl } from '../lighting/translucentBounce/readWgsl.ts'
import { STANDARD_LIGHTING_WGSL } from '../lighting/standardLighting.ts'
import {
  BLEND_BINDINGS,
  BLEND_CLOUD_SHADE_BINDINGS,
  BLEND_FOG_BINDINGS,
  BLEND_LIGHT_PATTERN_BINDINGS,
  BLEND_LIGHT_PROFILE_BINDINGS,
  BLEND_LIGHT_PROFILE_RECT_BINDINGS,
  BLEND_TRACE_BINDINGS,
  BLEND_PAGED_SHADOW_BINDINGS,
} from '../gpu/bind/bindLayout.ts'
import { blendSurfaceWgsl } from './shaderSurface.ts'
import { blendVertexWgsl, cutBlendByPixel } from './vertexWgsl.ts'
import { NO_VERTEX_READS, type VertexReads } from './cloudVertexText.ts'
import { BLEND_PHYSICAL_WGSL } from './physicalWgsl.ts'
import { type ContractKey, variantLabel } from '../lighting/deferred/contractCuts.ts'
import { SHADOW_RULES } from '../../../sdk-core/src/contracts/shadowOptions.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { type WgslDecl, wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { REFLECTION_GROUP, reflectionLightViewWgsl } from '../lighting/rays/view/viewLayout.ts'
import { forwardIndirectWgsl } from '../lighting/reflections/forward.ts'
import {
  translucentLightVolumeReadWgsl,
  translucentLightVolumeSelfReadWgsl,
} from '../lighting/translucency/readWgsl.ts'
import {
  foldsDepth,
  foldsProfiles,
  type ObjectShadowAtlasRead,
} from '../gpu/core/objectShadowRead.ts'
import { PROFILE_FOLDED_WGSL, selfShadowText } from './objectShadow/objectShadowSelfWgsl.ts'
import { withWaterBody } from '../modules/water/engine.ts'
import { BLEND_MAPS_WGSL } from './mapsWgsl.ts'
import { clipDirective, type Clipping } from '../gpu/core/clipDistances.ts'
import type { SurfaceProgram } from '../materials/graph/surfaceProgram.ts'
import { blendGraphs } from './graphWgsl.ts'
import { NO_WPO, type WpoSet } from '../materials/graph/wpoProgram.ts'
import type { LightAtlasFormat } from '../gpu/core/lightAtlasFormat.ts'
import { blendFragmentWgsl } from './fragmentWgsl.ts'
import { stageLobes, stageOptions } from './stageOptions.ts'
import { BLEND_LIGHT_STRENGTH_WGSL } from './viewLayout.ts'
import { withOitOrder } from './oit/oitOrder.ts'

/** Whether the translucent programs light a rectangle light as a rectangle, the project switch
 *  `translucentRectLights` at its default: off. */
export const TRANSLUCENT_RECT_LIGHTS_DEFAULT: boolean = SHADOW_RULES.translucentRectLights.default

/** What a scene decides of its translucent programs' lights, one value for the module and its stages (`blendProgram`,
 *  `transmitWgsl`, the water's stage). @property rectLights - A rectangle light is lit as a rectangle, the project switch
 *  `translucentRectLights`; else as a point light at its centre. @property contact - The programs hold the contact shadows'
 *  code, a surface of the scene asking (`contactShadowsOf`); the frame's key never says it. */
export interface TranslucentScene {
  readonly rectLights: boolean
  readonly contact: boolean
  /** The nearest translucent layer is lit by the sampled lighting (`sampledLightsFrontLayer`): the programs read the light it left for that layer. */
  readonly sampledFront?: boolean
}

/** The scene of no contact shadows and the project switch at its default. */
export const DEFAULT_TRANSLUCENT_SCENE: TranslucentScene = {
  rectLights: TRANSLUCENT_RECT_LIGHTS_DEFAULT,
  contact: false,
}

/** The key a translucent program is lit with: `key`, with no rectangle code unless the scene lights them (`rectLights`), and
 *  the contact shadows' only where the scene's surfaces ask (`contact`; the frame's key never says it). */
export const translucentLitKey = (
  key: Partial<ContractKey>,
  { rectLights, contact }: TranslucentScene,
): Partial<ContractKey> => ({
  ...key,
  ...(rectLights ? {} : { rectless: true }),
  contactless: !contact,
})

/** What varies a blend module beside its key (`blendProgram`), as `blendShader` reads it. */
interface BlendVariant {
  clipping?: Clipping
  programs: readonly SurfaceProgram[]
  reads: VertexReads
  fogSphere: boolean
  offsets: WpoSet
  translucentShadow: TranslucentShadow
  volume: boolean
  sampledFront: boolean
  rectPictures: boolean
  reflectScene?: LightAtlasFormat
  oit: boolean
  objectShadow?: ObjectShadowAtlasRead
  waterExcludes: boolean
}

/** The options of a blend module's stages (`stageOptions`), with what its variant adds to their
 *  shade; and the text that reads its object's shadow (`self`), none unless it does. */
function blendStageOptions(key: Partial<ContractKey>, variant: BlendVariant) {
  const { programs, reads, translucentShadow, volume, objectShadow } = variant
  const plain = stageOptions(
    key,
    programs,
    reads,
    asksOfItsOwn(translucentShadow.materials ?? NO_TRANSLUCENT_MATERIAL_SHADOW),
    variant.sampledFront,
  )
  // A program that reads its object's shadow takes the record's lane in its vertex stage's extras and the shadowed volume read.
  const self =
    volume && objectShadow
      ? selfShadowText(plain.shade, reads, objectShadow, 'translucentBounceSampler')
      : undefined
  const withSelf = self ? { ...plain, shade: self.shade } : plain
  // The variant for a world that holds a water exclusion volume: the vertex stage hands the fragment the item's rank in a lane of its extras.
  const withWater = variant.waterExcludes
    ? { ...withSelf, shade: withWaterBody(withSelf.shade, reads, !!self) }
    : withSelf
  // The program that sorts its layers per pixel takes the order of each primitive in a word of its own (`withOitOrder`).
  const options = variant.oit ? { ...withWater, shade: withOitOrder(withWater.shade) } : withWater
  return { options, self }
}

/** The bindings a blend module's light loop reads (`declaredLightingWgsl`). */
function blendBindings({ reads, fogSphere, rectPictures, objectShadow }: BlendVariant) {
  return {
    pagedShadow: BLEND_PAGED_SHADOW_BINDINGS,
    trace: BLEND_TRACE_BINDINGS,
    fog: { ...BLEND_FOG_BINDINGS, fogSphere },
    lightPattern: BLEND_LIGHT_PATTERN_BINDINGS,
    // Where the layout holds no profile atlas (the folded read) the profiles are read from the packed table.
    lightProfile: {
      ...(rectPictures ? BLEND_LIGHT_PROFILE_RECT_BINDINGS : BLEND_LIGHT_PROFILE_BINDINGS),
      ...(foldsProfiles(objectShadow) && { folded: PROFILE_FOLDED_WGSL }),
    },
    // The clouds' shade, read per vertex (`blendVertexWgsl`), where the program reads the clouds.
    ...(reads.clouds && { cloudShadow: BLEND_CLOUD_SHADE_BINDINGS }),
  }
}

/** The labels of the options that vary a blend module, from one list; `self`, it reads its
 *  object's shadow. */
function blendVariantLabels(variant: BlendVariant, self: boolean) {
  const { volume, sampledFront, rectPictures, reflectScene, oit, objectShadow } = variant
  return (
    [
      [volume, ', translucent light volume'],
      [sampledFront, ', sampled front light'],
      [rectPictures, ', rectangle pictures'],
      [!!reflectScene, `, scene reflection ${reflectScene}`],
      [oit, ', sorted pixels'],
      [self, `, object shadow ${objectShadow}`],
      [foldsProfiles(objectShadow) && !self, ', folded profiles'],
      [oit && foldsDepth(objectShadow), ', folded sorted depth'],
      [variant.waterExcludes, ', water exclusion lane'],
    ] as const
  )
    .filter(([on]) => on)
    .map(([, text]) => text)
    .join('')
}

/** The translucent light volume's read, through the object's shadow where the module reads it
 *  (`self`). */
const blendVolumeReadWgsl = (self: ReturnType<typeof selfShadowText> | undefined) =>
  self
    ? translucentLightVolumeSelfReadWgsl(
        BLEND_BINDINGS.translucentLightVolume,
        'translucentBounceSampler',
        self.fragment,
      )
    : translucentLightVolumeReadWgsl(
        BLEND_BINDINGS.translucentLightVolume,
        'translucentBounceSampler',
      )

/** The blend module; its light loop without the shadow or the rectangle code `key` leaves out
 *  (`declaredLightingWgsl`), the program of a scene that holds none (`pipelines.ts`). Without
 *  `lobeless`, a scene whose blend carries an anisotropic or clear-coat lobe: its fragment sets
 *  them (`physicalWgsl.ts`), its lights, environment, bounce and reflection go through them, a
 *  fragment
 *  without them summing the very same terms (`../lighting/direct/lobesWgsl.ts`). With `volume`, the
 *  module of a scene that holds a surface lit from the translucent light volume
 *  (`litFrom`): its fragments read the volume where their material says, the plain
 *  module holding none of that code. */
const blendProgram = (key: Partial<ContractKey>, variant: BlendVariant) => {
  const { clipping, programs, fogSphere, offsets, translucentShadow, volume, oit } = variant
  const { options, self } = blendStageOptions(key, variant)
  const gi = translucentGiWgsl(
    BLEND_BINDINGS.translucentBounce,
    BLEND_BINDINGS.translucentBounceSampler,
  )
  const graphs = programs.length ? blendGraphs(programs, stageLobes(options)) : undefined
  const bindings = blendBindings(variant)
  const variantLabels = blendVariantLabels(variant, !!self)
  return wgslBlock(
    `blendProgram(${variantLabel(key)}${clipping ? `, ${clipping}` : ''}${graphs ? `, ${graphs.key}` : ''}${options.shade.key}${fogSphere ? '' : ', no fog spheres'}${translucentShadowLabel(translucentShadow)}${variantLabels})`,
    [
      // The layers' motion pass's vertex stage too, in a program that does not sort its layers per pixel.
      blendVertexWgsl(stageLobes(options), clipping, options.shade, offsets, !!graphs, !oit),
      STANDARD_LIGHTING_WGSL,
      BLEND_LIGHT_STRENGTH_WGSL,
      declaredLightingWgsl(bindings, key, translucentShadow),
      gi,
      blendSurfaceWgsl(stageLobes(options), graphs),
      forwardIndirectWgsl(
        REFLECTION_GROUP,
        stageLobes(options),
        BLEND_BINDINGS.frontTraced,
        gi,
        variant.reflectScene,
      ),
      reflectionLightViewWgsl(REFLECTION_GROUP),
      ...(stageLobes(options) ? [BLEND_PHYSICAL_WGSL] : []),
      ...(volume ? [blendVolumeReadWgsl(self)] : []),
      blendFragmentWgsl({
        ...options,
        volume,
        oit,
        selfShadow: !!self,
        foldedDepth: foldsDepth(variant.objectShadow),
      }),
      BLEND_MAPS_WGSL,
    ],
    `@group(0) @binding(${BLEND_BINDINGS.directLights}) var<storage,read> directLights:DirectLights;
@group(0) @binding(${BLEND_BINDINGS.tileLights}) var<storage,read> tileLights:array<u32>;
// The blended colour, the tile rank this pixel asks of the virtual textures, in its own target
// (no memory write: early reject kept) and the display layers (\`displayFilter.ts\`).
struct BlendOut{@location(0) color:vec4f,@location(1) request:u32,@location(2) tint:vec4f,@location(3) add:vec4f,}`,
  )
}

/** The dual blend enabled (`fsTransmitDual`, `./transmission/transmitWgsl.ts`). */
const DUAL_SOURCE_WGSL = wgslBlock('DUAL_SOURCE_WGSL', [], 'enable dual_source_blending;')

/** What a pass adds to the blend module and what varies it (`blendShader`). */
interface BlendShaderOptions {
  stage?: WgslDecl
  diagnostic?: WgslDecl
  dual?: boolean
  clipping?: Clipping
  graphs?: readonly SurfaceProgram[]
  /** What its vertex stage reads: the clouds' shade and image, and the fog of the surfaces whose fog is per vertex (`VertexReads`). */
  reads?: VertexReads
  fogSphere?: boolean
  /** The offsets the module's vertex stage moves vertices by (`blendWpo`). */
  offsets?: WpoSet
  /** How its fragments read a light's shadow (`TranslucentShadow`). */
  translucentShadow?: TranslucentShadow
  /** What its scene decides of its lights (`TranslucentScene`, `translucentLitKey`). */
  scene?: TranslucentScene
  /** Whether it reads the translucent light volume (`translucentLightVolumeOf`). */
  translucentLightVolume?: boolean
  /** Whether it reads the rectangle lights' pictures (`grantsRectPictures`); else a rectangle is plain. */
  rectPictures?: boolean
  /** The format the probe cache's final maps are read in where the forward fragments reflect the scene (`grantsTranslucentReflection`); else they reflect the environment. */
  reflectScene?: LightAtlasFormat
  /** Whether it holds the stage that collects the layers a pixel sorts (`./oit/oitWgsl.ts`), the project switch `sortedTranslucentPixels` on a device that grants it. */
  oit?: boolean
  /** How it reads its object's shadow in the volume read (`objectShadowAtlasRead`), none by default: the program holds none of that code (`selfShadowText`). */
  objectShadow?: ObjectShadowAtlasRead
  /** The thin water's stage (`../modules/water/waterStageWgsl.ts`), of a scene that holds some. */
  water?: WgslDecl
  /** Whether the world holds a water exclusion volume (`waterExclusionVolumes`): the vertex stage carries the item's rank for the water's cut (`withWaterBody`); `water` is then the variant. */
  waterExcludes?: boolean
}

/** The blend module's text (`blendProgram`), with what a pass adds to it: the transmissive stages
 *  (`stage`, `./transmission/transmitWgsl.ts`), the dual blend enabled for them where the device
 *  grants it (`dual`), a diagnostic variant's entries (`diagnostic`); made to cut at the view's plane
 *  (`clipping`: by the vertex stage's clip distance, or by each fragment stage's pixel, the module
 *  the project switch makes, `../gpu/core/clipDistances.ts`), the plain module holding none of that
 *  code; with `graphs`, holding the programs of the graphs its items wear (`graphWgsl.ts`); with
 *  `reads`, the module that reads the clouds' shade and the cloud image per vertex, and lays the fog per vertex (the
 *  project switch `cloudShadowOnTranslucent`, or a scene that holds a surface whose material has
 *  `cloudFog`: `cloudVertex.ts`, `cloudVertexText.ts`), the plain module holding none of that code
 *  either: its `stage` is built with the same flag (`transmitWgsl`); with `fogSphere` false, the module of a session whose project
 *  switch `fogSphereSupport` is off, holding none of the fog spheres' code; with
 *  `translucentShadow`, the module of a session whose project switches `shadowTranslucentQuality`
 *  and `shadowTranslucentLocalLights` are set (`TranslucentShadow`), its fragments reading each
 *  light's shadow as they say, the defaults otherwise; with `scene` (`TranslucentScene`), the lights of the scene: with
 *  `rectLights` false, the module of a session whose project switch `translucentRectLights` is off (the default): a rectangle light is
 *  lit as a point light, the module holding none of the rectangle shading; with `contact`, the module
 *  of a scene that holds a surface whose material asks for contact shadows (`contactShadowsOf`); with
 *  `translucentLightVolume`, the module of a scene that holds a surface lit from the translucent
 *  light volume (`translucentLightVolumeOf`), reading it for the surfaces whose material says so; with
 *  `water`, the thin water's fragment stages of a scene that holds some. */
export const blendShader = (
  key: Partial<ContractKey> = {},
  {
    stage,
    diagnostic,
    dual = false,
    clipping,
    graphs,
    reads = NO_VERTEX_READS,
    fogSphere = true,
    offsets = NO_WPO,
    translucentShadow = TRANSLUCENT_SHADOW_DEFAULT,
    scene = DEFAULT_TRANSLUCENT_SCENE,
    translucentLightVolume = false,
    rectPictures = false,
    reflectScene,
    oit = false,
    objectShadow,
    water,
    waterExcludes = false,
  }: BlendShaderOptions = {},
) => {
  const code = wgslModule(
    blendProgram(translucentLitKey(key, scene), {
      clipping,
      programs: graphs ?? [],
      reads,
      fogSphere,
      offsets,
      // The water's surface and its volume are lit by one read of the sun's shadow.
      translucentShadow: water ? { ...translucentShadow, kept: true } : translucentShadow,
      volume: translucentLightVolume,
      sampledFront: !!scene.sampledFront,
      rectPictures,
      reflectScene,
      oit,
      objectShadow,
      waterExcludes,
    }),
    ...(dual ? [DUAL_SOURCE_WGSL] : []),
    ...clipDirective(clipping),
    ...(stage ? [stage] : []),
    ...(water ? [water] : []),
    ...(diagnostic ? [diagnostic] : []),
  )
  return cutBlendByPixel(code, clipping)
}
