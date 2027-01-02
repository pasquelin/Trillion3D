/**
 * The view uniform of deferred resolve and composition (`VIEW_WGSL`): the inverse view-projection,
 * the camera, the viewport — size, raw-output flag, sharpening strength —, the background, the
 * contract's light parameters, the TAA jitter, the composition's source (`writeSource`), the
 * lighting term a view shows (`writeLightView`), how the ambient occlusion is applied
 * (`writeAmbientOcclusion`), how the view probes' history is read (`writeViewProbes`) and what a
 * point is projected by (`writeProjection`) and the look of the light a surface reflects (`writeReflectionLook`). One
 * buffer, one packed array, written once per image; its words are those of `VIEW_LAYOUT`, which
 * makes the shader's struct.
 */
import {
  DEFAULT_SHARPNESS,
  DEFAULT_TONE_MAPPING,
  TONE_MAPPING_RANK,
} from '../../../../sdk-core/src/scene/core/environment.ts'
import { UNIT_EXPOSURE } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { viewJitterWords } from './jitterWords.ts'
import { VIEW_LAYOUT } from './worldAtWgsl.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

const AT = VIEW_LAYOUT.at
/** The bytes of the view uniform: the lighting's, and a view's own copy of it (`viewUniformCopy`). */
export const VIEW_BYTES = VIEW_LAYOUT.words * 4

/** The background, as `clearValueOf` reads a packed colour. */
export type ClearColor = { r: number; g: number; b: number; a: number }

/** With no declared light: zero lights, zero tiles, an exposure of 1, the default curve, the eye
 *  unread, the default sharpening, a pre-exposure of 1 shown at 1. */
export const ZERO_DIRECT = [
  0,
  0,
  0,
  UNIT_EXPOSURE,
  TONE_MAPPING_RANK[DEFAULT_TONE_MAPPING],
  0,
  0,
  0,
  DEFAULT_SHARPNESS,
  UNIT_EXPOSURE,
  UNIT_EXPOSURE,
  0,
] as const
/** The words of `direct` that fill `lightParams` and `display`; the ones after them are the
 *  sharpening strength, the viewport's fourth word, then the image's pre-exposure and the scale the
 *  composition multiplies it by (`preExposure`, `PreExposure`), then whether the image carries an alpha
 *  channel (`propagateAlpha`, 1 or 0). */
const DIRECT_WORDS = 8
/** Where `direct` holds the words after those (`DIRECT_WORDS`), and how many it holds. */
export const DIRECT_AT = { sharpness: 8, preExposure: 9, shown: 10, alpha: 11, words: 12 } as const

/** Writes the words at `at` of `drawn` pixels shown at `shown` into `packed`: the ratio on each
 *  axis, exactly 1 at the display's size, and the last pixel. True when they changed. */
function setSource(
  packed: Float32Array,
  drawn: readonly number[],
  shown: readonly number[],
  at: number = AT.source,
) {
  const x = Math.fround(drawn[0] / shown[0]),
    y = Math.fround(drawn[1] / shown[1])
  const same =
    packed[at] === x &&
    packed[at + 1] === y &&
    packed[at + 2] === drawn[0] - 1 &&
    packed[at + 3] === drawn[1] - 1
  if (same) return false
  packed[at] = x
  packed[at + 1] = y
  packed[at + 2] = drawn[0] - 1
  packed[at + 3] = drawn[1] - 1
  return true
}

/** The words of `direct` into the view's `packed` words: the light parameters and the display's, the
 *  sharpening strength, the pre-exposure and the scale shown at (the GPU copies the measured one
 *  over the last, `../../post/exposure/frame.ts`). */
function writeDirect(packed: Float32Array, direct: ArrayLike<number>) {
  packed[AT.viewport + 3] = direct[DIRECT_AT.sharpness]
  for (let i = 0; i < DIRECT_WORDS; i++) packed[AT.lightParams + i] = direct[i]
  packed[AT.preExposure] = direct[DIRECT_AT.preExposure]
  packed[AT.preExposure + 1] = direct[DIRECT_AT.shown]
  packed[AT.preExposure + 2] = direct[DIRECT_AT.alpha]
}

/** Writes `values` at the word `at` of `packed` and of `buffer`, the words alone, when one changed. */
function writeWords(
  device: GPUDevice,
  buffer: GPUBuffer,
  packed: Float32Array<ArrayBuffer>,
  at: number,
  values: ArrayLike<number>,
) {
  let same = true
  for (let i = 0; same && i < values.length; i++) same = packed[at + i] === Math.fround(values[i])
  if (same) return
  packed.set(values, at)
  device.queue.writeBuffer(buffer, at * 4, packed, at, values.length)
}

/** One word, compared and written alone. */
function writeWord(
  device: GPUDevice,
  buffer: GPUBuffer,
  packed: Float32Array<ArrayBuffer>,
  at: number,
  value: number,
) {
  if (packed[at] === Math.fround(value)) return
  packed[at] = value
  device.queue.writeBuffer(buffer, at * 4, packed, at, 1)
}

/** The words of the two- and four-word terms, rewritten by each write, never allocated. */
const PAIR = [0, 0],
  QUAD = [0, 0, 0, 0]

type ViewBuffer = { device: GPUDevice; buffer: GPUBuffer; packed: Float32Array<ArrayBuffer> }

/** The writes of an image's view: its matrices, size and background, and the source of its composition. */
function viewWrites({ device, buffer, packed }: ViewBuffer) {
  return {
    /** `rawOutput` skips the display chain; `direct` carries the contract lights, the
     *  tiles in X and Y, the exposure, the display curve's rank, the eye, then the sharpening and the
     *  pre-exposure (`DIRECT_AT`). */
    write(
      inverseViewProjection: ArrayLike<number>,
      camera: readonly number[],
      width: number,
      height: number,
      clear: ClearColor,
      rawOutput: boolean,
      direct: ArrayLike<number>,
    ) {
      packed.set(inverseViewProjection, AT.inverseViewProjection)
      packed.set(camera, AT.camera)
      packed[AT.viewport] = width
      packed[AT.viewport + 1] = height
      packed[AT.viewport + 2] = rawOutput ? 1 : 0
      packed[AT.background] = clear.r
      packed[AT.background + 1] = clear.g
      packed[AT.background + 2] = clear.b
      packed[AT.background + 3] = clear.a
      writeDirect(packed, direct)
      device.queue.writeBuffer(buffer, 0, packed)
    },
    /** The composition's source of this image: an image of `drawn` pixels shown at `shown`, the
     *  display's — the lit image drawn below it, or the temporal resolve's at its size —, and the
     *  `surface` pixels the surfaces were drawn at, the as-is pixels' (`surface`). Their words alone
     *  are written, when they change. Returns whether the source is drawn below the display's
     *  size: the composition's test of it (`sourceValue`, `shaders.ts`), on the very words it reads. */
    writeSource(drawn: readonly number[], shown: readonly number[], surface = drawn) {
      if (setSource(packed, drawn, shown))
        device.queue.writeBuffer(buffer, AT.source * 4, packed, AT.source, 4)
      if (setSource(packed, surface, shown, AT.surface))
        device.queue.writeBuffer(buffer, AT.surface * 4, packed, AT.surface, 4)
      return packed[AT.source] !== 1 || packed[AT.source + 1] !== 1
    },
    /** Whether the lit chain's composition sharpens this image: the strength `write` wrote is not 0
     *  — the composition's test of it (`composeChain`, `composeFragments.ts`), on the very word it
     *  reads. */
    sharpens: () => packed[AT.viewport + 3] !== 0,
  }
}

/** The writes of one term of the view, each when its words changed. */
function termWrites({ device, buffer, packed }: ViewBuffer) {
  return {
    /** The lighting term a view of the lit image shows in place of the surface (`LIT_VIEWS`,
     *  `../../visibility/shader/shadeMode.ts`), zero the lit surface: its word alone is written,
     *  when it changes. */
    writeLightView(code: number) {
      writeWord(device, buffer, packed, AT.views, code)
    },
    /** The shading models' switches this image, as the `MODEL_SWITCH` bits of the fourth word of the lighting term's
     *  (`../../materials/surface/pixelModel.ts`). Written when it changes. */
    writeModelSwitches(bits: number) {
      writeWord(device, buffer, packed, AT.views + 3, bits)
    },
    /** The distance at which a subsurface-model surface's colour is the light's transmittance (`preExposure.w`; the setting
     *  `subsurfaceColorTransmittanceDistance`). Its word alone is written, when it changes. */
    writeSubsurfaceDistance(distance: number) {
      writeWord(device, buffer, packed, AT.preExposure + 3, distance)
    },
    /** How the resolve applies the ambient occlusion this image drew (`../../modules/ambientOcclusion/frame.ts`): the mode's code — 0 none, 1 to the
     *  scene's emission and sky light, 2 to the view probes' light — and the share it applies at. Its two words
     *  alone are written, when they change. */
    writeAmbientOcclusion(mode: number, amount: number) {
      PAIR[0] = mode
      PAIR[1] = amount
      writeWords(device, buffer, packed, AT.views + 1, PAIR)
    },
    /** How the resolve reads the view probes' history this image (`../bounce/viewProbes/indirectWgsl.ts`): the strength their near occlusion applies at on a pixel with backface diffuse light, the albedo the occlusion's
     *  multi-bounce is capped at, the intensity of their near occlusion and their mode — bit 0 set their occlusion alone over
     *  the sky light's irradiance, else their light; bit 1 set a level that gathers no back light of a thin surface; bit 2 set the
     *  integration applied the near occlusion to their light already (`viewProbeNearOcclusionApplyDuringIntegration`), which
     *  the lighting then applies no more. The material's
     *  occlusion is in their light already (it multiplies it where the probes integrate). Its four words
     *  alone are written, when they change. */
    writeViewProbes(foliageStrength: number, maxAlbedo: number, intensity: number, mode: number) {
      QUAD[0] = foliageStrength
      QUAD[1] = maxAlbedo
      QUAD[2] = intensity
      QUAD[3] = mode
      writeWords(device, buffer, packed, AT.viewProbes, QUAD)
    },
    /** What the contact shadows' rays, and every pass that takes a point's clip w or its depth along the view, read of
     *  the view (`VIEW_LAYOUT`): the matrix the surfaces were drawn with, and the camera's forward axis with the tangent of half its vertical field (1
     *  under an orthographic camera). Their words alone are written, when they change. */
    writeProjection(viewProjection: ArrayLike<number>, contact: ArrayLike<number>) {
      writeWords(device, buffer, packed, AT.viewProjection, viewProjection)
      writeWords(device, buffer, packed, AT.contact, contact)
    },
    /** The look of the light a surface reflects (`VIEW_LAYOUT`): the contrast it is raised to about the mid grey and the scale it is
     *  multiplied by, before the environment BRDF weighs it. Its two words alone are written, when they change. */
    writeReflectionLook(contrast: number, scale: number) {
      PAIR[0] = contrast
      PAIR[1] = scale
      writeWords(device, buffer, packed, AT.reflection, PAIR)
    },
    /** What the thin water asks of the fog laid over it (`VIEW_LAYOUT`, `reflection.z`). */
    writeWaterLaid(laid: number) {
      writeWord(device, buffer, packed, AT.reflection + 2, laid)
    },
  }
}

export function createDeferredView(device: GPUDevice) {
  // The exposure the meter copies in is copied out again, into the finishing's uniform.
  const buffer = uniformBuffer(
    device,
    'Trillion3D deferred view v1',
    VIEW_BYTES,
    GPUBufferUsage.COPY_SRC,
  )
  const packed = new Float32Array(VIEW_LAYOUT.words)
  const setJitter = (jitter: ArrayLike<number> | null, phase = 0) =>
    void viewJitterWords(jitter, packed, AT.jitter, phase)
  setJitter(null)
  setSource(packed, [1, 1], [1, 1])
  setSource(packed, [1, 1], [1, 1], AT.surface)
  // No look until the reflections say so: the light a surface reflects is raised to a contrast of 1 and scaled by 1.
  packed[AT.reflection] = 1
  packed[AT.reflection + 1] = 1
  const parts = { device, buffer, packed }
  const codes = lightViewCodes(device)
  return {
    buffer,
    /** The lighting term `code` a view of the lit image shows (`writeLightView`), from this point of
     *  `encoder` on: its word copied into the uniform there, so that what the encoder drew before it
     *  read the word written for the image (the lit surface, 0) and what it draws after reads `code`.
     *  The word kept is `code`, what the uniform holds once the encoder is submitted: the next image's
     *  `writeLightView` writes its own again. */
    showLightView(encoder: GPUCommandEncoder, code: number) {
      if (!Number.isInteger(code) || code < 0 || code >= LIGHT_VIEW_CODES)
        throw new RangeError(`no lighting term ${code}`)
      encoder.copyBufferToBuffer(codes, code * 4, buffer, AT.views * 4, 4)
      packed[AT.views] = code
    },
    /** Copies the uniform whole, on `encoder`, into `into`: a view's own copy (`viewUniformCopy`),
     *  taken where its encoder is submitted, after every word written before it. */
    copyInto: (encoder: GPUCommandEncoder, into: GPUBuffer) =>
      encoder.copyBufferToBuffer(buffer, 0, into, 0, VIEW_BYTES),
    /** The TAA jitter of the next image `write` writes (`viewJitterWords`). */
    setJitter,
    ...viewWrites(parts),
    ...termWrites(parts),
    dispose() {
      buffer.destroy()
      codes.destroy()
    },
  }
}

/** The lighting terms of the views of the lit image, 0 the lit surface to 5 the indirect light
 *  alone (`LIT_VIEWS`, `../../visibility/shader/shadeMode.ts`). */
const LIGHT_VIEW_CODES = 6

/** A buffer of the words of every lighting term, `k` at word `k`, which `showLightView` copies one
 *  of into the uniform: written once, at its creation. */
function lightViewCodes(device: GPUDevice) {
  const codes = device.createBuffer({
    label: 'Trillion3D deferred view light terms',
    size: LIGHT_VIEW_CODES * 4,
    usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(
    codes,
    0,
    Float32Array.from({ length: LIGHT_VIEW_CODES }, (_, k) => k),
  )
  return codes
}
