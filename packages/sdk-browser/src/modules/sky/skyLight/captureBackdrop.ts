import type { SkyLightPart } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { backdropSampler } from '../backdrop/sampler.ts'
import { copyBlockGroup, copyFacePass, createCopyWords, type FaceCopy } from './captureCopy.ts'
import type { SkyLightBackdrop, SkyLightInputs } from './captureInputs.ts'
import {
  capturedHarmonics,
  filter,
  finishCapture,
  mipChain,
  type FilterStage,
} from './captureFilter.ts'
import type { CubemapPipelines } from './cubemapPipelines.ts'
import { CUBE_FACES, TIME_SLICE_COUNT } from './layout.ts'
import { CLOUDS_STEP, slicedStep } from './schedule.ts'
import type { SkyLightTargets } from './targets.ts'

/**
 * THE CAPTURE OF THE SKY MODULE'S BACKDROP (`'backdrop'`, `skyLightSource`): its picture copied into
 * the six faces of the captured cube where the image behind the surfaces reads it
 * (`copyPanoramaFaceMain`), then the mips, the filter and the harmonics a specified cubemap takes.
 * - A picture the light has not lit with — another picture, a cube of another side, the capture
 *   started again —: its cube made whole in the frame and told (`landed`), a light past what the
 *   rays read, as Unreal's HDRI Backdrop recaptures its sky light when its cubemap is set.
 * - The same picture moving — its version (a film, a write), its turn, the light's lower
 *   hemisphere —: the next cube made over the frames into the other filtered cube, on the
 *   real-time capture's slices (`schedule.ts`: the faces `facesPerFrame` a frame, then the mips,
 *   the filter, the harmonics), and read once whole; the rays reconverge as under a real-time sky,
 *   nothing told. Made whole in a frame where the light is not time sliced.
 * - Its intensity: no cube made. The cube holds the picture's light at 1, and the light's colour
 *   carries the intensity from the frame it moves in (`skyLightColorScale`), as Unreal scales an
 *   HDRI's light with no recapture.
 * - At rest, nothing. Nothing is allocated a frame but the step a slice reads (`slicedStep`).
 */
type Light = SkyLightPart['light']

/** How many numbers a look holds (`lookOf`). */
const LOOK_LENGTH = 8

/** What a cube of the picture shows past its picture and side, as numbers: the version of the
 *  picture, the sine and the cosine of its turn, and the light's lower hemisphere — whether it is a
 *  solid colour, its colour and its coverage —, written into `look`. */
function lookOf(look: Float64Array, backdrop: SkyLightBackdrop, light: Light) {
  const lower = light.lowerHemisphereColor
  look[0] = backdrop.version
  look[1] = backdrop.turn[0]
  look[2] = backdrop.turn[1]
  look[3] = light.lowerHemisphereIsSolidColor ? 1 : 0
  look[4] = lower[0]
  look[5] = lower[1]
  look[6] = lower[2]
  look[7] = light.lowerHemisphereCoverage
}

/** A look that shows nothing: no look is the same as it. */
const newLook = () => new Float64Array(LOOK_LENGTH).fill(NaN)

/** Whether looks `a` and `b` show the same. */
function sameLook(a: Float64Array, b: Float64Array) {
  for (let at = 0; at < LOOK_LENGTH; at++) if (a[at] !== b[at]) return false
  return true
}

/** A face copy filled again for each face, its turn written in place; no scale: the panorama's
 *  copy reads none (`copyPanoramaFaceMain`). */
type HeldCopy = { -readonly [K in Exclude<keyof FaceCopy, 'scale'>]: FaceCopy[K] } & {
  turn: [number, number]
}

interface BackdropHolds {
  /** The picture and the targets the light was last made whole of. */
  view?: GPUTextureView
  targets?: SkyLightTargets
  /** A cube is made; the filtered cube read. */
  done: boolean
  ready: 0 | 1
  /** The last frame handed a backdrop: what it shows (`now`). */
  present: boolean
  /** What the frame shows, what the cube read shows, and what the one under way began from. */
  readonly now: Float64Array
  readonly shows: Float64Array
  readonly making: Float64Array
  /** The step of the cube under way, -1 none, and the next face its first step copies. */
  step: number
  face: number
  source?: { readonly for: GPUTextureView; readonly group: GPUBindGroup }
  block?: { readonly for: SkyLightTargets; readonly group: GPUBindGroup }
  readonly copy: HeldCopy
}

/** The copy of the picture into the faces, filled from `input`: its group over the picture, the
 *  block's over `t`, made again only for another picture or targets. */
function faceCopy(
  device: GPUDevice,
  h: BackdropHolds,
  t: SkyLightTargets,
  { view, turn }: SkyLightBackdrop,
  made: CubemapPipelines,
): FaceCopy {
  if (h.source?.for !== view)
    h.source = {
      for: view,
      group: device.createBindGroup({
        layout: made.layouts.panorama,
        entries: [
          { binding: 4, resource: view },
          { binding: 5, resource: backdropSampler(device) },
        ],
      }),
    }
  if (h.block?.for !== t) h.block = { for: t, group: copyBlockGroup(device, made.layouts.block, t) }
  const { copy } = h
  copy.pipeline = made.pipelines.copyPanorama.get()
  copy.source = h.source.group
  copy.block = h.block.group
  copy.turn[0] = turn[0]
  copy.turn[1] = turn[1]
  return copy
}

/**
 * The backdrop's capture: `encode` this frame's work, `reset` when the targets or the source
 * change, `done` once a cube is made, `ready` the filtered cube read, `owed` while the cube read
 * does not show the backdrop as it is.
 */
export function createBackdropCapture(
  device: GPUDevice,
  filters: FilterStage,
  pipelines: () => CubemapPipelines,
  landed: () => void,
) {
  const h: BackdropHolds = {
    done: false,
    ready: 0,
    present: false,
    now: newLook(),
    shows: newLook(),
    making: newLook(),
    step: -1,
    face: 0,
    copy: { turn: [0, 1] } as unknown as HeldCopy,
  }
  const words = createCopyWords()
  const reset = () => {
    h.view = h.targets = undefined
    h.done = h.present = false
    h.step = -1
  }
  /** Faces `first` to `end` of the captured cube copied from the picture. */
  const copyFaces = (
    encoder: GPUCommandEncoder,
    t: SkyLightTargets,
    input: SkyLightInputs,
    first: number,
    end: number,
  ) => {
    const copy = faceCopy(device, h, t, input.backdrop!, pipelines())
    for (let face = first; face < end; face++)
      copyFacePass(device, words, encoder, t, input.part.light, face, copy)
  }
  /** The whole cube in this frame, into the first filtered cube, read at once. */
  const whole = (encoder: GPUCommandEncoder, t: SkyLightTargets, input: SkyLightInputs) => {
    copyFaces(encoder, t, input, 0, CUBE_FACES)
    finishCapture(filters, encoder, t, 0)
    h.shows.set(h.now)
    h.view = input.backdrop!.view
    h.targets = t
    h.done = true
    h.ready = 0
    h.step = -1
  }
  /** This frame's slice of the cube under way, into the filtered cube not read; read once whole. */
  const slice = (encoder: GPUCommandEncoder, t: SkyLightTargets, input: SkyLightInputs) => {
    if (h.step === 0) {
      const perFrame = clamp(input.part.quality.skyLightFacesPerFrame, 1, CUBE_FACES),
        end = Math.min(h.face + perFrame, CUBE_FACES)
      copyFaces(encoder, t, input, h.face, end)
      h.face = end < CUBE_FACES ? end : 0
      if (end >= CUBE_FACES) h.step = CLOUDS_STEP + 1
      return
    }
    const work = h.ready === 0 ? 1 : 0,
      step = slicedStep(h.step, t.mips - 1)
    if (step.kind !== 'nothing') {
      filters.steps.begin(encoder)
      if (step.kind === 'mips') mipChain(filters, t)
      else if (step.kind === 'filter')
        filter(filters, t, work, step.mipFirst, step.mipLast, step.faceFirst, step.faceCount)
      else capturedHarmonics(filters, t, work)
      filters.steps.end()
    }
    if (++h.step < TIME_SLICE_COUNT) return
    h.ready = work
    h.step = -1
    h.shows.set(h.making)
  }
  return {
    encode(encoder: GPUCommandEncoder, t: SkyLightTargets, input: SkyLightInputs) {
      const { backdrop } = input
      // No picture (refused, or none yet), no light: the last cube stops lighting.
      if (!backdrop) return reset()
      h.present = true
      if (!pipelines().panoramaReady()) return
      const { light, quality } = input.part
      lookOf(h.now, backdrop, light)
      if (!h.done || h.view !== backdrop.view || h.targets !== t) {
        whole(encoder, t, input)
        return landed()
      }
      if (h.step < 0 && sameLook(h.shows, h.now)) return
      if (!quality.skyLightTimeSlicing) return whole(encoder, t, input)
      if (h.step < 0) {
        h.making.set(h.now)
        h.step = h.face = 0
      }
      slice(encoder, t, input)
    },
    reset,
    get done() {
      return h.done
    },
    get ready() {
      return h.ready
    },
    /** The cube read does not show the backdrop as it is yet: one under way, or what it shows
     *  moved — none made shows nothing (`newLook`). A quiet view is drawn on. */
    get owed() {
      return h.present && (h.step >= 0 || !sameLook(h.shows, h.now))
    },
  }
}
