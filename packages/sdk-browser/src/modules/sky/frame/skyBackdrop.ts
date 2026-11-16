import {
  backdropRotation,
  backdropShown,
  type BackdropPart,
} from '../../../../../sdk-core/src/modules/sky/backdrop.ts'
import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import { textureDisposals } from '../../../../../sdk-core/src/texture/writes.ts'
import {
  backdropHolds,
  backdropPass,
  drawBackdrop,
  encodeBackdropPass,
  releaseBackdropPass,
  type BackdropDraw,
  type BackdropHolds,
} from '../backdrop/pass.ts'
import {
  buildBackdropPicture,
  makeBackdropPicture,
  picturesFit,
  releaseBackdropPicture,
  type BackdropPicture,
} from '../backdrop/picture.ts'
import type { SkyLightBackdrop } from '../skyLight/captureInputs.ts'
import { preExposureOf } from '../../../post/exposure/pre.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { litImageShown } from '../../../frame/prepare/contractLight.ts'
import { hearPictureLoad, pictureState } from '../../../materials/texture/imageExtent.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { skyShown } from '../shown.ts'

/**
 * THE BACKDROP IN THE FRAME (`../../../../sdk-core/src/modules/sky/backdrop.ts`): the part followed
 * at the start of an image (`followSkyBackdrop`) — its picture held on the device and filled again
 * as it is written, what the image shows of it and the sky light reads —, and the image behind the
 * surfaces drawn in each lit view (`backdropDrawOf`), first of the sky pass: the sky surfaces lie
 * over it. A picture of another texture, size or storage is built beside the one shown, which is
 * shown and lights the scene until the new one is built, then let go (a swap: the web never freezes
 * on a picture not ready, nor goes dark). The image and the sky light read the same: the light's
 * capture takes what moved at its own pace (its faces, `../../modules/sky/skyLight/captureFaces.ts`,
 * or a specified cubemap's copy, `captureCubemap.ts`). A picture that loads asks no image drawn: the
 * texture's write as it lands wakes the view (a video's first frame, a picture element's `load`,
 * `../../materials/live/`). A hidden backdrop (`visible` off) keeps its picture and does nothing
 * else; a texture disposed (`texture.dispose`) is let go until it is written again. Nothing is held,
 * nothing drawn, without a backdrop with a picture. Its pass's program holds the frames only before
 * the session's first image (`backdropPass`): one that appears after it shows and lights from the
 * frame its program lands, the old background kept, the view drawn on (`skyBackdropPending`).
 */
interface BackdropState {
  part?: BackdropPart
  /** The picture shown and lit, built. */
  held?: BackdropPicture
  /** The picture of another texture, size or storage, shown in the place of `held` once built. */
  next?: BackdropPicture
  /** The texture and version let go — refused, said once, or disposed —: none is made of it, nor
   *  any other picture held, until it is written again. */
  barred?: { readonly map: Texture; readonly version: number }
  /** The texture whose picture loads: its write as it lands wakes the view, no image is owed. */
  loading?: Texture
  readonly pass: BackdropHolds
  /** What a draw of the backdrop is written from, filled again for each view. */
  readonly draw: BackdropDraw
  /** The textures disposed since the last image (`textureDisposals`). */
  readonly disposals: Set<Texture>
  /** The picture's turn: its `rotation` setting, and the sine and the cosine of its angle, made
   *  again when the setting moves. */
  turn?: { readonly rotation: number; readonly sinCos: readonly [number, number] }
  /** What the image shows and the light reads: the same object while it shows the same. */
  shown?: SkyLightBackdrop
  readonly device: GPUDevice
}

const states = new WeakMap<WebgpuPagesRuntime, BackdropState>()

/** `map` and its version are those `mark` names. */
const marks = (mark: BackdropState['barred'], map: Texture) =>
  mark?.map === map && mark.version === map.version

/** A backdrop's state on `device`: its program made at once (`backdropPass`), disposals heard. */
function newState(device: GPUDevice): BackdropState {
  backdropPass(device)
  return {
    device,
    pass: backdropHolds(),
    draw: {} as BackdropDraw,
    disposals: textureDisposals.open(),
  }
}

/** Lets go of the pictures held, `next` first: after the frames that read them. */
function dropPictures(device: GPUDevice, state: BackdropState) {
  if (state.next) releaseBackdropPicture(device, state.next)
  if (state.held) releaseBackdropPicture(device, state.held)
  state.next = state.held = undefined
}

/** Gives back what the backdrop holds: on `device`, where it still has one. */
function dropBackdrop(rt: WebgpuPagesRuntime, device: GPUDevice | undefined, state: BackdropState) {
  if (device) {
    dropPictures(device, state)
    releaseBackdropPass(device, state.pass)
  }
  textureDisposals.close(state.disposals)
  states.delete(rt)
}

/** A picture whose texture was disposed is let go, its texture and version marked: none is made of
 *  it again until it is written. */
function hearDisposals(device: GPUDevice, state: BackdropState) {
  const { disposals } = state
  if (!disposals.size) return
  for (const picture of [state.held, state.next])
    if (picture && disposals.has(picture.map)) {
      state.barred = { map: picture.map, version: picture.map.version }
      if (picture === state.next) state.next = undefined
      else state.held = undefined
      releaseBackdropPicture(device, picture)
    }
  disposals.clear()
}

/** Whether `held` shows `map` as it stands, built of its version, nothing built beside it: a quiet
 *  image looks no further, and reads no size. */
const quiet = (state: BackdropState, held: BackdropPicture, map: Texture) =>
  !state.next && held.map === map && held.built && held.sent === map.version

/** The picture of `map` built beside the one held, or the one held followed where it holds `map`;
 *  the new one held once built, the old let go. Throws what refuses it. */
function swapTo(device: GPUDevice, state: BackdropState, map: Texture) {
  const { held } = state
  if (held && picturesFit(held, map)) {
    if (state.next) releaseBackdropPicture(device, state.next)
    state.next = undefined
    return buildBackdropPicture(held)
  }
  if (state.next && !picturesFit(state.next, map)) {
    releaseBackdropPicture(device, state.next)
    state.next = undefined
  }
  const next = (state.next ??= makeBackdropPicture(device, map))
  buildBackdropPicture(next)
  if (!next.built) return
  if (held) releaseBackdropPicture(device, held)
  state.held = next
  state.next = undefined
}

/** The picture shown of `map`, or none: the one held while the next loads or builds, a quiet one
 *  looked no further at; none where `map` is barred — refused (said once, by name: a picture
 *  absent or failed for good, texels of another storage, a side past the device's) or disposed —,
 *  any picture held let go. A picture that loads is heard (`hearPictureLoad`) and marked
 *  (`loading`): looked at again at the image its landing asks, however the texture came by it. */
function pictureOf(rt: WebgpuPagesRuntime, device: GPUDevice, state: BackdropState, map: Texture) {
  state.loading = undefined
  if (marks(state.barred, map)) return void dropPictures(device, state)
  const { held } = state
  if (held && quiet(state, held, map)) return held
  // Raw texels are read by their own gate where they go up; a picture, by where it stands.
  const stands = map.layout === 'data' ? 'decoded' : pictureState(map.image)
  if (stands === 'loading') {
    // Its landing — loaded or failed — writes it, and asks the image that shows it or says it.
    hearPictureLoad(map)
    state.loading = map
    return held
  }
  try {
    if (stands !== 'decoded') throw new Error(`SKY_BACKDROP_PICTURE_${stands.toUpperCase()}`)
    swapTo(device, state, map)
    return state.held
  } catch (error) {
    dropPictures(device, state)
    state.barred = { map, version: map.version }
    rt.diag.diagnosticFailure('sky-backdrop-picture-refused', error)
    return undefined
  }
}

/** The sine and the cosine of the turn of `part`, worked out again only when its rotation moved. */
function turnOf(state: BackdropState, part: BackdropPart) {
  const { rotation } = part.settings
  if (state.turn?.rotation !== rotation) {
    const angle = backdropRotation(part)
    state.turn = { rotation, sinCos: [Math.sin(angle), Math.cos(angle)] }
  }
  return state.turn.sinCos
}

/**
 * Follows the backdrop part at the start of an image: its pictures held and built as its texture
 * moves, and what the image shows of the one held, which the sky light reads too — the same object
 * while it reads the same —, which it returns. None while no picture is built or its pass's program
 * has not landed (`backdropPass`), where it is refused or disposed, and while the backdrop is hidden; none
 * without a picture, what an earlier one held given back.
 */
export function followSkyBackdrop(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  part: BackdropPart | undefined,
): SkyLightBackdrop | undefined {
  let state = states.get(rt)
  if (!part) {
    if (state) dropBackdrop(rt, device, state)
    return undefined
  }
  if (!state) states.set(rt, (state = newState(device)))
  state.part = part
  hearDisposals(device, state)
  if (!backdropShown(part)) return (state.shown = undefined)
  const picture = pictureOf(rt, device, state, part.map)
  // Its program not landed: the image keeps the background it had, the light the sky it had.
  if (!picture || !backdropPass(device).ready) return (state.shown = undefined)
  const turn = turnOf(state, part),
    { intensity } = part.settings,
    { shown } = state
  if (
    shown?.view !== picture.view ||
    shown.version !== picture.sent ||
    shown.turn !== turn ||
    shown.scale !== intensity
  )
    state.shown = { view: picture.view, version: picture.sent, turn, scale: intensity }
  return state.shown
}

/** Whether the backdrop shown moved past what the device holds of it — one built beside it, its
 *  texture written, its pass's program not yet drawn with (compiling, or landed since the last
 *  image) —: a quiet view is drawn on until it caught up; never for a picture barred, nor one that
 *  loads (its landing asks the image), nor a program refused. The light's pace: `skyCaptureOwed`. */
export function skyBackdropPending(rt: WebgpuPagesRuntime) {
  const state = states.get(rt),
    part = state?.part
  if (!part || !backdropShown(part) || marks(state.barred, part.map)) return false
  if (state.loading === part.map) return false
  const { held } = state
  if (!held || !quiet(state, held, part.map)) return true
  return !state.shown && !backdropPass(state.device).refused
}

/** Whether the sky module shows a backdrop: its light's programs are asked as soon as it appears,
 *  not once its picture is built (`encodeSkyCapture`). */
export function skyBackdropWanted(rt: WebgpuPagesRuntime) {
  return backdropShown(states.get(rt)?.part)
}

/** Whether the backdrop holds the sky's landing back no more (`followSkyLanding`): none shown, or its
 *  pass's program's compile ended, landed or refused (`backdropPass`, `PreparedPipeline.ended`). */
export function skyBackdropSettled(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  if (!state?.part || !backdropShown(state.part)) return true
  return backdropPass(state.device).ended
}

/** Gives back what the backdrop of `rt` holds: its world is closing. */
export function releaseSkyBackdrop(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  if (state) dropBackdrop(rt, rt.gpu.device, state)
}

/**
 * What the backdrop draws into the lit image of the view `cam` sees through `inverseViewProj` (the
 * lit pass's: a temporal jitter, a planar reflection's mirror and an orthographic projection are
 * its): its picture, its light times the image's pre-exposure; none where nothing is shown, the
 * image shows no light or the sky is not shown (`skyShown`). The one draw of the runtime filled again in place: nothing is allocated an
 * image.
 */
export function backdropDrawOf(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  inverseViewProj: ArrayLike<number>,
) {
  const state = states.get(rt),
    shown = state?.shown,
    { gpu } = rt
  if (!state || !shown || !gpu.hdrView || !gpu.depthView || !litImageShown(rt)) return undefined
  if (!skyShown(rt)) return undefined
  const { draw } = state
  draw.inverseViewProj = inverseViewProj
  draw.eye = cam.eye
  draw.perspective = cam.perspective
  draw.picture = shown.view
  draw.turn = shown.turn
  draw.scale = shown.scale * preExposureOf(rt).now
  draw.size = gpu.targetSize
  draw.frame = rt.run.frame
  return draw
}

/** The backdrop of this image (`backdropDrawOf`) drawn first into the sky pass `pass`, its feedback
 *  target bound or not (`skyPass`'s `first`). Whether it was drawn. */
export function drawSkyBackdrop(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  pass: GPURenderPassEncoder,
  feedback: boolean,
) {
  const state = states.get(rt)!
  return drawBackdrop(device, state.pass, pass, state.draw, feedback)
}

/** The backdrop of this image (`backdropDrawOf`) in a pass of its own: an image with no sky pass, or
 *  whose sky pass's program of it compiles (`backdropInPass`). Whether it was drawn. */
export function encodeSkyBackdrop(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const state = states.get(rt)!,
    { hdrView, depthView } = rt.gpu
  return encodeBackdropPass(device, state.pass, encoder, state.draw, hdrView!, depthView!)
}
