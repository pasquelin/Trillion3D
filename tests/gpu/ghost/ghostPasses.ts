// What a ghost proof holds a moved world to (#1598), read where the engine states it — never a number
// set for a chart: by the history a chart isolates (`Isolation.history`, `bench/kit/charts/`), the
// images it takes to forget a change, and the images it takes to follow a mover — what a pixel the
// mover left may still hold of it before: none, for every pass, until the engine states a count
// (the owner's order, zero ghosting: a lag is the trail) —, and whether its pass carries the mover
// past its boxes, which decides the law that reads the chart (`spreads`); for every chart, how far
// past its silhouette the image draws the mover this image (the temporal resolve's reach, or a
// render pixel the display upscales), how many images back the motion blur streaks it, and the store
// the image's history rounds each pixel into (`storeBits`).
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { History } from '../../../bench/kit/charts/chart.ts'
import type { MotionBlur } from '../../../packages/sdk-core/src/world/effect/motionBlur.ts'
import { taaForgettingImages } from '../../../packages/sdk-browser/src/post/taa/landing.ts'
import { taaReachPixels } from '../../../packages/sdk-browser/src/post/taa/resolveWgsl.ts'
import { readTemporalSetting } from '../../../packages/sdk-core/src/contracts/temporalOptions.ts'
import {
  effectiveAmount,
  effectiveTargetFps,
  motionBlurIdle,
} from '../../../packages/sdk-core/src/contracts/motionBlurOptions.ts'
import { imagesToForget } from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyReady.ts'
import { mantissaBitsOf } from '../../../packages/sdk-browser/src/post/taa/colorSpaceWgsl.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import {
  QUALITY_LEVELS,
  QUALITY_PRESETS,
  type QualityPreset,
} from '../../../packages/sdk-core/src/runtime/qualityLevels.ts'
import { VIEW_PROBE_PRESET_LEVELS } from '../../../packages/sdk-core/src/bounce/viewProbeLevels.ts'
import { REFLECTION_PRESET_LEVELS } from '../../../packages/sdk-core/src/contracts/reflectionLevels.ts'
import { SHADOW_PRESET_LEVELS } from '../../../packages/sdk-core/src/contracts/shadowOptions.ts'
import { screenReflectionTemporalRequired } from '../../../packages/sdk-browser/src/lighting/screenSpaceTracing/settings.ts'

export interface PassLaw {
  /** The images a history that followed a change takes to forget the view before it, under one
   *  display step, read of the world as it opened: 0 for a pass that keeps no history of the
   *  image. */
  forgets(rt: WebgpuPagesRuntime, world: World): number
  /** The images the pass takes to follow a mover: a pixel the mover left that many images before
   *  or fewer may still hold some of it, none after. 0 till the engine states its count. */
  follows(rt: WebgpuPagesRuntime, world: World): number
  /** Whether the pass carries the mover's mark past its boxes — into the room, as the light it
   *  bounces or the tail its filters spread a shadow by, or into what the pass reads beside the
   *  image, as the imprints the reflections' rays go on into —: then no twin holds the chart — its
   *  hidden mark carries nothing there, and shown at the stop it builds then what the moved world
   *  built in motion and restarts its noise clock, the two parting —, and the chart is read against
   *  worlds that always stood at its poses (`presencePlay.ts`), whatever its carrier; else beside
   *  its twin (`ghostPlay.ts`). */
  readonly spreads: boolean
  /** The quality presets the pass runs at by a path of its own, each once, which a proof plays
   *  (`presetsBy`); and those at which it runs by a path whose law the engine states none of, each
   *  with why — a proof owes them a law and plays none of them. */
  readonly presets: readonly QualityPreset[]
  readonly owed: Readonly<Partial<Record<QualityPreset, string>>>
}

/** What a quality preset writes of a pass's settings (a row of its table). */
type Row = Readonly<Record<string, unknown>>

/** The presets at which a pass whose rows by preset are `rows` runs by a path of its own, in the
 *  presets' order: none whose row turns it `off`; of the presets whose rows are alike, the finest —
 *  the owner's —, the pass the same at each. `max` writes nothing: its row is the defaults'
 *  (`runtime/qualityLevels.ts`). */
export function presetsBy(rows: Partial<Record<QualityPreset, Row>>, off: (row: Row) => boolean) {
  const finest = new Map<string, QualityPreset>()
  for (const preset of QUALITY_PRESETS) {
    const row = rows[preset] ?? {}
    if (!off(row)) finest.set(JSON.stringify(row), preset)
  }
  const kept = new Set(finest.values())
  return QUALITY_PRESETS.filter((preset) => kept.has(preset))
}

/** The temporal resolve's (`post/taa/`). At rest: `taaForgettingImages` (`landing.ts`), what the
 *  hold draws on for (`taaConverging`, `frame/loop/everyImage.ts`), read as it reads it. In motion:
 *  a pixel the mover left was hidden by it, and disoccluded, its history restarts that image
 *  (`restarts`, `resolveWgsl.ts`); where it was not hidden — a shadow the mover cast moved off it —
 *  the shading rejection drops what changed (`rejectionWgsl.ts`): it follows at once. It keeps the
 *  image's own pixels, the mover's within its boxes: it does not spread. */
const TEMPORAL: PassLaw = {
  forgets(rt) {
    const frame = rt.gpu.temporal?.frame
    if (!frame) return 0
    const most = readTemporalSetting(rt, 'temporalHistorySampleCount')
    return taaForgettingImages(frame, rt.gpu.targetSize[0], rt.gpu.displaySize[0], most)
  },
  follows: () => 0,
  spreads: false,
  // The edge smoothing's rows: its level at each preset, the cinematic one's history in half floats.
  presets: presetsBy(QUALITY_LEVELS.edgeSmoothing, (row) => row.antialiasing === 'off'),
  owed: {},
}

/** The presets the bounce runs at (`VIEW_PROBE_PRESET_LEVELS`, `max` the defaults'): none where
 *  its row turns the probes off (`smooth`: no bounce, so no proof); owed where the diffuse grid
 *  gathers the light (`finalGatherAlgorithm`, `balanced`): the field's probes are traced again on a
 *  budget of maps an image, the stalest first (`diffuseGridNumProbesToTraceBudget`,
 *  `lighting/bounce/pool/`), and the engine states no images within which a probe holds a change —
 *  the view probes' law (`imagesToForget` of their frames) is another pass's. */
function probesAndField() {
  const off = (row: Row) => row.viewProbes === 'off'
  const field = (row: Row) => row.finalGatherAlgorithm === 'diffuseGrid'
  const rows: Partial<Record<QualityPreset, Row>> = VIEW_PROBE_PRESET_LEVELS
  const owed = Object.fromEntries(
    presetsBy(rows, (row) => off(row) || !field(row)).map((preset) => [preset, FIELD_OWED]),
  )
  return { presets: presetsBy(rows, (row) => off(row) || field(row)), owed }
}
/** Why a proof owes the diffuse grid's gather a law (`probesAndField`). */
const FIELD_OWED =
  'the diffuse grid gathers the bounce, whose probes the engine states no images to forget a change in'

/** The view probes' (`lighting/bounce/viewProbes/`). At rest: `viewProbesSettling` (`frame.ts`),
 *  `imagesToForget` of the images a pixel's history holds at most, read as it reads them. In
 *  motion: the light's memory is each pixel's history (`temporalWgsl.ts`), the read of the four
 *  probes round it (`spPickProbes`, `integrateWgsl.ts`) blended with it: the share of that light
 *  whose probes' rays met what moves cuts the images it holds (`spFastAmount`); a pixel whose light
 *  the mover changed with no ray of its probes meeting the mover — what its shadow darkened —
 *  follows at the accumulation share of the images it holds, by no stated count: none is allowed
 *  till the engine states how many images a mover's light takes. Its light reaches the room past the mover's boxes — what the
 *  mover bounces —: it spreads. Read beside a twin, the indirect light's chart parted from it in
 *  every case (at d5feb997b7, 30 to 55 % of the pixels its box left differed from the grey twin's
 *  at every age, and the twin's mark shown at the stop restarted its noise clock). */
const BOUNCE: PassLaw = {
  forgets(rt) {
    const store = rt.bounce.screen
    return store ? imagesToForget(store.read(rt.context).maxFramesAccumulated) : 0
  },
  follows: () => 0,
  spreads: true,
  ...probesAndField(),
}

/** The reflections', a mirror's and a rough lobe's (`lighting/reflections/temporalWgsl.ts`). At
 *  rest: any clamp, any motion cuts a history's count back to the setting's
 *  (`reflectionMaxFramesAccumulated`), which forgets a change within `imagesToForget` of it. In
 *  motion: where the mover's reflection left the pixel neither history is kept (`historyMover`,
 *  "no trail of it"): none of the mover. Its rays that leave the screen go on into the scene's
 *  imprints and fields (`lighting/reflections/field.ts`), where the mover's light lies, its mark
 *  (`bench/kit/charts/reflection.ts`: the block gives the surface atlas its imprints): it spreads.
 *  Read beside a twin, the reflections' charts parted from it after the stop in most cases (at
 *  8726869d83, plain regime: 70 to 140 images after it, "noise 1 against 100") — the twin's mark,
 *  shown at the stop, changed its view then, from which its noise clock counts (`noiseFrame`). The
 *  mover reflected is the mover drawn past its own box, on the floor, which a chart boxes beside it
 *  (`mirrored`, a rough lobe's grown by its blur): the pixels its reflection left are pixels the
 *  mover left, read by age. */
const REFLECTIONS: PassLaw = {
  forgets: (_rt, world) => imagesToForget(world.reflections.reflectionMaxFramesAccumulated),
  follows: () => 0,
  spreads: true,
  presets: presetsBy(REFLECTION_PRESET_LEVELS, (row) => row.reflectionQuality === 'off'),
  owed: {},
}

/** The shadow maps' cache (`lighting/shadows/`) holds pages, no image: a placement that moved has the
 *  pages of its old box and of its new one staled the image it moves, and drawn again in that image
 *  (`casters/castDiffWgsl.ts`, `docs/shadows/one-frame.md`). Nothing to forget: it follows at
 *  once. Its filters carry a shadow past its edge, beyond any footprint a chart boxes: the mask's
 *  denoise, whose passes reach 2 + 4 + .. + 2ⁿ pixels (`denoiseTileReach`,
 *  `shadowDenoiseIterations`), the suns' penumbra a tile (`PN_REACH`), a traced penumbra widening
 *  with its occluder's distance (`pagedShadow/trace/traceWgsl.ts`) — a tail under a level the display's
 *  dither shows as single levels here and there, which a twin whose mark casts no shadow has none
 *  of: it spreads. Read beside a twin, the shadow cache's chart stood one level apart from it on
 *  some 3800 pixels of the floor all round the present shadow, thinning with the distance to it,
 *  on pixels the mark never covered as on those it left, at every age (at 8726869d83, plain
 *  regime). */
const SHADOW_MAPS: PassLaw = {
  forgets: () => 0,
  follows: () => 0,
  spreads: true,
  presets: presetsBy(SHADOW_PRESET_LEVELS, () => false),
  owed: {},
}

/** The images the screen reflections' filter averages: it blends each new image in by one eighth
 *  (`HISTORY_BLEND`, `lighting/screenSpaceTracing/temporalWgsl.ts`), keeping seven eighths of its
 *  history — an average of `most + 1` (`imagesToForget`). */
const SCREEN_REFLECTION_MOST = 7
/** The images the screen indirect light's accumulation averages at most: its history is capped at
 *  128 samples less the new image's one at least (`INDIRECT_TARGET_SAMPLES`,
 *  `lighting/screenSpaceTracing/denoise/accumulationWgsl.ts`). */
const SCREEN_INDIRECT_MOST = 127

/** The screen-space traces' (`lighting/screenSpaceTracing/`), where the view's settings name the
 *  screen's method (`ScreenSpaceTracingOptions`): none else. At rest: the reflections' filter, where
 *  it runs (`screenReflectionTemporalRequired`), forgets a change within `imagesToForget` of its
 *  images, the indirect light's accumulation, where its denoiser accumulates, within those of its
 *  own; the longer. In motion: a pixel that stood nowhere in the last image — off its screen, or
 *  behind its eye (`surfaceStood`, `lighting/bounce/screen/vectorsWgsl.ts`) — takes the new image
 *  alone, one the block's vector carries is read where it stood: none of the mover. Their rays read
 *  the last lit image wherever the mover stands on it, the light it bounces past its boxes onto the
 *  floor and the wall: it spreads. A quality preset writes none of their settings
 *  (`screenSpaceTracingOptions.ts`): the pass is the same at each, the finest its preset. */
const SCREEN_TRACES: PassLaw = {
  forgets(rt, world) {
    const values = world.screenSpaceTracing
    const temporal = !!rt.gpu.temporal?.frame?.active
    const filters =
      values.reflectionTraceKind === 'screen' && screenReflectionTemporalRequired(values, temporal)
    const accumulates =
      values.globalIlluminationMethod === 'screen' &&
      values.screenGiDenoiser &&
      values.screenGiDenoiserTemporal
    return Math.max(
      filters ? imagesToForget(SCREEN_REFLECTION_MOST) : 0,
      accumulates ? imagesToForget(SCREEN_INDIRECT_MOST) : 0,
    )
  },
  follows: () => 0,
  spreads: true,
  presets: presetsBy({}, () => false),
  owed: {},
}

/** Each history's law, by the name a chart isolates it by. */
const LAWS: Readonly<Record<History, PassLaw>> = {
  temporal: TEMPORAL,
  bounce: BOUNCE,
  reflections: REFLECTIONS,
  shadowMaps: SHADOW_MAPS,
  screenTraces: SCREEN_TRACES,
}

/** The presets every pass of `laws` runs at by a path of its own, owed none — each once, in the
 *  presets' order —, and those any owes. */
function meetingOf(laws: readonly PassLaw[]) {
  const owed = Object.assign({}, ...laws.map((law) => law.owed)) as PassLaw['owed']
  const played = new Set(laws.flatMap((law) => law.presets))
  return { presets: QUALITY_PRESETS.filter((p) => played.has(p) && !(p in owed)), owed }
}

/** The law a chart is held to: its history's; for a chart of every pass at once (`'every'`), their
 *  meeting — the most images any takes to forget, and to follow a mover, and spread where any
 *  spreads. */
export function lawOf(history: History | 'every'): PassLaw {
  if (history !== 'every') return LAWS[history]
  const all = Object.values(LAWS)
  return {
    forgets: (rt, world) => maxOf(all.map((law) => law.forgets(rt, world))),
    follows: (rt, world) => maxOf(all.map((law) => law.follows(rt, world))),
    spreads: all.some((law) => law.spreads),
    ...meetingOf(all),
  }
}

/** How far past the mover's silhouette, in display pixels, `world` draws it this image: the temporal
 *  resolve's reach where it runs (`taaReachPixels`); else, drawn at a lower scale, a render pixel the
 *  display upscales; else none. */
export function edgeReach(rt: WebgpuPagesRuntime, world: World) {
  const [render] = rt.gpu.targetSize,
    [display] = rt.gpu.displaySize
  if (world.temporalAntialiasing !== 'off') return taaReachPixels(render, display)
  return render < display ? ceilDiv(display, render) : 0
}

/** The images back the motion blur streaks the image at `cadence` images a second: the streak is
 *  the blur's amount of the motion of one frame at its target rate (`motionBlurOptions.ts`), so
 *  that share of the images between at this cadence, a whole image at least where it streaks at
 *  all; none with no blur, or an idle one. */
export function streakImages(world: World, cadence: number) {
  const blur = world.effects.passes.find((pass): pass is MotionBlur => pass.kind === 'motionBlur')
  const values = world.motionBlur
  if (!blur || motionBlurIdle(blur, values)) return 0
  const fps = effectiveTargetFps(blur, values)
  return Math.ceil(effectiveAmount(blur, values) * (fps > 0 ? cadence / fps : 1))
}

/** What `storeBits` reads of a runtime: the temporal resolve's history as it was made, where it was. */
type StoreRead = {
  readonly gpu: {
    readonly temporal:
      | { readonly shape: { readonly formats: { readonly color: GPUTextureFormat } } | undefined }
      | undefined
  }
}

/** The mantissa bits of each channel of the store the image's history keeps its colour in
 *  (`HistoryShape.formats.color`, `mantissaBitsOf`): each image's colour is rounded into it by a
 *  draw of its own a pixel (`historyColorText`, `resolveWgsl.ts`), so two histories that once
 *  differed may sit a step of it apart on a pixel. Read of the world as it opened: where its
 *  smoothing runs and made its history, and the pass under test keeps a history (`forget`, its
 *  forgetting images, above 0); none where the smoothing is off or the pass keeps none — no store
 *  rounds the image the reading holds to the bit. */
export function storeBits(
  forget: number,
  rt: StoreRead,
  world: Pick<World, 'temporalAntialiasing'>,
) {
  const shape = rt.gpu.temporal?.shape
  if (forget === 0 || world.temporalAntialiasing === 'off' || !shape) return null
  return mantissaBitsOf(shape.formats.color)
}
