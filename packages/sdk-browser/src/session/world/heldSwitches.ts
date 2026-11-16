/**
 * WHAT A WORLD HOLDS FOR THE SESSIONS IT OPENS, and the accessors over it (`switches.ts`,
 * `worldSwitches`): the registry's resolved values, the render scale, the frame cap and whether it
 * draws as asked, the effect chain and the effects module's word on it, the path tracing module's
 * word on the views, the volumes module's word on the heterogeneous volumes, the decals module's word
 * on the scenes' decals, the subsurface module's word on the images, the water module's word on
 * their single-layer water, the ambient occlusion module's word on their occlusion, the hair
 * module's word on their strands, the fog module's word on their fog volumes, the translucency volume module's word on their translucency lighting volume, the reflection captures module's word on their captures, the planar reflections module's word on their mirrors, the sorted translucency module's word on their layers' sorting, the traced reflections module's word on their traced reflections, the bounce module's word on their bounced light, the shadows module's word on their lights' shadows, the light profiles module's word on their lamps' profiles, the rect light pictures module's word on their rectangles' pictures, the automatic exposure module's word on their exposure, the displacement module's word on their displaced surfaces, the virtual textures module's word on their textures' streaming, the baked light module's word on their lightmap, the instruments module's word on their debug views, the deformation module's word on the sessions, the guides, the
 * ambient cubemap's cube and the particle pools;
 * the switches with a setting of the registry of their own, the render scale the world's quality
 * writes, the ambient cubemap, and the switches the open session answers.
 */
import type { MeasuredWorld } from '../explorer.ts'
import type { WorldOptions } from './options.ts'
import { createWorldEffects } from '../../../../sdk-core/src/world/effect/defaultChain.ts'
import { createEffectsGate } from '../../modules/effects/world/engine.ts'
import { createGuideSet } from '../../modules/guides/engine.ts'
import { createPathTracingGate } from '../../modules/pathTracing/world/engine.ts'
import { createVolumesGate } from '../../modules/volumes/world/engine.ts'
import { createDecalsGate } from '../../modules/decals/world/engine.ts'
import { createSubsurfaceGate } from '../../modules/subsurface/world/engine.ts'
import { createDeformationGate } from '../../modules/deformation/world/engine.ts'
import { createSampledLightsGate } from '../../modules/sampledLights/world/engine.ts'
import { createWaterGate } from '../../modules/water/world/engine.ts'
import { createAmbientOcclusionGate } from '../../modules/ambientOcclusion/world/engine.ts'
import { createHairGate } from '../../modules/hair/world/engine.ts'
import { createFogGate } from '../../modules/fog/world/engine.ts'
import { createTranslucencyVolumeGate } from '../../modules/translucencyVolume/world/engine.ts'
import { createReflectionCapturesGate } from '../../modules/reflectionCaptures/world/engine.ts'
import { createPlanarReflectionsGate } from '../../modules/planarReflections/world/engine.ts'
import { createSortedTranslucencyGate } from '../../modules/sortedTranslucency/world/engine.ts'
import { createReflectionsGate } from '../../modules/reflections/world/engine.ts'
import { createBounceGate } from '../../modules/bounce/world/engine.ts'
import { createShadowsGate } from '../../modules/shadows/world/engine.ts'
import { createSkyGate } from '../../modules/sky/world/engine.ts'
import { createLightProfilesGate } from '../../modules/lightProfiles/world/engine.ts'
import { createLightFunctionsGate } from '../../modules/lightFunctions/world/engine.ts'
import { createAutoExposureGate } from '../../modules/autoExposure/world/engine.ts'
import { createDisplacementGate } from '../../modules/displacement/world/engine.ts'
import { createRectLightPicturesGate } from '../../modules/rectLightPictures/world/engine.ts'
import { createVirtualTexturesGate } from '../../modules/virtualTextures/world/engine.ts'
import { createBakedLightGate } from '../../modules/bakedLight/world/engine.ts'
import { createInstrumentsGate } from '../../modules/instruments/world/engine.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/engine.ts'
import type { RenderScale } from '../../frame/scale/renderScaleOption.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { WorldSettings } from './settings.ts'
import { renderScaleOf } from './quality.ts'
import type { TemporalAntialiasingLevel } from '../../../../sdk-core/src/contracts/compilerAbi.ts'
import {
  temporalAntialiasingLevel,
  type TemporalAntialiasingOption,
} from '../../../../sdk-core/src/contracts/materialOptions.ts'
import type { WorldFamilies } from './ruledSwitches.ts'
import {
  resolveAmbientCubemap,
  type AmbientCubemapOptions,
} from '../../../../sdk-core/src/contracts/ambientCubemapOptions.ts'
import { renewSkyLightCubemap } from '../../../../sdk-core/src/modules/sky/skyLightCubemap.ts'

/** What of the world's runtime the switches reach: its open session, whether a session read the
 *  settings (a setting decided when the world opens is then refused, `ruledSwitches`; never while
 *  an opening still waits before its read), and a frame. */
export interface SwitchedRuntime {
  readonly explorer: MeasuredWorld | null
  readonly settingsRead?: boolean
  invalidate(): void
}

/** The words of the modules behind the pass slots — the path tracing's, the volumes', the decals',
 *  the subsurface scattering's, the sampled lighting's, the water's, the ambient occlusion's, the
 *  hair's, the fog's, the automatic exposure's, the displacement's —, the light profiles module's, the rect light pictures module's, the virtual textures module's, the baked light module's, the instruments module's and the deformation module's, one each for the world's life, held with its switches
 *  and handed by reference to every session it opens (`heldSwitches`). */
const slotGates = () => ({
  // The path tracing module's word on the world's views, every session reading it live: whether
  // they are drawn by the path tracer, which its life writes; off until the module starts.
  pathTracingGate: createPathTracingGate(),
  // The volumes module's word on the world's heterogeneous volumes, every session reading it live:
  // whether they draw, which its life turns; on until the module stops.
  volumesGate: createVolumesGate(),
  // The decals module's word on the scenes' decals, every session reading it live: whether they
  // draw, which its life turns; on until the module stops.
  decalsGate: createDecalsGate(),
  // The subsurface module's word on the world's images, every session reading it live: whether
  // their views scatter the light under the subsurface-profile surfaces, which its life turns; on
  // until the module stops.
  subsurfaceGate: createSubsurfaceGate(),
  // The deformation module's word on the world's sessions: whether they draw their models
  // deformed, which its life turns and each follows when told; on until the module stops.
  deformationGate: createDeformationGate(),
  // The sampled lights module's word on the world's images, every session reading it live:
  // whether their views are lit by the sampled lighting, which its life turns; off until the
  // module starts.
  sampledLightsGate: createSampledLightsGate(),
  // The water module's word on the world's images, every session reading it live: whether their
  // views shade their single-layer water, which its life turns; on until the module stops.
  waterGate: createWaterGate(),
  // The ambient occlusion module's word on the world's images, every session reading it live:
  // whether their views draw the occlusion, which its life turns; on until the module stops.
  ambientOcclusionGate: createAmbientOcclusionGate(),
  // The hair module's word on the world's images, every session reading it live: whether their
  // views draw the hair strands, which its life turns; on until the module stops.
  hairGate: createHairGate(),
  // The fog module's word on the world's images, every session reading it live: whether their
  // views draw the volumetric fog's volume and the local fog volumes, which its life turns; on
  // until the module stops.
  fogGate: createFogGate(),
  // The light profiles module's word on the world's images, every session reading it live:
  // whether their lamps wear the profiles they name, which its life turns and each follows when
  // told; on until the module stops.
  lightProfilesGate: createLightProfilesGate(),
  // The light functions module's word on the world's images, every session reading it live:
  // whether their lamps wear the light functions they name, which its life turns and each
  // follows when told; on until the module stops.
  lightFunctionsGate: createLightFunctionsGate(),
  // The rect light pictures module's word on the world's images, every session reading it live:
  // whether their rectangle lights wear the pictures they name, which its life turns and each
  // follows when told; on until the module stops.
  rectLightPicturesGate: createRectLightPicturesGate(),
  // The automatic exposure module's word on the world's images, every session reading it live:
  // whether their exposure may be measured, which its life turns; on until the module stops.
  autoExposureGate: createAutoExposureGate(),
  // The displacement module's word on the world's images, every session reading it live: whether
  // their displaced surfaces are tessellated, which its life turns; on until the module stops.
  displacementGate: createDisplacementGate(),
  // The virtual textures module's word on the world's images, every session reading it live:
  // whether they stream the tiles their textures are read at, which its life turns and each
  // follows when told; on until the module stops.
  virtualTexturesGate: createVirtualTexturesGate(),
  // The baked light's and the instruments' words, read live: its lightmap, its debug views.
  bakedLightGate: createBakedLightGate(),
  instrumentsGate: createInstrumentsGate(),
})

/** What the world holds for the sessions it opens: the registry's resolved values, read where a
 *  session opens; the render scale, the frame cap and whether it draws as asked; the effect chain
 *  and the guides, one for the world's life; the particle pools attached. */
export function heldSwitches(
  options: WorldOptions,
  settings: WorldSettings,
  invalidate: () => void,
) {
  const asked = options.quality?.resolution
  return {
    // The registry's resolved values, read where a session opens.
    get bounce() {
      return settings.get('bounce')
    },
    get temporalAntialiasing() {
      return settings.get('antialiasing')
    },
    get pixelError() {
      return settings.get('pixelError')
    },
    renderScale: (options.renderScale ?? (asked ? renderScaleOf(asked) : undefined)) as
      RenderScale | undefined,
    maxFrameRate: options.maxFrameRate ?? Infinity,
    // Whether its frames draw their image (`world.drawing`): every session it opens is given it.
    drawing: true,
    // One chain for the world's life: every session draws it, a change asks for a frame. It starts
    // with the bloom a view draws by default.
    effects: createWorldEffects(invalidate),
    // The effects module's word on the chain, every session reading it live: the kinds it lets
    // draw, which its hooks write, and the view's settings of each, read from the world's.
    effectsGate: createEffectsGate((field) => settings.get(field as never)),
    ...slotGates(),
    // The translucency volume module's word on the world's images, every session reading it live:
    // whether their views make the translucency lighting volume, which its life turns; on until the
    // module stops. Beside the other slot modules' words (`slotGates`), whose bound it holds.
    translucencyVolumeGate: createTranslucencyVolumeGate(),
    // The reflection captures module's word on the world's images, every session reading it live:
    // whether they make the scene's captures, which its life turns; on until the module stops.
    reflectionCapturesGate: createReflectionCapturesGate(),
    // The planar reflections module's word on the world's images, every session reading it live:
    // whether they draw the scene's mirrors, which its life turns; on until the module stops.
    planarReflectionsGate: createPlanarReflectionsGate(),
    // The sorted translucency module's word on the world's images, every session reading it live:
    // whether their views sort the layers a pixel collects, which its life turns; on until the
    // module stops.
    sortedTranslucencyGate: createSortedTranslucencyGate(),
    // The traced reflections module's word on the world's images, every session reading it live:
    // whether their views trace what their surfaces reflect, which its life turns; on until the
    // module stops.
    reflectionsGate: createReflectionsGate(),
    // The bounce module's word on the world's images, read live: on until the module stops.
    bounceGate: createBounceGate(),
    // The shadows module's word on the world's images, read live: on until the module stops.
    shadowsGate: createShadowsGate(),
    skyGate: createSkyGate(),
    guides: createGuideSet(invalidate),
    // The ambient cubemap's cube as the page last gave it, at creation or since
    // (`ambientCubemapAccessors`): what every session opens with.
    ambientCubemap: options.ambientCubemap ?? undefined,
    // The particle pools the world's emitters attach (`world.particles`); none by default.
    particles: [] as ParticlePool[],
  }
}

/** The held switches (`heldSwitches`). */
export type Held = ReturnType<typeof heldSwitches>

/** The switches with a setting of the registry of their own: bounced light, temporal antialiasing
 *  (and the scene's level) and the cut's screen error, written at the page's priority. */
export function pageAccessors(held: Held, settings: WorldSettings) {
  return {
    get bounce() {
      return held.bounce
    },
    set bounce(on: boolean) {
      settings.set('bounce', on, 'page')
    },
    /** The level asked, resolved over the page, the preset and the scene; whether the image
     *  carries it is the `'temporal antialiasing'` capability. */
    get temporalAntialiasing(): TemporalAntialiasingLevel {
      return held.temporalAntialiasing
    },
    /** The page's level; `undefined` or `null` gives the setting back to the preset and the scene. */
    set temporalAntialiasing(option: TemporalAntialiasingOption | null | undefined) {
      if (option == null) settings.clear('antialiasing', 'page')
      else settings.set('antialiasing', temporalAntialiasingLevel(option), 'page')
    },
    /** A loaded scene's level (`TEMPORAL_AA_FIELD` of its manifest): the `scene` setting, the
     *  first scene naming one deciding for the world's life. */
    sceneTemporalAntialiasing(level: TemporalAntialiasingLevel) {
      if (!settings.holds('antialiasing', 'scene')) settings.set('antialiasing', level, 'scene')
    },
    get pixelError() {
      return held.pixelError
    },
    set pixelError(value: number) {
      settings.set('pixelError', value, 'page')
    },
  }
}

/** Writes `scale` into the held switches and the open session. */
function writeRenderScale(
  held: Held,
  runtime: () => SwitchedRuntime,
  invalidate: () => void,
  scale: RenderScale | undefined,
) {
  if (scale === held.renderScale) return
  held.renderScale = scale
  runtime().explorer?.setRenderScale(scale)
  invalidate()
}

/** The render scale as the world's quality writes it (`createWorldQuality`): the page asks through
 *  `ask`, `undefined` giving the scale back to the engine's own (`STANDARD_RESOLUTION`). */
export function qualityScale(
  held: Held,
  runtime: () => SwitchedRuntime,
  invalidate: () => void,
  frames: { readonly last: FrameMetrics | null },
) {
  return {
    asked: () => held.renderScale,
    ask: (next: RenderScale | undefined) => writeRenderScale(held, runtime, invalidate, next),
    drawn: () => frames.last,
  }
}

/**
 * The ambient cubemap whole (`world.ambientCubemap`): its settings by rule (`ruledSwitches`), and its
 * cube, held by the world — given to every session it opens — and written into the open one in place
 * (`setAmbientCubemapCube`), a light a studio view swaps while the world runs, as the reference's
 * post-process volume swaps its own; the cube held given again, its texels written in place, is
 * read and made again. Read, the settings resolved and the cube held, `null` for none.
 * A cube that is not one is refused with a `TypeError` naming it, a setting out of range by its own,
 * and nothing changes.
 */
export function ambientCubemapAccessors(
  held: Held,
  families: WorldFamilies,
  runtime: () => SwitchedRuntime,
  invalidate: () => void,
) {
  return {
    get ambientCubemap() {
      return { ...families.ambientCubemap.values(), ambientCubemap: held.ambientCubemap ?? null }
    },
    set ambientCubemap({ ambientCubemap: cube, ...settings }: AmbientCubemapOptions) {
      // The cube held given again: its texels written in place since, it is read through again
      // and made again (`renewSkyLightCubemap`), as the reference's `SetCubemap` recaptures.
      if (cube && cube === held.ambientCubemap) renewSkyLightCubemap(cube)
      // Refused before anything is written: the cube, then the settings; a cube left out stays.
      resolveAmbientCubemap({ ambientCubemap: cube })
      families.ambientCubemap.set(settings)
      if (cube === undefined || (cube === null && !held.ambientCubemap)) return
      // Held first: the optional call evaluates no argument without an open session.
      held.ambientCubemap = cube ?? undefined
      runtime().explorer?.setAmbientCubemapCube(held.ambientCubemap)
      invalidate()
    },
  }
}

/** The switches the open session answers: the render scale, the frame cap and whether it draws. */
export function sessionAccessors(
  held: Held,
  runtime: () => SwitchedRuntime,
  invalidate: () => void,
) {
  return {
    /** The scale of the image the open session drew last, 1 before one opens. */
    get renderScale(): number {
      return runtime().explorer?.renderScale() ?? 1
    },
    set renderScale(scale: RenderScale) {
      writeRenderScale(held, runtime, invalidate, scale)
    },
    /** What the reference mode draws, null outside it (`WorldOptions.reference`). */
    get reference() {
      return runtime().explorer?.reference ?? null
    },
    /** The world's frame cap, frames a second (`WorldOptions.maxFrameRate`). */
    get maxFrameRate() {
      return held.maxFrameRate
    },
    set maxFrameRate(rate: number) {
      if (rate === held.maxFrameRate) return
      held.maxFrameRate = rate
      runtime().explorer?.setMaxFrameRate(rate)
    },
    /** Whether the world draws its frames (`world.drawing`), held as asked and written into the
     *  open session in place: its next frame is drawn, or lived without its image. */
    get drawing() {
      return held.drawing
    },
    set drawing(on: boolean) {
      if (on === held.drawing) return
      held.drawing = on
      runtime().explorer?.setDrawing(on)
    },
  }
}
