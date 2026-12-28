import { readsCopies } from './copyLane.ts'
import { NO_RASTERS, type GraphRasters } from '../materials/graph/graphRasters.ts'
import type { WpoSet } from '../materials/graph/wpoProgram.ts'
import { blendWpo } from '../visibility/shader/wpoSets.ts'
import { TRANSLUCENT_RECT_LIGHTS_DEFAULT, blendShader, type TranslucentScene } from './shader.ts'
import type { VertexReads } from './cloudVertexText.ts'
import type { BlendGpuItem } from './state.ts'
import {
  contactShadowsOf,
  translucentLightVolumeOf,
} from '../materials/surface/blendLightSource.ts'
import {
  declaredBlendVariants,
  dualSource,
  cullPipelines,
  modePipelines,
  ofLayerKind,
  pipelinesByVariant,
  stageDescriptors,
  startedRanked,
  type BlendModePipelines,
  type FilteredProgram,
  type LayerMarkSource,
  type RankedPipelines,
  type TransmitPipelines,
} from './stagePipelines.ts'
import {
  blendingOf,
  chromaticSurface,
  cullOf,
  transmitsRank,
  variantBlending,
  variantOf,
  variantOfBlend,
  waterRank,
} from './plan/planCull.ts'
import { blendLayoutsFor, holdsShadowEdges, type blendGroupLayouts } from './groupLayouts.ts'
import { BLEND_SHADOW_EDGES_BINDING } from '../gpu/bind/bindLayout.ts'
import { foldsDepth, type ObjectShadowAtlasRead } from '../gpu/core/objectShadowRead.ts'
import { createRoutedPipelines } from './routedPipelines.ts'
import { track } from '../lighting/deferred/compileLedger.ts'
import { createReach, type Reach, type ReachedBy } from './reach.ts'
import { filtersDisplay } from './equations.ts'
import { blendCatchUp } from './blendCatchUp.ts'
import { families } from '../session/host/families.ts'
import type { Clipping } from '../gpu/core/clipDistances.ts'
import {
  blendVariantPipeline,
  DIAGNOSTIC_BLEND_WGSL,
  type DiagnosticGpuVariant,
} from '../diagnostic/experiments/gpuVariant.ts'
import { feedbackConstants } from '../materials/virtual/requestWgsl.ts'
import { blendTargets } from './blendTargets.ts'
import { RESPONSIVE_TARGET } from './responsive.ts'
import { LAYER_MOTION_TARGET, LAYER_MOTION_VERTEX, layerMotionLayout } from './layerMotionWgsl.ts'
import { BLEND_LAYER_MOTION_PASS } from '../diagnostic/time/stage/passLabels.ts'
import { madeOnce } from '../gpu/core/madeOnce.ts'
import { HOLDOUT_TARGET } from './holdout.ts'
import { blendModeConstant } from '../materials/surface/materialBlending.ts'
import { createFrontStages, prepareFrontStage } from './frontStage.ts'
import { createRadianceMarkStage, prepareRadianceMarkStage } from './radianceMarkStage.ts'
import { createObjectShadowStage } from './objectShadow/objectShadowStage.ts'
import { cutsWater } from './objectShadow/objectShadowWgsl.ts'
import { objectShadowClocks } from './objectShadow/objectShadowClocks.ts'
import { PLAIN_VARIANT, type BlendVariant } from './variant.ts'
import { createDualPasses } from './dualPasses.ts'
import { createOitPipelines } from './oit/oitPipelines.ts'
import { oitProgramsWanted } from './oit/oitDevice.ts'
import { createSkyFacePipelines } from './skyFace.ts'
import { createWaterPipelines } from '../modules/water/engine.ts'
import { waterWgsl } from '../modules/water/stage/engine.ts'
import { createForwardVariants, type ForwardLit } from '../lighting/deferred/forwardVariants.ts'
import { variantLabel, type ContractKey } from '../lighting/deferred/contractCuts.ts'
import { blendGraphsAnimated, graphProgramsOf } from './graphWgsl.ts'
import type { LightAtlasFormat } from '../gpu/core/lightAtlasFormat.ts'
import {
  grantsTranslucentReflection,
  translucentReflectionLight,
} from '../gpu/core/translucentReflection.ts'
import {
  TRANSLUCENT_SHADOW_DEFAULT,
  asksOfItsOwn,
  type TranslucentMaterialShadow,
  type TranslucentShadow,
} from '../lighting/direct/shadowWgsl.ts'

/** What the pass reads of an item to be drawn: its surface, and whether it transmits. */
export type BlendedSurface = Pick<BlendGpuItem, 'surface' | 'transmissive'>

/** A blend program: its module, and the pipelines drawn with it. */
type BlendProgram = { module: GPUShaderModule; pipelines: BlendModePipelines }

/** The transmission code a scene that transmits imports (`families.transmission`). */
type TransmissionCode = Awaited<ReturnType<typeof families.transmission.load>>

/** What every blend program of a pass is compiled with. */
type BlendProgramSetup = {
  device: GPUDevice
  layout: GPUBindGroupLayout
  /** The layout of the display-filtered pipelines and whether they read the rectangle lights' pictures (`blendGroupLayouts`). */
  filtered: Pick<ReturnType<typeof blendGroupLayouts>, 'filtered' | 'pictures'>
  transmissionCode: TransmissionCode | undefined
  variant: DiagnosticGpuVariant | undefined
  feedback: boolean
  responsive: boolean
  /** Whether each program starts its layers' motion pass as it is built (`BlendPipelineOptions.layerMotion`). */
  layerMotion: boolean
  reach: Reach
  /** The pass's lit programs, once made: what a frame's pick reads. */
  programs: () => ForwardVariants<BlendProgram>
  /** The front stages every program draws its front pass with (`createFrontStages`). */
  front: ReturnType<typeof createFrontStages>
  /** The stage that marks the probe cache's cells the transparents read (`createRadianceMarkStage`). */
  radianceMark: ReturnType<typeof createRadianceMarkStage>
  layerMarks: LayerMarkSource
  objectShadow: ReturnType<typeof createObjectShadowStage>
  /** How the programs read their object's shadow in the volume read (`blendLayoutsFor`: the project switch `translucentObjectShadows` and a device that grants it), none else. */
  objectShadowRead?: ObjectShadowAtlasRead
  /** Whether `layout` holds the shadow pool's edge bounds (`holdsShadowEdges`): the programs' trace answers a window from them. */
  edges: boolean
  /** What the world asked of the programs (`BlendPipelineOptions.world`): its object shadow read asked, whatever the device grants, and the water's cut. */
  world: BlendVariant
  /** The first program's transmissive pipelines of each lobe choice, lobed then lobeless: what
   *  the others take their unlit stages from (`createTransmitPipelines`). */
  transmitted: (TransmitPipelines | undefined)[]
  /** How the programs' modules cut at a view's plane (`../gpu/core/clipDistances.ts`): none, they
   *  hold none of that code. */
  clipping?: Clipping
  /** Whether the programs hold the fog spheres' code (the project switch
   *  `fogSphereSupport`): none, they hold none of it. */
  fogSphere: boolean
  /** What the programs' vertex stage reads (`VertexReads`): the clouds' shade and the cloud image
   *  (`cloudVertex.ts`) when the project switch `cloudShadowOnTranslucent` is on or the scene holds a
   *  surface whose material has `cloudFog` (`cloudFogOf`), and the fog of the surfaces whose fog is per vertex
   *  (`fogVertexOf`); of either not read, the programs hold none of that code, and the fragment works every fog out. */
  reads: VertexReads
  /** Whether the programs read the translucent light volume (`translucentLightVolumeOf`): the scene
   *  holds a surface lit from it; none, they hold none of that code. */
  translucentLightVolume: boolean
  /** How the programs' fragments read a light's shadow, the project switches
   *  `shadowTranslucentQuality` and `shadowTranslucentLocalLights` (`TranslucentShadow`), and what
   *  some surface of the scene asks of its own (`translucentShadowOf`), the water's included. */
  translucentShadow: TranslucentShadow
  /** What the scene decides of the programs' lights (`TranslucentScene`): whether they light a rectangle light as a rectangle, the
   *  project switch `translucentRectLights`, and whether they hold the contact shadows' code, for the surfaces whose material asks
   *  (`contactShadowsOf`). */
  scene: TranslucentScene
  /** Whether the scene holds a thin water: the programs hold its stage (`waterWgsl`). */
  water: boolean
  /** Whether a filter reads the water's separated sun now (`BlendPipelineOptions.waterSeparate`). */
  waterSeparate: () => boolean
  /** The format the programs read the probe cache's final maps in where their fragments reflect the scene (`grantsTranslucentReflection`), else none. */
  reflectScene: LightAtlasFormat | undefined
  /** Whether the programs hold the stage that collects the layers the pixels sort (the variant's `oit`, the project switch `sortedTranslucentPixels`, outside a diagnostic variant, on a device that grants the buffer: `grantsOit`). */
  oit: boolean
  /** The programs of the graphs the items wear (`graphProgramsOf`). */
  graphs: ReturnType<typeof graphProgramsOf>
  /** The offsets of those programs the session holds, which the vertex stages move vertices by. */
  offsets: WpoSet
}
type ForwardVariants<P> = Awaited<ReturnType<typeof createForwardVariants<P>>>

/** Whether a surface of `items` wears a material that receives the clouds in its fog (`cloudFog`):
 *  the programs then read the clouds per vertex. */
export const cloudFogOf = (items: readonly BlendedSurface[]) =>
  items.some((item) => item.surface.cloudFog === true)

/** Whether a surface of `items` takes its fog per vertex: its material takes any fog and works it out for the
 *  vertex (not `computeFogPerPixel`, not thin water, not opted out). The programs then lay the fog in the
 *  vertex stage; without such a surface they compile without its lanes (`cloudVertexText`). */
export const fogVertexOf = (items: readonly BlendedSurface[]) =>
  items.some(
    ({ surface }) => surface.fog !== false && !surface.computeFogPerPixel && surface.water !== true,
  )

/** What some surface of `items` asks of its own about the shadows its fragments read
 *  (`VisMaterial.translucentLocalLightShadow` and the two after it): the shadow code the programs
 *  hold beside the project's switches' (`TranslucentMaterialShadow`). */
export function translucentShadowOf(
  items: readonly BlendedSurface[],
  waterSunTrace = false,
): TranslucentMaterialShadow {
  const asked = { local: false, localTrace: false, directionalTrace: false }
  for (const { surface } of items) {
    asked.local ||= surface.translucentLocalLightShadow === true
    asked.localTrace ||= (surface.translucentLocalLightShadowQuality ?? 0) > 0
    asked.directionalTrace ||=
      (surface.translucentDirectionalLightShadowQuality ?? 0) > 0 ||
      (waterSunTrace && surface.water === true)
  }
  return asked
}

/** Whether programs built for the surfaces' asks `held` hold the code of those `needed`. */
export const coversTranslucentShadow = (
  held: TranslucentMaterialShadow | undefined,
  needed: TranslucentMaterialShadow,
) =>
  !asksOfItsOwn(needed) ||
  (!!held &&
    (held.local || !needed.local) &&
    (held.localTrace || !needed.localTrace) &&
    (held.directionalTrace || !needed.directionalTrace))

/** What the scene's materials and settings reach now (`reach.ts`): normal in the forward lighting with a transmissive item (it
 *  draws on it under a diagnostic), every variant an item declares (`declaredBlendVariants`), the responsiveness pass
 *  when it is drawn now, the distortion when an item refracts, the display layers when a mode filters. A change compiles its own, off the frame.
 *  No item, no blend program (#1362). */
export function reachedBy(
  items: readonly BlendedSurface[],
  responsive: boolean,
  variant: DiagnosticGpuVariant | undefined,
): ReachedBy {
  const declared = declaredBlendVariants(items)
  return {
    variants: declared,
    responsive,
    refracts: items.some((item) => item.surface.refracts),
    chromatic: items.some((item) => item.transmissive && chromaticSurface(item.surface)),
    filtered:
      !variant &&
      declared.some((declaredVariant) => filtersDisplay(variantBlending(declaredVariant)!)),
    holdout: declared.some(
      (declaredVariant) => variantBlending(declaredVariant) === 'alphaHoldout',
    ),
  }
}

const reachOf = (
  items: readonly BlendedSurface[],
  responsive: boolean,
  variant: DiagnosticGpuVariant | undefined,
) => createReach(reachedBy(items, responsive, variant))

/** What the pipelines of a pass are built with beside its items. */
export interface BlendPipelineOptions {
  /** The key the first frame's lighting asks for (`createForwardVariants`). */
  lit?: ForwardLit
  /** Whether the session holds transmission, whatever its items (`growth.ts`). */
  holdsTransmission?: boolean
  /** How the modules cut at a view's plane (`../gpu/core/clipDistances.ts`): none, they hold none
   *  of that code. */
  clipping?: Clipping
  /** Whether the programs read the clouds' shade per vertex (the project switch
   *  `cloudShadowOnTranslucent`, `cloudVertex.ts`): with it, the programs read the clouds per
   *  vertex whatever the scene; without, those of a scene that holds a `cloudFog` surface do. */
  cloudShade?: boolean
  /** How the programs' fragments read a light's shadow (the project switches
   *  `shadowTranslucentQuality` and `shadowTranslucentLocalLights`, read once when the session
   *  opens, a later write refused by name): the defaults, one sample of the sun's map, unless given. */
  translucentShadow?: TranslucentShadow
  /** Whether the programs light a rectangle light as a rectangle (the project switch
   *  `translucentRectLights`, read once when the session opens, a later write refused by name): as
   *  a point light unless given. */
  translucentRectLights?: boolean
  /** Whether the nearest translucent layer is lit by the sampled lighting (`lightsFrontLayer`): the programs read the light it left. */
  sampledFront?: boolean
  /** Whether the programs hold the fog spheres' code (the project switch
   *  `fogSphereSupport`, on unless false). */
  fogSphere?: boolean
  /** The graph outputs the session holds (`WebgpuVisState.rasters`): the offsets its vertex stages
   *  move vertices by. */
  rasters?: GraphRasters
  /** Whether the settings trace the transparents' front layer (`reflectionFrontLayer`): the front stage compiled is the one
   *  that writes the reflecting surface, else the covering depth's alone. */
  frontLayer?: boolean
  /** Whether the water's settings trace the scene (`waterTraces`): the front stage is then compiled
   *  for the reflecting surface wherever the items hold a thin water. */
  waterReflects?: boolean
  /** Whether the programs hold the full trace of the sun's shadow for the water, which
   *  `thinWaterPagedShadowFiltering` marks it with (`thinWaterShadersSupportPagedShadowFiltering`, read when the
   *  session opens, a later write refused by name). */
  waterSunTrace?: boolean
  /** Whether a filter reads the water's sun apart from the rest of its light (the separated sun, `waterKeepsSun`), asked as the
   *  programs are prepared: the shading that writes it is compiled with them then, by the first image that wants it else. */
  waterSeparate?: () => boolean
  /** Whether the settings mark the probe cache from the translucent surfaces (`viewProbeTranslucencyReflectionsProbeCache`): the mark stage
   *  (`radianceMarkStage.ts`) is then compiled with the scene, else at the first frame that asks it. */
  radianceMark?: boolean
  /** Whether the temporal pass runs (`taaWanted`): each program then starts its layers' motion pass
   *  (`movedOf`) as it is built, no frame waiting, so the first image that draws layers finds it
   *  started; else that image starts it (`drawLayerMotion`). */
  layerMotion?: boolean
  /** What the world asks of the programs (`BlendVariant`): with `exclusion`, the world holds a water exclusion volume, the water programs cut the surface inside a volume that excludes its body and the vertex stage carries the body's rank; with `objectShadow`, the volumetric translucent shadows are cast (`volumetricShadowsOn`: the project switch `translucentObjectShadows`, with the classic maps), the programs read their object's shadow, on a device that grants it (`objectShadowAtlasRead`), and their group-0 layouts hold the read's bindings; with `oit`, the project switch `sortedTranslucentPixels`, the programs hold the stage that collects the layers a pixel sorts, on a device that grants it. Programs and layouts are built again when it changes (`followBlendWorld`). */
  world?: BlendVariant
  /** The closures per pixel the graph programs are compiled for (`limitOf`, the runtime's applied limit): the programs of a material with a closure tree hold that many. */
  closures?: number
}

/** Builds the forward-material pipelines for transparent draws, the transmissive stages of a
 *  scene that transmits among them. They light with the code the scene's lights need, as the
 *  opaque resolve (`createForwardVariants`): `lit`, the key their first frame asks for. */
export async function createWebgpuBlendPipelines(
  device: GPUDevice,
  items: readonly BlendedSurface[],
  variant?: DiagnosticGpuVariant,
  feedback = true,
  sharedLayout?: GPUBindGroupLayout,
  responsive = false,
  options: BlendPipelineOptions = {},
) {
  const {
    lit,
    holdsTransmission,
    frontLayer = false,
    waterReflects = false,
    radianceMark = false,
  } = options
  // The forward materials' layout, which the feedback-free diagnostic pipelines share: the
  // group's table (`blendLayoutEntries`), the view uniform at its size.
  const layouts = blendLayoutsFor(
    device,
    options.world?.objectShadow ?? false,
    oitProgramsWanted(!!options.world?.oit, device, options.world?.objectShadow),
  )
  const blendBindGroupLayout = sharedLayout ?? layouts.full
  // The transmissive stages exist for a scene that transmits, outside any diagnostic variant:
  // under one, a transmissive item draws as one more blend, the same fragment stage measured on
  // all. A session that holds one (`holdsTransmission`) builds them whatever its items: one granted
  // for copies that have not joined yet (`growth.ts`).
  const transmits = !variant && (!!holdsTransmission || items.some((item) => item.transmissive))
  // Their code, transmission's, is imported by the first scene that transmits, and awaited here as
  // the scene's other resources are, before any frame (#1353). An import that could not load is
  // the scene's refusal (`FAMILY_LOAD_FAILED`), never a scene without its transmission.
  const transmissionCode = transmits ? await families.transmission.load() : undefined
  const setup = blendProgramSetup(
    {
      device,
      layout: blendBindGroupLayout,
      filtered: layouts,
      objectShadowRead: layouts.read,
      edges: holdsShadowEdges(blendBindGroupLayout),
      transmissionCode,
      variant,
      feedback,
      responsive,
      programs: () => programs,
    },
    items,
    options,
  )
  const programs = await createForwardVariants((key) => blendProgram(setup, key), lit, device)
  await prepareRadianceMarkStage(setup.radianceMark, items, radianceMark)
  await prepareFrontStage(
    setup.front,
    items,
    frontLayer || (waterReflects && items.some((item) => item.surface.water)),
  )
  return { blendBindGroupLayout, blendPipelines: programs.base.pipelines }
}

/** What a pass fixes before its items and options are read (`blendProgramSetup`). */
type BlendProgramBase = Pick<
  BlendProgramSetup,
  | 'objectShadowRead'
  | 'edges'
  | 'device'
  | 'layout'
  | 'filtered'
  | 'transmissionCode'
  | 'variant'
  | 'feedback'
  | 'responsive'
  | 'programs'
>

/** The setup every program of a pass is compiled with, from the pass's `base`, its `items` and
 *  its `options`. */
function blendProgramSetup(
  base: BlendProgramBase,
  items: readonly BlendedSurface[],
  options: BlendPipelineOptions,
): BlendProgramSetup {
  const {
    clipping,
    cloudShade = false,
    translucentShadow: projectShadow = TRANSLUCENT_SHADOW_DEFAULT,
    translucentRectLights = TRANSLUCENT_RECT_LIGHTS_DEFAULT,
    sampledFront = false,
    fogSphere = true,
    rasters = NO_RASTERS,
    waterSunTrace = false,
    waterSeparate = () => false,
    world = PLAIN_VARIANT,
    closures,
    layerMotion = false,
  } = options
  const graphs = graphProgramsOf(items, closures)
  const offsets = blendWpo(rasters, graphs)
  const translucentShadow = {
    ...projectShadow,
    materials: translucentShadowOf(items, waterSunTrace),
    ...(base.edges && { edges: BLEND_SHADOW_EDGES_BINDING }),
  }
  return {
    ...base,
    layerMotion,
    reach: reachOf(items, base.responsive, base.variant),
    graphs,
    oit: oitProgramsWanted(!!world.oit && !base.variant, base.device, world.objectShadow),
    water: items.some((item) => item.surface.water === true),
    waterSeparate,
    world,
    offsets,
    front: createFrontStages(base.device, clipping, graphs, offsets, world),
    radianceMark: createRadianceMarkStage(base.device, clipping, graphs, offsets),
    objectShadow: createObjectShadowStage(base.device, clipping, graphs, offsets, world),
    transmitted: [],
    clipping,
    fogSphere,
    reads: { clouds: cloudShade || cloudFogOf(items), fog: fogVertexOf(items) },
    reflectScene: grantsTranslucentReflection(base.device)
      ? translucentReflectionLight(base.device)
      : undefined,
    translucentLightVolume: translucentLightVolumeOf(items),
    translucentShadow,
    layerMarks: { clipping, graphs, offsets, translucentShadow },
    scene: { rectLights: translucentRectLights, contact: contactShadowsOf(items), sampledFront },
  }
}

/** The blend module's text lit with the code `key` leaves in, with the transmissive stages of a
 *  scene that transmits — the dual blend among them where the device grants it. */
function blendModuleCode(setup: BlendProgramSetup, key: ContractKey, pictures: boolean) {
  const { transmissionCode, variant, device } = setup
  const dual = !!transmissionCode && dualSource(device)
  const { scene } = setup
  const stage = transmissionCode?.transmitWgsl(
    key,
    dual,
    setup.graphs,
    setup.reads,
    asksOfItsOwn(setup.translucentShadow.materials!),
    scene,
    setup.oit,
  )
  return blendShader(key, {
    stage,
    diagnostic: variant ? DIAGNOSTIC_BLEND_WGSL : undefined,
    dual,
    clipping: setup.clipping,
    graphs: setup.graphs,
    offsets: setup.offsets,
    reads: setup.reads,
    fogSphere: setup.fogSphere,
    translucentShadow: setup.translucentShadow,
    translucentLightVolume: setup.translucentLightVolume,
    rectPictures: pictures,
    reflectScene: setup.reflectScene,
    scene,
    oit: setup.oit,
    objectShadow: setup.objectShadowRead,
    waterExcludes: setup.world.exclusion,
    water: setup.water
      ? waterWgsl(
          key,
          setup.graphs,
          setup.reads,
          asksOfItsOwn(setup.translucentShadow.materials!),
          scene,
          setup.world.exclusion,
          setup.world.ripples,
          !!setup.reflectScene,
        )
      : undefined,
  })
}

/** The blends' own pipelines on `module`: each variant's — a mode in a lighting program —, and the display-filtered (routed) ones. */
function blendModeSet(
  setup: BlendProgramSetup,
  module: GPUShaderModule,
  filtered: FilteredProgram,
  selected: ReturnType<typeof blendVariantPipeline>,
) {
  const { device, layout, feedback } = setup
  const { writeMask } = selected
  return {
    perVariant: modePipelines(device, module, layout, selected, feedback),
    routed: createRoutedPipelines(device, module, layout, filtered, feedback, (mode) =>
      blendTargets(mode, writeMask, feedback, true),
    ),
  }
}

/** The fragment of a pass of the blends that draws no light and asks no feedback: `entryPoint` of `module` into `target` alone,
 *  `constants` beside the feedback's. */
const unlitFragment = (
  module: GPUShaderModule,
  entryPoint: string,
  target: GPUColorTargetState,
  constants: Record<string, number> = {},
): GPUFragmentState => ({
  module,
  entryPoint,
  constants: { ...feedbackConstants(false), ...constants },
  targets: [target],
})

/** The responsiveness pass of the blends: one target, no light, no feedback, the three culls. */
function responsivePipelines(
  device: GPUDevice,
  module: GPUShaderModule,
  layout: GPUBindGroupLayout,
) {
  return cullPipelines(
    device,
    module,
    layout,
    unlitFragment(module, 'fsBlendResponsive', RESPONSIVE_TARGET),
    [],
  )
}

/** The layers' motion pass of the blends: its own vertex stage (`vsMoved`), one target, its own group,
 *  no light, no feedback, the three culls, made at their first start (`movedOf`). */
const movedPipelines = (device: GPUDevice, module: GPUShaderModule, layout: GPUBindGroupLayout) =>
  madeOnce(() =>
    cullPipelines(
      device,
      module,
      layout,
      unlitFragment(module, 'fsBlendMoved', LAYER_MOTION_TARGET),
      [layerMotionLayout(device)],
      BLEND_LAYER_MOTION_PASS,
      LAYER_MOTION_VERTEX,
    ),
  )

/** The alpha holdout's accumulation: one target, no light, no feedback, a mode's three culls compiled
 *  once the holdout is reached (`reach.ts`), the mode a constant of the pipeline; the variants it is asked by are the modes' in the forward lighting. */
function holdoutPipelines(device: GPUDevice, module: GPUShaderModule, layout: GPUBindGroupLayout) {
  return pipelinesByVariant(device, (variant) =>
    stageDescriptors(
      device,
      module,
      layout,
      unlitFragment(
        module,
        'fsBlendHoldout',
        HOLDOUT_TARGET,
        blendModeConstant(variantBlending(variant)!),
      ),
      false,
      [],
    ),
  )
}

/** The transmissive items' pipelines, on the same module (`./transmission/pipelines.ts`): their
 *  unlit stages, the first program's of its lobe choice — the modulation pass's request stage reads the lobes'
 *  maps. */
function transmissionOf(
  setup: BlendProgramSetup,
  module: GPUShaderModule,
  filtered: FilteredProgram,
  key: ContractKey,
) {
  const { device, layout, feedback, transmissionCode } = setup
  const lobes = +!!key.lobeless
  const transmission = transmissionCode?.createTransmitPipelines(
    device,
    module,
    layout,
    feedback,
    dualSource(device),
    filtered,
    setup.transmitted[lobes],
  )
  setup.transmitted[lobes] ??= transmission
  return transmission
}

/** The responsiveness pipeline of a rank: the transmissive stages' where it transmits. */
const responsiveOf = (
  transmission: TransmitPipelines | undefined,
  blends: ReturnType<typeof responsivePipelines>,
): BlendModePipelines['responsive'] =>
  ofLayerKind(transmission && ((rank) => transmission.responsive.at(rank)), (rank) =>
    blends[cullOf(rank)].get(),
  )

/** The layers' motion pipeline of a rank: the transmissive stages' where it transmits. None is waited
 *  for (`startedRanked`): the pass goes without one still compiling, the image then following no
 *  layer's motion; `start` compiles both kinds ahead, called here already where `ahead`
 *  (`BlendProgramSetup.layerMotion`). */
const movedOf = (
  transmission: TransmitPipelines | undefined,
  blends: ReturnType<typeof movedPipelines>,
  ahead: boolean,
): RankedPipelines => {
  const transmitted = transmission?.moved,
    own = startedRanked(blends)
  const start = () => {
    own.start!()
    transmitted?.start?.()
  }
  if (ahead) start()
  return { ...ofLayerKind(transmitted && ((rank) => transmitted.at(rank)), own.at), start }
}

/** The holdout pipeline of a rank: the transmissive stages' where it transmits. */
const holdoutOf = (
  transmission: TransmitPipelines | undefined,
  blends: ReturnType<typeof holdoutPipelines>,
): BlendModePipelines['holdout'] =>
  ofLayerKind(transmission && ((rank) => transmission.holdout.at(rank)), (rank) => {
    const mode = blendingOf(rank)
    return mode ? blends.at(variantOfBlend(mode, 'forward'), cullOf(rank)) : undefined
  })

/** The pipeline a plan rank is drawn with: its fallback under a diagnostic variant, the water's
 *  refused. */
const blendAtOf =
  (
    transmission: TransmitPipelines | undefined,
    set: ReturnType<typeof blendModeSet>,
  ): BlendModePipelines['at'] =>
  (rank, filtered = false) => {
    // A transmissive rank: its fallback, or under a diagnostic variant the normal mode's.
    if (waterRank(rank))
      throw new Error(`blend pipeline rank ${rank} is the water's: only its pass draws it`)
    if (transmission && transmitsRank(rank)) return transmission.over.at(rank, filtered)
    if (!transmitsRank(rank) && !blendingOf(rank))
      throw new Error(`blend pipeline rank ${rank} names no blending mode`)
    const variant = transmitsRank(rank) ? variantOfBlend('normal', 'forward') : variantOf(rank)
    return (filtered ? set.routed.filtered : set.perVariant).at(variant, cullOf(rank))
  }

/** The display-filtered pipelines' program, its layout and its module: `module`, the program's, or, on a device that grants no
 *  seventeenth sampled texture, the one that lights a rectangle plain, made at their first use. */
function filteredProgram(
  setup: BlendProgramSetup,
  key: ContractKey,
  module: GPUShaderModule,
  label: string,
): FilteredProgram {
  let plain: GPUShaderModule | undefined
  return {
    layout: setup.filtered.filtered,
    module: () =>
      setup.filtered.pictures
        ? module
        : (plain ??= setup.device.createShaderModule({
            label: `${label} no rectangle pictures`,
            code: blendModuleCode(setup, key, false),
          })),
  }
}

/** The stages of the program past its blends, compiled for what the scene reaches (`reach.state`) when called: the
 *  transmission's, the double passes' and the water's. */
function otherStages(
  reach: Reach,
  transmission: TransmitPipelines | undefined,
  dualPasses: ReturnType<typeof createDualPasses> | undefined,
  water: ReturnType<typeof createWaterPipelines> | undefined,
) {
  return () => [
    transmission?.precompile(reach.state),
    dualPasses?.precompile(reach.state),
    water?.prepare(),
  ]
}

/** The program kept up with what the scene reaches: what it reaches later compiled at each change of the reach (the blends' modes
 *  catching up and `others`) — asked, the frames waiting for it, or, for a layer that has not joined (`held` false), started, the
 *  layer waiting for it —; and the `prepare` of a layer about to join, which widens this program's scope by its own without telling
 *  the programs (the frames wait for none): everything it reaches is compiled there, the routed modes, the display program, the
 *  holdout, the responsive, the transmission, the double passes and the water included; then in the other programs, awaited too
 *  (`announce`). */
function catchUpReach(
  device: GPUDevice,
  reach: Reach,
  blendsCatchUp: ReturnType<typeof blendCatchUp>,
  others: ReturnType<typeof otherStages>,
): BlendModePipelines['prepare'] {
  reach.onChange((held) => {
    const modes = held ? blendsCatchUp.ask() : blendsCatchUp.prepare()
    const compiling = Promise.all([modes, ...others()])
    track(device, compiling, held, 'blend mode programs')
    return compiling
  })
  return (next) => {
    reach.reach(next, true)
    return Promise.all([blendsCatchUp.prepare(), ...others()]).finally(() => reach.announce())
  }
}

/** The thin water's pipelines of `module`, in a scene that holds some (`setup.water`). */
function waterOf(setup: BlendProgramSetup, module: GPUShaderModule) {
  const { device, layout, feedback } = setup
  return setup.water
    ? createWaterPipelines(device, module, layout, feedback, setup.waterSeparate, setup.world)
    : undefined
}

/** The stage of `module` that collects the layers a pixel sorts, in a program that sorts them
 *  (`setup.oit`). */
function oitOf(setup: BlendProgramSetup, module: GPUShaderModule) {
  const { device, layout, feedback } = setup
  return setup.oit
    ? createOitPipelines(device, module, layout, feedback, foldsDepth(setup.objectShadowRead))
    : undefined
}

/** The module lit with the code `key` leaves in, and its pipelines, each made at its first use or by
 *  `precompile`. */
async function blendProgram(setup: BlendProgramSetup, key: ContractKey): Promise<BlendProgram> {
  const { device, layout, variant, feedback, reach } = setup
  // Without a variant, production compiles no diagnostic stage and has no write mask of its own.
  const selected = blendVariantPipeline(variant)
  const label = `BLEND${variantLabel(key)}`
  const module = device.createShaderModule({ label, code: blendModuleCode(setup, key, true) })
  const filtered = filteredProgram(setup, key, module, label)
  const set = blendModeSet(setup, module, filtered, selected)
  const responsiveBlends = responsivePipelines(device, module, layout)
  const movedBlends = movedPipelines(device, module, layout)
  const holdoutBlends = holdoutPipelines(device, module, layout)
  const transmission = transmissionOf(setup, module, filtered, key)
  const dualPasses = transmission?.dual
    ? createDualPasses(device, module, layout, selected, feedback, transmission, (...a) =>
        pipelines.at(...a),
      )
    : undefined
  const water = waterOf(setup, module)
  const blendsCatchUp = blendCatchUp(device, reach, set, responsiveBlends, holdoutBlends, !!variant)
  const others = otherStages(reach, transmission, dualPasses, water)
  // What the program is built with is awaited here; what the scene reaches later is asked, the
  // frames waiting for it — or, for a layer that has not joined, started, the layer waiting for it.
  const prepare = catchUpReach(device, reach, blendsCatchUp, others)
  await Promise.all([blendsCatchUp.prepare(), ...others()])
  const pipelines: BlendModePipelines = {
    mask: set.routed.mask,
    graphs: setup.graphs.map((program) => program.id),
    copies: readsCopies(setup.graphs),
    graphClocks: blendGraphsAnimated(setup.graphs),
    shadowClocks: objectShadowClocks(setup.graphs),
    reads: setup.reads,
    scene: setup.scene,
    translucentLightVolume: setup.translucentLightVolume,
    translucentShadow: setup.translucentShadow.materials,
    transmission,
    dualPasses,
    water,
    front: setup.front,
    radianceMark: setup.radianceMark,
    layerMarks: setup.layerMarks,
    objectShadow: setup.objectShadow,
    objectShadowCut: cutsWater(setup.world.exclusion, setup.graphs),
    world: setup.world,
    objectShadowRead: setup.objectShadowRead,
    reach: reach.reach,
    prepare,
    lit: (frame, lobed, gate) => setup.programs().drawnWith(frame, lobed, gate).pipelines,
    litSwapped: (frame, lobed) => setup.programs().swapped(frame, lobed),
    litAwaited: (frame, lobed) => setup.programs().awaited(frame, lobed),
    skyFace: createSkyFacePipelines(device, module, layout, selected, feedback),
    responsive: responsiveOf(transmission, responsiveBlends),
    // A program that sorts its layers per pixel carries the primitive's order where the motion stage
    // reads the item's rank: it draws no layers' motion, the image following none.
    moved: setup.oit ? undefined : movedOf(transmission, movedBlends, setup.layerMotion),
    holdout: holdoutOf(transmission, holdoutBlends),
    oit: oitOf(setup, module),
    at: blendAtOf(transmission, set),
  }
  return { module, pipelines }
}

export type { DualPasses } from './dualPasses.ts'
