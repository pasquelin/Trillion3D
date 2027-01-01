import type { MeasuredWorld } from '../explorer.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import type { WorldOptions } from './options.ts'
import { shadowsRun } from '../../modules/shadows/world/engine.ts'
import type { Guides } from '../../modules/guides/engine.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { joined, type UnionToIntersection } from '../../../../sdk-core/src/runtime/joined.ts'
import { createWorldSettings, type WorldSettings } from './settings.ts'
import { createWorldQuality } from './quality.ts'
import { QUALITY_LEVELS } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import type { QualityBenchmark } from '../../modules/benchmark/engine.ts'
import { temporalAntialiasingLevel } from '../../../../sdk-core/src/contracts/materialOptions.ts'
import { worldFamilies, type WorldFamilies } from './ruledSwitches.ts'
import { rasterAccessors, ruledAccessors } from './ruledAccessors.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { nothing } from '../../../../sdk-core/src/runtime/nothing.ts'
import {
  ambientCubemapAccessors,
  heldSwitches,
  pageAccessors,
  qualityScale,
  sessionAccessors,
  simpleLightsWriter,
  type Held,
  type SwitchedRuntime,
} from './heldSwitches.ts'

/** The members of the world's switches that are no accessors: the held values and settings, the
 *  quality, `apply` — which writes into the session just opened each switch the page changed since
 *  it was `given` its options —, the page's guides (one set for the world's life, drawn by every
 *  session it opens) and `dispose`, which stops a benchmark run the world's quality asked. */
type WorldBase = {
  held: Held
  settings: WorldSettings
  /** The families by rule (`worldFamilies`): what every accessor of a family reads and writes, and
   *  what `Fields.settings` names one of by its name. */
  families: WorldFamilies
  quality: ReturnType<typeof createWorldQuality>['quality']
  /** Settled once the levels of the first image are written (`createWorldQuality`) — never after
   *  a benchmark run: the world's first session opens after it. */
  decided(): Promise<void>
  /** Told each turn of the shadows module: started under levels without shadows, it is said. */
  shadowsTurned(): void
  apply(opened: MeasuredWorld, given: MeasuredWorldOptions): void
  /** Every family by rule resolved over the page and the preset, by field: what a session is
   *  opened with, so a switch it reads once at its opening (`reflectionStatistics`) is the page's. */
  ruled(): Partial<MeasuredWorldOptions>
  guides: Guides
  dispose(): void
}

/** The three settings of the registry with a switch of their own, written into the open session
 *  in place when their resolved value changes. */
function watchSettings(
  settings: WorldSettings,
  runtime: () => SwitchedRuntime,
  invalidate: () => void,
) {
  settings.watch('bounce', (on) => {
    runtime().explorer?.setBounce(on)
    invalidate()
  })
  settings.watch('antialiasing', (level) => {
    runtime().explorer?.setTemporalAntialiasing(level)
    invalidate()
  })
  settings.watch('pixelError', (value) => {
    runtime().explorer?.setPixelError(value)
    invalidate()
  })
}

/** Writes into the session just `opened` each switch the page changed since it was `given` its
 *  options. */
function applyHeld(
  held: Held,
  families: ReturnType<typeof worldFamilies>,
  opened: MeasuredWorld,
  given: MeasuredWorldOptions,
) {
  if (held.bounce !== given.bounce) opened.setBounce(held.bounce)
  if (held.temporalAntialiasing !== given.temporalAntialiasing)
    opened.setTemporalAntialiasing(held.temporalAntialiasing)
  if (held.pixelError !== given.pixelError) opened.setPixelError(held.pixelError)
  for (const family of Object.values(families)) family.apply(opened, given)
  if (held.ambientCubemap !== given.ambientCubemap)
    opened.setAmbientCubemapCube(held.ambientCubemap)
  if (held.renderScale !== given.renderScale) opened.setRenderScale(held.renderScale)
  if (held.maxFrameRate !== given.maxFrameRate) opened.setMaxFrameRate(held.maxFrameRate)
  if (held.drawing !== given.drawing) opened.setDrawing(held.drawing)
  // An empty list too: the session's store took the one held as it opened (`declareLights`).
  opened.setSimpleLights(held.simpleLights)
}

/** `base` with the accessors of `parts`, as written (`joined`): a getter stays a getter, so the
 *  object reads and writes its sources at every call, never a copy. */
const composed = <T extends object, P extends object[]>(base: T, ...parts: P) =>
  joined(base, ...parts) as T & UnionToIntersection<P[number]>

/** The world's quality (`createWorldQuality`) as `options` ask it, over the `held` switches: its
 *  shadows module read off its gate. */
const qualityOf = (
  options: WorldOptions,
  held: Held,
  settings: WorldSettings,
  scale: ReturnType<typeof qualityScale>,
  benchmark: QualityBenchmark | undefined,
) =>
  createWorldQuality(settings, scale, options.quality, QUALITY_LEVELS, benchmark, () =>
    shadowsRun(held),
  )

/**
 * The world's render switches — bounced light, temporal antialiasing, the cut's screen error, the
 * software raster and its hardware edge (`rasterOptions.ts`), the geometry streaming's eight
 * settings (`streamingOptions.ts`), the partition's streaming and the HLOD warm-up
 * (`worldStreamingOptions.ts`), the cut's occlusion, culls and level-of-detail bias
 * (`cutOptions.ts`), the animation's rest-pose screen size and how its banks play their tracks
 * (`animationOptions.ts`), the shading bins' mode (`shadingOptions.ts`), the exposure's twelve
 * automatic and ten local settings (`exposureOptions.ts`), the temporal pass's thin geometry
 * detection (`temporalOptions.ts`), the sun's shadow distance scale and far-shadow culling
 * (`shadowOptions.ts`), how the motion blur is drawn (`motionBlurOptions.ts`), how the bloom is drawn
 * (`bloomRules.ts`), the film effects
 * (`filmOptions.ts`) — each of those families by rule (`ruledSwitches`) —, the render scale, the
 * effect chain — and its guides: held
 * by the world, given to every session it opens (`held` and the families), the switches written
 * into the open one in place, the streaming's read at its next update. All but the last two are
 * settings of the world's registry (`settings`): the page writes them at its priority, a quality
 * preset (`quality`) below it, the first loaded scene whose manifest names a temporal
 * anti-aliasing level below that (`scene`), and each is applied once its resolved value changes.
 * The frame cap and whether the world draws are held as asked and written into the open session.
 * Temporal antialiasing reads the level resolved, as a view's does; the render scale reads back
 * what the open session draws, 1 before one opens. The chain is shared by
 * reference: a session reads it at every frame.
 * A session is given the switches when it starts opening and draws frames before it is open,
 * which no setter reaches: what the page changed meanwhile is written into it once open (`apply`).
 * `benchmark` makes the quality's hardware benchmark (`benchmarkSource.ts`), stopped by `dispose`;
 * without it, the world has none. `drawn` is told each time whether the world draws changes (the
 * world's loading, `drawingChanged`).
 */
export function worldSwitches(
  options: WorldOptions,
  runtime: () => SwitchedRuntime,
  frames: { readonly last: FrameMetrics | null },
  benchmark?: (signal: AbortSignal) => QualityBenchmark,
  drawn: () => void = nothing,
): WorldSwitches {
  const invalidate = () => runtime().invalidate()
  const settings: WorldSettings = createWorldSettings()
  // The page's own level, `true` included: it holds over a scene's and a preset's.
  if (options.temporalAntialiasing != null)
    settings.set('antialiasing', temporalAntialiasingLevel(options.temporalAntialiasing), 'page')
  // The families by rule (`worldFamilies`): the page's settings of each, read by its one
  // resolver; they hold over a preset's.
  const families = worldFamilies(settings)
  for (const family of Object.values(families)) family.page(options)
  const held = heldSwitches(options, settings, invalidate)
  const scale = qualityScale(held, runtime, invalidate, frames)
  const stop = new AbortController()
  const leveled = qualityOf(options, held, settings, scale, benchmark?.(stop.signal))
  watchSettings(settings, runtime, invalidate)
  for (const family of Object.values(families))
    family.watch(
      () => runtime().explorer,
      invalidate,
      () => !!runtime().settingsRead,
    )
  const base: WorldBase = {
    held,
    settings,
    families,
    ...leveled,
    apply(opened, given) {
      applyHeld(held, families, opened, given)
    },
    ruled: () =>
      Object.assign(
        {},
        ...Object.values(families).map((family) => family.values()),
      ) as Partial<MeasuredWorldOptions>,
    guides: held.guides,
    dispose: () => stop.abort(ABANDONED),
  }
  return composed(
    base,
    pageAccessors(held, settings),
    rasterAccessors(families),
    ruledAccessors(families),
    ambientCubemapAccessors(held, families, runtime, invalidate),
    sessionAccessors(held, runtime, invalidate, drawn),
    simpleLightsWriter(held, runtime, invalidate),
  )
}
/** What `worldSwitches` builds, named part by part, so the types that hold it refer to its parts
 *  rather than spell them out. */
export type WorldSwitches = WorldBase &
  ReturnType<typeof pageAccessors> &
  ReturnType<typeof rasterAccessors> &
  ReturnType<typeof ruledAccessors> &
  ReturnType<typeof ambientCubemapAccessors> &
  ReturnType<typeof sessionAccessors> &
  ReturnType<typeof simpleLightsWriter>
