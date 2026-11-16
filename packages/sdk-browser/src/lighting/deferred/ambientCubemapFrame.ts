import {
  ambientCubemapColour,
  isAmbientCubemapActive,
  readAmbientCubemapSetting,
} from '../../../../sdk-core/src/contracts/ambientCubemapOptions.ts'
import type { SkyLightCubemap } from '../../../../sdk-core/src/modules/sky/skyLightCubemap.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { oncePerSharedDevice } from '../../gpu/core/deviceTenure.ts'
import { standInBuffer, standInTexture } from '../../gpu/core/standIns.ts'
import { cubemapPairFit, followMeasured } from '../../modules/sky/skyLight/cubemap.ts'
import { takeFloatCube } from '../../modules/sky/skyLight/cubePeak.ts'
import {
  advanceCubeBuild,
  closeCubeBuild,
  openCubeBuild,
  type CubeBuild,
} from './ambientCubemapBuild.ts'

/**
 * THE AMBIENT CUBEMAP OF AN IMAGE: the cube the host gave (`EngineContext.ambientCubemap`) as a texture with its mip chain, the colour
 * its light is multiplied by, and whether the image has the light at all (`ContractKey.cubeless`). The indirect pass reads it
 * (`ambientCubemapWgsl.ts`).
 *
 * The chain is filtered by angle on the GPU (`ambientCubemapBuild.ts`: the sky light's own filter is a convolution by the GGX
 * lobe of a roughness, another kernel), over the images a budget of texels an image allows, and kept while the data is the same; a cube
 * brighter than a half float holds is rescaled and the light given the inverse (`cubemapPairFit`: its brightest channel found on the GPU
 * over a few images, the cube held meanwhile kept), so nothing is clamped. The cube is
 * the light's only once the chain is whole: the images drawn meanwhile are drawn again (`ambientCubemapPending`), never held, and light
 * nothing from it.
 */

/** `GPUBufferUsage.UNIFORM` and `.COPY_DST`, written in the clear: the layout is also read from Node. */
const UNIFORM = 64,
  BUFFER_COPY_DST = 8

/** The cube held: its data, the chain being made or made, and what the light is multiplied by for the fit to a half float. */
interface HeldCube {
  readonly data: SkyLightCubemap
  readonly build: CubeBuild
  /** The cube was multiplied by `fit.cube` to fit a half float; the light is multiplied by `light`. */
  readonly cube: number
  readonly light: number
}

/** What the runtime keeps of the ambient cubemap. */
export interface AmbientCubemapFrame {
  /** The cube the settings last read named, and the four settings (tint red, green, blue, intensity) it was read with. */
  cube: SkyLightCubemap | undefined
  readonly settings: Float64Array
  /** Whether the image has the light: a cube, and a colour that is not black. */
  on: boolean
  /** The colour, tint times intensity. */
  rgb: readonly number[]
  held?: HeldCube
  colour?: GPUBuffer
  /** The colour as last written to the buffer, times the light's unit. */
  readonly written: Float32Array<ArrayBuffer>
  /** Whether the chain is still being written, or the cube's brightest channel still being found. */
  pending: boolean
  /** The cube whose brightest channel the GPU is being asked for. */
  measuring?: SkyLightCubemap
  /** The cube and its colour as the last image bound them, none while the image has no light from it (`ambientCubemapResources`). */
  ready?: { readonly view: GPUTextureView; readonly colour: GPUBuffer }
}

type Rt = WebgpuPagesRuntime

const FIELDS = [
  'ambientCubemapTintRed',
  'ambientCubemapTintGreen',
  'ambientCubemapTintBlue',
  'ambientCubemapIntensity',
] as const

/** The frame state of `rt`, its settings read again: the colour and whether the image has the light are worked out when a setting or the cube moved. */
function follow(rt: Rt) {
  const frame = (rt.lights.ambientCubemap ??= {
    cube: undefined,
    settings: new Float64Array(FIELDS.length).fill(Number.NaN),
    on: false,
    rgb: [0, 0, 0],
    written: new Float32Array(4),
    pending: false,
  })
  const cube = rt.context.ambientCubemap ?? undefined
  let moved = cube !== frame.cube
  for (let i = 0; i < FIELDS.length; i++) {
    const value = readAmbientCubemapSetting(rt, FIELDS[i])
    if (value !== frame.settings[i]) {
      frame.settings[i] = value
      moved = true
    }
  }
  if (moved) {
    frame.cube = cube
    const [red, green, blue, intensity] = frame.settings
    const values = {
      ambientCubemapTintRed: red,
      ambientCubemapTintGreen: green,
      ambientCubemapTintBlue: blue,
      ambientCubemapIntensity: intensity,
      ambientCubemap: cube,
    }
    frame.rgb = ambientCubemapColour(values)
    frame.on = isAmbientCubemapActive(values)
  }
  return frame
}

/** Whether the image has the ambient cubemap's light: the lit programs hold the cube code then (`ContractKey.cubeless`). */
export const ambientCubemapOn = (rt: Rt) => follow(rt).on

/** Whether the chain is still being written: the image drawn meanwhile is drawn again (`holdWebgpuFrame`). */
export const ambientCubemapPending = (rt: Rt) => rt.lights.ambientCubemap?.pending === true

/** The cube of `data` held, its chain not begun, fitted to a half float by `fit`; `floats`, the float cube the peak was found over, is the chain's source. */
function open(
  device: GPUDevice,
  data: SkyLightCubemap,
  fit: NonNullable<ReturnType<typeof cubemapPairFit>>,
  floats: GPUTexture | undefined,
): HeldCube {
  return {
    data,
    build: openCubeBuild(device, data, 'Trillion3D ambient cubemap', floats),
    cube: fit.cube,
    light: fit.light,
  }
}

/** The measure of the cube being waited for given up unless it is `keep`. */
function measure(frame: AmbientCubemapFrame, device: GPUDevice, keep?: SkyLightCubemap) {
  followMeasured(device, frame, frame.measuring && [frame.measuring], keep ? [keep] : [])
  frame.measuring = keep
}

function drop(frame: AmbientCubemapFrame, device: GPUDevice) {
  measure(frame, device)
  if (frame.held) {
    closeCubeBuild(device, frame.held.build)
    retire(device, frame.held.build.texture)
  }
  frame.held = undefined
}

/**
 * What a program that reads the ambient cubemap binds this image: the cube, whole with its mips, and its colour; none while the image
 * has no light from it, the chain is not whole yet (its next rows are written) or the view is not lit (`lit`: the cube is kept, not written).
 */
export function ambientCubemapResources(rt: Rt, lit: boolean) {
  const frame = follow(rt)
  const { device } = rt.gpu
  const cube = frame.cube
  const previous = frame.ready
  frame.ready = undefined
  if (!device || !frame.on || !cube) {
    if (device) drop(frame, device)
    frame.pending = false
    return undefined
  }
  // A view that is not lit keeps the cube it made, and does not write more of it; the cube last bound stays the one the next lit image
  // binds while a new one is measured.
  if (!lit) {
    frame.pending = false
    frame.ready = previous
    return undefined
  }
  // Another cube, or the one held given again over texels written in place (`renewSkyLightCubemap`).
  if (frame.held?.data !== cube) {
    measure(frame, device, cube)
    const fit = cubemapPairFit(device, frame, () => true, cube)
    // The cube held meanwhile (the data before it) is kept as it was bound.
    if (!fit) {
      frame.pending = true
      return (frame.ready = previous)
    }
    // Taken before the measure is given up: the owners' last hold destroys it.
    const floats = takeFloatCube(device, cube)
    drop(frame, device)
    frame.held = open(device, cube, fit, floats)
  } else if (frame.measuring) {
    // Back to the cube held before the one measured had its peak: the measured one is no longer wanted.
    measure(frame, device)
  }
  const held = frame.held!
  const whole = advanceCubeBuild(device, held.data, held.build, held.cube)
  frame.pending = !whole
  const colour = (frame.colour ??= device.createBuffer({
    label: 'Trillion3D ambient cubemap colour',
    size: 16,
    usage: UNIFORM | BUFFER_COPY_DST,
  }))
  const { written, rgb } = frame
  let moved = false
  for (let i = 0; i < 3; i++) {
    const light = rgb[i] * held.light
    if (light !== written[i]) {
      written[i] = light
      moved = true
    }
  }
  if (moved) device.queue.writeBuffer(colour, 0, written)
  return (frame.ready = whole ? { view: held.build.view, colour } : undefined)
}

/** The cube and the colour the last image bound, none while it had no light from the cube: what the translucency lighting volume injects the cube's mean colour from. */
export const ambientCubemapReady = (rt: Rt) => rt.lights.ambientCubemap?.ready

/** What a program that reads the cube binds where there is none: a black cube of one texel a face and a black colour, which no one
 *  writes. One in the device's tenure (`oncePerSharedDevice`): every session binds the one, and the tenure's end destroys it,
 *  never a session's close. */
export const ambientCubemapStandIn = oncePerSharedDevice((device: GPUDevice) => ({
  view: standInTexture(device, 'Trillion3D no ambient cubemap', 'rgba16float', {
    layers: 6,
  }).createView({ dimension: 'cube' }),
  colour: standInBuffer(device, 'Trillion3D no ambient cubemap colour', 16, UNIFORM),
}))

/** Hands the cube and the colour to the retire list: the session's end. */
export function releaseAmbientCubemap(rt: Rt) {
  const frame = rt.lights.ambientCubemap
  const { device } = rt.gpu
  if (!frame || !device) return
  drop(frame, device)
  if (frame.colour) retire(device, frame.colour)
  rt.lights.ambientCubemap = undefined
}
