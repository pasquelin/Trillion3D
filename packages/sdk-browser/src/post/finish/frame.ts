import { viewVignette } from '../../frame/render/cameraPost.ts'
import {
  EXPOSURE_RULES,
  type ExposureValues,
} from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { FILM_RULES, type FilmValues } from '../../../../sdk-core/src/contracts/filmOptions.ts'
import {
  GAUSSIAN_BLUR_RULES,
  type GaussianBlurValues,
} from '../../../../sdk-core/src/contracts/gaussianBlurRules.ts'
import {
  resolveSettingsStamped,
  readingDiffers,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import { readTemporalSetting } from '../../../../sdk-core/src/contracts/temporalOptions.ts'
import { beautyImage, wantsContractLighting } from '../../frame/prepare/lit.ts'
import { wanted } from './wanted.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  EXPOSURE_AT,
  exposureMeasured,
  exposureSettings,
  localCurvesSet,
} from '../exposure/frame.ts'
import { createExposureMeter } from '../exposure/meter.ts'
import { preExposureOf } from '../exposure/pre.ts'
import { localExposureOn } from '../exposure/meterParams.ts'
import type { FusedBlend } from '../effects/webgpuKinds.ts'
import type { SceneChain } from '../filters/sceneChain.ts'
import { createFinish, GREY_BYTE, SCALES_BYTE, type Finish, type PostFrame } from './finish.ts'
import { commitOnSubmit, isSettledEncoder } from '../../gpu/core/frameRetire.ts'
import { grainOn } from './filmParams.ts'
import type { FinishInput } from './finishParams.ts'
import { askLocalPrograms, localProgramsReady } from './local.ts'
import { filmSettings } from './settings.ts'
import { askToneTable, toneMoving } from './toneFrame.ts'
import { track } from '../../lighting/deferred/compileLedger.ts'

/** What the finishing's uniform is written from, refilled at each image. */
const written: FinishInput = {
  settings: {} as ExposureValues,
  film: {} as FilmValues,
  vignette: 0,
  local: false,
  glow: false,
  size: [0, 0],
  grain: false,
  frame: 0,
}
/** What the frame's passes share, refilled at each image: an image allocates none. */
const shared = {} as PostFrame
/** The Gaussian blur settings of the view, read again by each call into one object. */
const resolvedBlur = {} as GaussianBlurValues

/** The Gaussian blur's settings, resolved from the view's context: the local exposure's blurred
 *  luminance is blurred by them as the bloom's levels are (the bloom reads them with its own). */
const blurSettings = (rt: WebgpuPagesRuntime) =>
  resolveSettingsStamped(GAUSSIAN_BLUR_RULES, rt.context, resolvedBlur)

/** Whether the composition that carries the finishing — the local exposure, the bloom's glow and
 *  the vignette — is compiled: the first call starts its compile, and its failure is told to the
 *  view's diagnostics. False where the view has no lighting yet. */
export function composesFinish(rt: WebgpuPagesRuntime) {
  return !!rt.gpu.deferred?.composesFinish(rt.diag.diagnosticFailure)
}

/** Asks the programs an image needs of `device` off the frame: the tone table's baking once a lit
 *  image reads it, the local exposure's once its settings ask for it, the frame held until they
 *  landed (`../../frame/loop/framePipelines.ts`); and the compositions that finish the lit image,
 *  once its program is composed: at prepare (`held`) the first image waits for them, drawn whole,
 *  never without its dither or vignette and then again; at a frame's entry — a lit program composed
 *  since — started, the image drawn without the finishing until they land (`finishedGroup`). */
export function askFinish(rt: WebgpuPagesRuntime, device: GPUDevice, held: boolean) {
  askToneTable(rt, device)
  if (!wanted(rt)) return
  askLocalExposure(rt, device)
  const finishing = rt.gpu.deferred?.finishCompile(rt.diag.diagnosticFailure)
  if (held) track(device, finishing, true, 'finishing compositions')
}

/** The local exposure's programs once its settings ask for it, on the beauty image, lit or not yet (`askGlobalPasses`). */
export function askLocalExposure(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (beautyImage(rt) && localExposureOn(exposureSettings(rt), localCurvesSet(rt)))
    askLocalPrograms(device)
}

/** Whether the finishing's film grain is drawn: its pattern follows the image's number, so a view
 *  that rests is drawn again at each image, as the reference draws every one
 *  (`../../frame/loop/hold.ts`). The dither's pattern follows it too, on every image that is
 *  drawn; a view that rests keeps the pattern of its last image. Its held image holds the 8-bit
 *  values that dither made, and a new noise added to them would average, over the images, to those
 *  values and not to the light (`film.test.ts` runs the two); a new pattern at rest needs the
 *  image composed again from its light, which is what a session opened with `drawConverged` does. */
export const finishAnimated = (rt: WebgpuPagesRuntime) => wanted(rt) && grainOn(filmSettings(rt))

/**
 * What a view's finishing showed: the settings its last image submitted was drawn with, which
 * `finishMoving` compares — the finishing's own (`Finish.used`, `usedFilm`, `usedBlur`) are the image
 * being encoded's, read by its passes, which a frame dropped never showed —, kept once that image is
 * submitted (`commitOnSubmit`; `open` its encoder till then). One a finishing, made at its first
 * image; a view's images are encoded and settled one at a time.
 */
type FinishShown = {
  used: ExposureValues
  film: FilmValues
  blur: GaussianBlurValues
  open: GPUCommandEncoder | undefined
  keep: () => void
}
const shownOf = new WeakMap<Finish, FinishShown>()

/** What `finish` showed (`FinishShown`). */
function shownBy(finish: Finish) {
  const held = shownOf.get(finish)
  if (held) return held
  const shown: FinishShown = {
    used: {} as ExposureValues,
    film: {} as FilmValues,
    blur: {} as GaussianBlurValues,
    open: undefined,
    keep() {
      Object.assign(shown.used, finish.used)
      Object.assign(shown.film, finish.usedFilm)
      Object.assign(shown.blur, finish.usedBlur)
      shown.open = undefined
    },
  }
  shownOf.set(finish, shown)
  return shown
}

/** The settings of the image encoded into `encoder` — `settings`, `film` and `blur` — are what its
 *  view shows once it is submitted, where they are not what it showed. Each reading is compared, so
 *  that every one that moved lets its agreement go before its record is written again
 *  (`readingDiffers`). */
function showsOnSubmit(
  finish: Finish,
  encoder: GPUCommandEncoder,
  settings: ExposureValues,
  film: FilmValues,
  blur: GaussianBlurValues,
) {
  const shown = shownBy(finish)
  const exposureMoved = readingDiffers(EXPOSURE_RULES, shown.used, settings),
    filmMoved = readingDiffers(FILM_RULES, shown.film, film),
    blurMoved = readingDiffers(GAUSSIAN_BLUR_RULES, shown.blur, blur)
  if (!exposureMoved && !filmMoved && !blurMoved) return
  shown.open = encoder
  commitOnSubmit(encoder, shown.keep)
}

/** Whether the finishing still has something to show: the tone table is not the one its settings
 *  ask for (`toneMoving`), the composition that carries the finishing is not compiled, or its
 *  settings are not the ones the last image submitted was drawn with (`FinishShown`) — the image
 *  being encoded's while its encoder is open —, so a view that rests is drawn again
 *  (`../../frame/loop/unsettled.ts`). */
export function finishMoving(rt: WebgpuPagesRuntime) {
  const { gpu } = rt
  if (toneMoving(rt)) return true
  if (!wanted(rt)) return false
  if (gpu.finishPending) return true
  const finish = gpu.finish
  if (!finish) return false
  const shown = shownBy(finish),
    open = !!shown.open && !isSettledEncoder(shown.open)
  return (
    readingDiffers(EXPOSURE_RULES, open ? finish.used : shown.used, exposureSettings(rt)) ||
    readingDiffers(FILM_RULES, open ? finish.usedFilm : shown.film, filmSettings(rt)) ||
    readingDiffers(GAUSSIAN_BLUR_RULES, open ? finish.usedBlur : shown.blur, blurSettings(rt))
  )
}

/**
 * Begins the scene's chain on the image `image` of `size` pixels, before the exposure is metered:
 * the chain is the finishing's, and the exposure meter reads its half-size image (the basic
 * method draws its grid from the same levels), once; `half`, the image's half-size image where the pass that made it wrote that beside it. None for an unlit view, a view shown in raw values (`raw`) or one with no lighting yet, and
 * for one that is neither finished (`wanted`) nor metered: nothing draws from it.
 * The finishing is made at the first image that asks.
 */
export function beginFinishScene(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  image: GPUTextureView,
  size: readonly number[],
  raw: boolean,
  half?: GPUTextureView,
): SceneChain | undefined {
  const { gpu } = rt
  if (raw || !wantsContractLighting(rt) || !gpu.deferred || size[0] < 1 || size[1] < 1)
    return undefined
  if (!exposureMeasured(rt) && !wanted(rt)) return undefined
  const finish = (gpu.finish ??= createFinish(device))
  const wide = readTemporalSetting(rt, 'temporalDownsampleQuality') === 'high'
  // The basic exposure method's setup goes into the chain as the reference's does, so that one chain serves every reader.
  const settings = exposureSettings(rt)
  const basic = exposureMeasured(rt) && settings.exposureMethod === 'basic'
  const meter = basic ? (gpu.exposure ??= createExposureMeter(device)) : undefined
  finish.scene.begin(encoder, image, size[0], size[1], half, wide, meter?.logLuma)
  // The local exposure's grid and blurred luminance are drawn here, before the exposure is metered: they read the chain, never the exposure.
  finish.localDrawn =
    wanted(rt) && localExposureOn(settings, localCurvesSet(rt)) && localProgramsReady(device)
  if (finish.localDrawn)
    finish.local.encode(
      encoder,
      finish.scene,
      settings.localExposureBlurSize,
      settings.localExposureBlurBlend > 0,
      blurSettings(rt),
    )
  return finish.scene
}

/**
 * The display finishing's passes on the chain `scene` (`beginFinishScene`), in the frame's encoder,
 * after the exposure it is shown at is known and before the effect chain: the exposure and the
 * middle grey of the local exposure, both from the exposure buffer, copied into the finishing's
 * uniform, and — where the settings ask for a local exposure and its programs are compiled — its
 * layers drawn. Returns what the passes after it share (`PostFrame`); nothing for a view the
 * finishing leaves as it is, or the metering found nothing to finish (`scene` none). `settings` are
 * the image's (`exposureSettings`), read once for the meter as well; the film's (`filmSettings`)
 * are read here, once, and kept in the finishing for the group (`finishedGroup`), and, once the
 * image is submitted, for the next image's comparison (`finishMoving`, `FinishShown`).
 */
export function encodeFinish(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  scene: SceneChain | undefined,
  settings: ExposureValues,
): PostFrame | undefined {
  const { gpu } = rt
  if (!scene || !wanted(rt) || !gpu.deferred || !gpu.finish) return undefined
  const finish = gpu.finish
  const film = filmSettings(rt),
    blur = blurSettings(rt)
  Object.assign(finish.used, settings)
  Object.assign(finish.usedFilm, film)
  Object.assign(finish.usedBlur, blur)
  showsOnSubmit(finish, encoder, settings, film, blur)
  written.settings = settings
  written.preExposure = preExposureOf(rt).now
  finish.copyExposure(encoder, gpu.deferred.uniform, EXPOSURE_AT)
  gpu.exposure?.copyGrey(encoder, finish.uniform, GREY_BYTE)
  gpu.exposure?.copyScales(encoder, finish.uniform, SCALES_BYTE)
  const local = finish.localDrawn
  finish.localDrawn = false
  shared.scene = scene
  shared.uniform = finish.uniform
  shared.bare = finish.bare
  shared.layers = finish.groupFor(local)
  shared.local = local
  return shared
}

/**
 * The group the composition reads to finish the image: the local exposure's layers, the bloom's
 * `blend` the effect chain left — its glow, the dirt mask over it, what it leaves of the image's
 * light —, the grain's texture where the grain is drawn, and the uniform
 * written from the settings of the image (`encodeFinish` read them once) and its number, which the
 * grain's pattern and the dither follow. The dither is always drawn, as the reference always
 * draws it: a lit image is never composed plain. None while the composition that carries the
 * finishing compiles (`finishPending`: the image is drawn without it, and drawn again once it has).
 */
export function finishedGroup(
  rt: WebgpuPagesRuntime,
  post: PostFrame | undefined,
  blend: FusedBlend | undefined,
) {
  const { gpu } = rt
  gpu.finishPending = false
  const { finish, deferred } = gpu
  if (!post || !finish || !deferred) return undefined
  const film = finish.usedFilm
  const vignette = viewVignette(rt)
  const grain = grainOn(film)
  if (!composesFinish(rt)) {
    gpu.finishPending = true
    return undefined
  }
  written.film = film
  written.vignette = vignette
  written.local = post.local
  written.glow = !!blend
  written.keep = blend?.keeps ? blend.keep : undefined
  written.dirt = blend?.mask ? blend.factor : undefined
  written.size = post.scene.imageSize
  written.grain = grain
  written.frame = noiseFrame(rt)
  finish.write(written)
  return finish.groupFor(post.local, blend?.glow, grain, blend?.mask)
}
