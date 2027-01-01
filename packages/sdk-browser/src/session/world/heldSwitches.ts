/**
 * WHAT A WORLD HOLDS FOR THE SESSIONS IT OPENS, and the accessors over it (`switches.ts`,
 * `worldSwitches`): the registry's resolved values, the render scale, the frame cap and whether it
 * draws as asked, the effect chain, each module's word on the world's sessions (`slotGates`,
 * `WorldModuleGates`), the guides, the ambient cubemap's cube and the particle pools;
 * the switches with a setting of the registry of their own, the render scale the world's quality
 * writes, the ambient cubemap, and the switches the open session answers.
 */
import type { MeasuredWorld } from '../explorer.ts'
import type { WorldOptions } from './options.ts'
import { slotGates } from './slotModules.ts'
import { createWorldEffects } from '../../../../sdk-core/src/world/effect/defaultChain.ts'
import { createEffectsGate } from '../../modules/effects/world/engine.ts'
import { createGuideSet } from '../../modules/guides/engine.ts'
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
import {
  takeSimpleLights,
  type BasicLightEntry,
} from '../../../../sdk-core/src/scene/light/simpleLights.ts'
import { renewSkyLightCubemap } from '../../../../sdk-core/src/modules/sky/engine.ts'

/** What of the world's runtime the switches reach: its open session, whether a session read the
 *  settings (a setting decided when the world opens is then refused, `ruledSwitches`; never while
 *  an opening still waits before its read), and a frame. */
export interface SwitchedRuntime {
  readonly explorer: MeasuredWorld | null
  readonly settingsRead?: boolean
  invalidate(): void
}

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
    guides: createGuideSet(invalidate),
    // The ambient cubemap's cube as the page last gave it, at creation or since
    // (`ambientCubemapAccessors`): what every session opens with.
    ambientCubemap: options.ambientCubemap ?? undefined,
    // The particle pools the world's emitters attach (`world.particles`); none by default.
    particles: [] as ParticlePool[],
    // The simple lights the page last handed (`simpleLightsWriter`); none by default.
    simpleLights: [] as readonly BasicLightEntry[],
  }
}

/** The held switches (`heldSwitches`). */
export type Held = ReturnType<typeof heldSwitches>

/** The switches with a setting of the registry of their own: bounced light, temporal antialiasing
 *  (and the scene's level) and the cut's screen error, written at the page's priority. */
export function pageAccessors(held: Held, settings: WorldSettings) {
  return {
    get bounce(): boolean {
      return held.bounce
    },
    /** The page's switch; `null` gives the setting back to the preset. */
    set bounce(on: boolean | null) {
      if (on === null) settings.clear('bounce', 'page')
      else settings.set('bounce', on, 'page')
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
 * (`setAmbientCubemapCube`), a light a studio view swaps while the world runs; the cube held given again, its texels written in place, is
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
      // and made again (`renewSkyLightCubemap`).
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

/** The switches the open session answers: the render scale, the frame cap and whether it draws,
 *  `drawn` told each time that changes. */
export function sessionAccessors(
  held: Held,
  runtime: () => SwitchedRuntime,
  invalidate: () => void,
  drawn: () => void,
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
     *  open session in place: its next frame is drawn, or lived without its image; `drawn` told. */
    get drawing() {
      return held.drawing
    },
    set drawing(on: boolean) {
      if (on === held.drawing) return
      held.drawing = on
      runtime().explorer?.setDrawing(on)
      drawn()
    },
  }
}

/** The simple lights of the world (`world.setSimpleLights`), held for every session it opens and
 *  written into the open one in place. */
export const simpleLightsWriter = (
  held: Held,
  runtime: () => SwitchedRuntime,
  invalidate: () => void,
) => ({
  /** Lights the next images with `entries` (`BasicLightEntry`), lights no object of the scene holds
   *  — sparks, effects —, in place of the list before. The list lasts until another is handed; an
   *  empty one takes the lights away, their room kept for the next list while the session is open. The same list again changes nothing.
   *  @throws EngineError `INVALID_SCENE_LIGHT` naming what an entry gives out of its range.
   *  @example world.setSimpleLights([{ position: [0, 1, 0], radius: 4, color: [4e4, 2e4, 5e3] }]) */
  setSimpleLights(entries: readonly BasicLightEntry[]) {
    const next = takeSimpleLights(held.simpleLights, entries)
    if (next === held.simpleLights) return
    held.simpleLights = next
    runtime().explorer?.setSimpleLights(next)
    invalidate()
  },
})
