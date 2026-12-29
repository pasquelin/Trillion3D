import { readbacksLanded } from '../../gpu/core/readbackLandings.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { createLentJitter, type ViewOverrides } from '../backend/state/viewOverrides.ts'
import { scalesTargets, setMainRenderScale, taaDraws } from '../backend/state/renderScale.ts'
import { asksScaleOne } from '../scale/renderScaleOption.ts'
import { setWebgpuTemporalAntialiasing } from '../../post/taa/prepare.ts'
import { CAUSE, STANDING_ASKS } from '../../diagnostic/why/names.ts'
import { breakHeldFrame, viewGpu } from '../backend/state/view.ts'
import { createReferenceMean } from './referenceMean.ts'
import { planarMirrorInView } from '../../modules/planarReflections/engine.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { watchRingGrowth } from '../../gpu/core/readbackRing.ts'
import { mainWrites } from '../backend/state/mainWrites.ts'
import { restartImageSequences } from '../render/imageSequences.ts'
import { restartSurfaceAtlas } from '../../lighting/surfaceAtlas/frame.ts'

/** Where one sample of a pixel is taken, in pixels from its centre, x right and y up. */
export interface SampleOffset {
  x: number
  y: number
}

/**
 * The engine's side of a reference capture on the main view (`referenceCapture.ts`), from `standReference` to its
 * `release`. The world's clock stands meanwhile, as the capture takes no step of the world: the hold asks only the
 * every-image terms and the unsettled work not owed to a clock alone (`STANDING_ASKS`), since none of the others
 * changes the image.
 */
export interface ReferenceStand {
  /** Before a frame of the hold: the exposure jumps to its target at the image the frame draws, as at a view cut — the
   *  meter's own jump, which no world's seconds are needed for (`ExposureMeter.jumpNext`); its adaptation, which the
   *  standing clock never moves on, is asked of no image (`STANDING_ASKS`). The main view's draws are forced from the
   *  stand on (`WebgpuTimingState.forced`), so a frame the view would hold still draws its image all the same: the jump
   *  is metered whether the view already held or not, a meter caught mid-adaptation brought to its target. */
  settleExposure(): void
  /** After each frame the capture draws, and each settle: held once every readback the session had in flight has landed
   *  — the exposure meter's, the texture feedback's, the surface atlas's requests, the probes', the cut's and the
   *  distance field's chunks —, another world's on the device never, whatever the machine's load, so the next frame
   *  reads all their answers and the capture takes the same path each time it is drawn (`readbacksLanded`, #1573). */
  landed(stop: { readonly aborted: boolean }): Promise<void>
  /** After the hold: the exposure it settled and its pre-exposure are kept for every sample, each forced frame a new
   *  image of the still view, the noise's clock one image on, counted from here (`noiseFrame`'s anchor) — the samples
   *  meet the noise's indices 1 to N whatever the frames the view was held for before —, and the mean of their light
   *  lent to the main view (`ViewOverrides.mean`, `createReferenceMean`), which the display reads: the image the last
   *  sample shows is the reference image. Refused by name where the device cannot make the mean (`REFERENCE_TOO_LARGE`),
   *  while a planar mirror is in view (`REFERENCE_PLANAR_MIRROR`), where the view would draw its samples with the
   *  temporal antialiasing on or a render scale other than 1 (`REFERENCE_SETTINGS_CHANGED`), and where the hold ended on
   *  an image drawn below 1 though 1 is asked, its targets at 1 not granted yet (`REFERENCE_NOT_HELD`, `targetsAwaited`),
   *  before any mean is made. */
  beginSamples(): Promise<void>
  /** Before a sample's frame: the main view's image is drawn shifted by `offset` pixels, a jitter lent to its render
   *  matrices (`ViewOverrides.jitter`, `taaRenderMatrix`) as the temporal pass's own is; the engine camera, the view's
   *  fingerprint, the cut and the motion stay those of the still view. */
  sample(offset: SampleOffset): void
  /** After a sample's frame: refused by name where a planar mirror is in the image it drew (`REFERENCE_PLANAR_MIRROR`),
   *  where it was drawn with the temporal antialiasing on or a render scale other than 1 the page asked
   *  (`REFERENCE_SETTINGS_CHANGED`), and where it was drawn below 1 though 1 is asked, its targets at 1 not granted yet
   *  (`REFERENCE_NOT_HELD`, `targetsAwaited`). */
  sampleDrawn(): void
  /** The main view as it was: the render scale, the temporal antialiasing and the terms asked given back, no jitter nor
   *  mean lent — the mean's targets destroyed —, no draw forced, the readback rings back to what they held at the stand
   *  (`watchRingGrowth`), and drawn again: the image shown is the reference image. */
  release(): void
}

/** Refuses a reference while a planar mirror is in view (`planarMirrorInView`): its reflection is not drawn in the
 *  device proof's mirror world, and the capture's hold does not wait for the mirror's own (#1565). */
function refuseMirror(rt: WebgpuPagesRuntime, mirrorInView: typeof planarMirrorInView) {
  const mirror = mirrorInView(rt)
  if (mirror === undefined) return
  throw new EngineError(
    'REFERENCE_PLANAR_MIRROR',
    `The planar mirror ${mirror} is in view: a reference does not draw one yet (#1565), no reference is drawn`,
    { mirror },
  )
}

/** Whether render-scale bounds draw the view at 1, as the stand asks. */
const atScaleOne = ({ min, max }: { min: number; max: number }) => min === 1 && max === 1

/** Whether the main view's temporal pass draws its next image (`taaDraws`). */
const temporalDrawn = (rt: WebgpuPagesRuntime) => taaDraws(rt, viewGpu(rt, rt.views.main))

/** An image drawn below render scale 1 while the view asks 1 — the hold's last, or a sample —: its targets at 1 not
 *  granted yet (#1576), the view not held at the reference capture's scale. */
const drawnBelowOne = (drawn: number) =>
  new EngineError(
    'REFERENCE_NOT_HELD',
    `The view was drawn at render scale ${drawn}, its targets at scale 1 not granted yet: no reference is drawn`,
    { reason: 'targetsAwaited', drawn, verdict: null },
  )

/** The words of each setting `settingsChanged` names. */
const SETTING_WORDS = {
  temporalAntialiasing: 'temporal antialiasing',
  renderScale: 'render scale',
} as const

/** A sample the main view draws as the stand does not (`REFERENCE_SETTINGS_CHANGED`): the temporal antialiasing on — a
 *  level the page turned on again draws a sample through its history, the mean no longer the samples' alone — or a
 *  render scale other than 1. Read on the state, never on the page's writes: a write of the stand's own value draws the
 *  same image. */
const settingsChanged = (setting: keyof typeof SETTING_WORDS) =>
  new EngineError(
    'REFERENCE_SETTINGS_CHANGED',
    `The ${SETTING_WORDS[setting]} drawn is not the reference's: no reference is drawn`,
    { setting },
  )

/** Refuses the samples where the temporal antialiasing draws (`settingsChanged`). */
function refuseTemporal(rt: WebgpuPagesRuntime) {
  if (temporalDrawn(rt)) throw settingsChanged('temporalAntialiasing')
}

/** Refuses the samples' start where the main view would not draw them at render scale 1: bounds below 1 where they
 *  scale the targets (`scalesTargets`, `REFERENCE_SETTINGS_CHANGED`), or the hold ended on an image drawn below 1
 *  though 1 is asked (`drawnBelowOne`) — before any mean is made. */
function refuseStartScale(rt: WebgpuPagesRuntime) {
  const { drawn, bounds } = rt.views.main.scale
  if (!atScaleOne(bounds) && scalesTargets(rt)) throw settingsChanged('renderScale')
  if (drawn !== 1 && atScaleOne(bounds)) throw drawnBelowOne(drawn)
}

/** Stands the main view at render scale 1 — asked wherever the page has not asked 1 whatever the canvas, a number from
 *  1 up or `{ min, max }` both named from 1 up (`asksScaleOne`): bounds at 1 now may fall below it as the canvas
 *  grows — with no temporal antialiasing. Returns what gives each back where the page wrote nothing since
 *  (`mainWrites`): a scale or a level it wrote meanwhile stays, the very value the stand set included. */
function standSettings(rt: WebgpuPagesRuntime) {
  const { main } = rt.views
  const scale = main.scale.asked
  const scaled = !asksScaleOne(scale)
  if (scaled) setMainRenderScale(rt, 1)
  const level = viewGpu(rt, main).temporalLevel
  setWebgpuTemporalAntialiasing(rt, 'off')
  // The writes counted once the stand's own are: one past them is the page's, which the release keeps.
  const writes = mainWrites(rt),
    stood = { ...writes }
  return () => {
    if (scaled && writes.scale === stood.scale) setMainRenderScale(rt, scale)
    if (writes.temporal === stood.temporal) setWebgpuTemporalAntialiasing(rt, level)
  }
}

/** The main view's overrides `now` with only what the stand lent taken back, the jitter and the mean, the jitter `before`
 *  it given back: what else they came to hold meanwhile stays. */
function withoutLent(
  now: ViewOverrides,
  before: ViewOverrides,
  lent: Pick<ViewOverrides, 'jitter' | 'mean'>,
): ViewOverrides {
  const { jitter, mean, ...rest } = now
  const back = jitter === lent.jitter ? before.jitter : jitter
  return { ...rest, ...(back && { jitter: back }), ...(mean !== lent.mean && mean && { mean }) }
}

/** The light the images before the stand left begun again, as a session's first image finds it: the surface atlas and the probes' pool
 *  emptied, the meshes' fields and the world's begun anew. Which image a mesh's field, a page or a cut landed at gave their pages other places, and
 *  two drawings another rounding of each read (#1573). */
function restartLight(rt: WebgpuPagesRuntime) {
  rt.distanceFields?.scene.restart()
  restartSurfaceAtlas(rt)
  rt.bounce.anew = true
}

/** The noise of a reference's samples, counted on from their start (`begin`), told again before each image (`keep`): a term unsettled and
 *  settled again meanwhile, the probes' for one, would make one of them the view's final image, drawn on its first index again
 *  (`beginNoiseImage`): samples alike. Told no more once the stand is released (`end`): a wait refused lands after it, in a play. */
function samplesNoise({ run }: WebgpuPagesRuntime) {
  const { noise } = run.gate.hold
  let from: number | undefined
  const keep = () => {
    if (from !== undefined)
      Object.assign(noise, { anchor: from, final: true, calmAt: noise.changedAt })
  }
  return {
    keep,
    begin: () => ((from = run.viewImages), keep()),
    end: () => void (from = undefined),
  }
}

/**
 * Stands the main view for a reference capture: drawn at render scale 1 — set wherever the page
 * has not asked 1 itself (`asksScaleOne`), so a view the page asked at 1 keeps its hold — with no
 * temporal antialiasing, the hold asking its standing terms (`ReferenceStand`), its histories dropped, its noise's
 * clock new (`restartImageSequences`) and its light begun again (`restartLight`), whatever images it drew before (#1573). Refused by name,
 * before anything is stood, while a planar mirror is in view, and so are the samples where one
 * came into view during the hold or is in a sample's own image (`REFERENCE_PLANAR_MIRROR`), drawn
 * as the stand does not (`REFERENCE_SETTINGS_CHANGED`), or drawn below 1 though 1 is asked, its
 * targets at 1 not granted yet (`REFERENCE_NOT_HELD`, `targetsAwaited`). What it changed is given
 * back at its release, the render scale and the temporal antialiasing among it, each unless the
 * page wrote it since (`mainWrites`).
 */
export function standReference(
  rt: WebgpuPagesRuntime,
  meanOf: typeof createReferenceMean = createReferenceMean,
  mirrorInView: typeof planarMirrorInView = planarMirrorInView,
): ReferenceStand {
  refuseMirror(rt, mirrorInView)
  const { main } = rt.views,
    { hold } = rt.run.gate
  const releaseSettings = standSettings(rt)
  const { overrides } = main,
    jitter = createLentJitter()
  main.overrides = { ...overrides, jitter }
  const { asks } = hold
  hold.asks = STANDING_ASKS
  const releaseRings = watchRingGrowth(rt.gpu.device)
  const releaseForced = rt.timing.forced.ask(1)
  restartImageSequences(rt)
  restartLight(rt)
  let mean: Awaited<ReturnType<typeof meanOf>> | undefined
  const noise = samplesNoise(rt)
  return {
    settleExposure: () => rt.gpu.exposure?.jumpNext(true, undefined),
    landed: (stop) => readbacksLanded(rt.gpu.device, stop).then(noise.keep),
    async beginSamples() {
      refuseMirror(rt, mirrorInView)
      refuseTemporal(rt)
      refuseStartScale(rt)
      rt.gpu.exposure?.jumpNext(false, rt.run.gate.temporalRevision)
      mean = await meanOf(rt)
      main.overrides = { ...main.overrides, mean }
      noise.begin()
    },
    sample({ x, y }) {
      jitter.offset[0] = x
      jitter.offset[1] = y
      jitter.grid[0] = rt.gpu.targetSize[0]
      jitter.grid[1] = rt.gpu.targetSize[1]
    },
    sampleDrawn() {
      refuseMirror(rt, mirrorInView)
      refuseTemporal(rt)
      // Drawn below 1: the page's scale where it asked one, else targets at 1 not granted yet.
      const { drawn, bounds } = main.scale
      if (drawn !== 1)
        throw atScaleOne(bounds) ? drawnBelowOne(drawn) : settingsChanged('renderScale')
    },
    release() {
      noise.end()
      hold.asks = asks
      releaseSettings()
      main.overrides = withoutLent(main.overrides, overrides, { jitter, mean })
      mean?.destroy()
      releaseForced()
      releaseRings()
      // The image shown is the reference image: the view is drawn again as it is.
      breakHeldFrame(rt, main, CAUSE.referenceReleased)
    },
  }
}
