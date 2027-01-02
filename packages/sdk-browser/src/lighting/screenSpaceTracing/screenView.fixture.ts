// A view whose indirect light is traced from the screen, on the kit's device: what its tests share.
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commitSubmitted, destroyRetired } from '../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { heldImage } from '../reflections/heldImage.fixture.ts'
import { PREV_FRAME_BINDINGS } from './prevFrameWgsl.ts'
import {
  encodeScreenSpaceIndirect,
  encodeScreenSpaceReflections,
  screenReflectionsAsked,
} from './stage.ts'
import { SCREEN_SPACE_VIEW_WORDS } from './screenSpaceView.ts'
import { SCREEN_SPACE_BINDINGS } from './rayCastWgsl.ts'

const B = SCREEN_SPACE_BINDINGS

const SIZE = 16
const TEXTURE = 4 | 8 | 16
const IDENTITY = Float64Array.from(IDENTITY_MATRIX4)

/** A view whose indirect light is the screen's, on the kit's device, its settings `context`: the depth the scene's trace kept, the image `image` encoded and submitted, the
 *  surfaces kept and the passes that kept one, the reflections of an image traced from the screen. */
export function screenView(context: Record<string, unknown> = {}) {
  installGpuGlobals()
  const { device, bindGroups, textures, destroyed, computePasses, writes } = fakeDevice()
  const view = (format: GPUTextureFormat) =>
    device.createTexture({ size: [SIZE, SIZE], format, usage: TEXTURE }).createView()
  const sceneDepth = view('r32float')
  const frame = {
    viewProjection: IDENTITY,
    eye: [0, 0, 0],
    jitter: [0, 0],
    image: 0,
    depthKept: true,
  }
  const held = heldImage({
    valid: true,
    viewProjection: IDENTITY,
    size: [SIZE, SIZE],
    image: 0,
  })
  const normals = view('rgba16float')
  const flags = view('r32uint')
  const hiz = {
    resources: [
      view('r32float'),
      view('r32float'),
      { buffer: device.createBuffer({ size: 256, usage: 64 | 8 }) },
    ],
  }
  const rt = {
    gpu: {
      device,
      targetSize: [SIZE, SIZE],
      reflection: {
        frame,
        lit: { image: { view: view('rgba16float') }, held },
        depthView: sceneDepth,
        targetView: view('rgba16float'),
        noVectors: view('r32uint'),
      },
      surfaces: { views: () => [normals, normals, flags, flags], lobesView: view('r32uint') },
    },
    vis: { gpuHiz: { depth: () => hiz } },
    run: { frame: 0, viewImages: 0, images: 0 },
    context: { freezeTemporalSequences: true, ...context },
    lights: {},
  } as unknown as WebgpuPagesRuntime
  const cam = { projection: IDENTITY, perspective: 1 } as unknown as EngineCamera
  const begin = (image: number, depthKept: boolean) => {
    Object.assign(rt.run, { frame: image, viewImages: image, images: image })
    Object.assign(frame, { image, depthKept })
    held.image = image - 1
    // The settings of the view's context read, as the frame's own question reads them.
    screenReflectionsAsked(rt, false, false)
    return device.createCommandEncoder()
  }
  /** The openness image 1 hands to the lighting, and the texture the rays wrote it to: the second output of the group that wrote the
   *  light handed with it. */
  const openness = () => {
    const { diffuse, occlusion } = encodeScreenSpaceIndirect(
      rt,
      device,
      begin(1, true),
      cam,
      'scene',
    )
    const { entries } = bindGroups.find((group) =>
      [...group.entries].some(({ binding, resource }) => binding === B.out && resource === diffuse),
    )!
    const written = [...entries].find(({ binding }) => binding === B.outSecond)!.resource
    return { handed: occlusion, written }
  }
  /** The depth the reduction of image `image` read as the last image's (`depthKept`: whether the scene's trace kept the last image's), the image's reflections
   *  drawn by `reflections`. */
  const image = (image: number, depthKept: boolean, reflections?: 'scene' | 'screen') => {
    const encoder = begin(image, depthKept)
    encodeScreenSpaceIndirect(rt, device, encoder, cam, reflections)
    commitSubmitted(encoder)
    destroyRetired(device, encoder)
    // The reduction's group is made again where what it binds changed, else kept: the last one made is the one bound.
    const read = bindGroups
      .flatMap((group) => [...group.entries])
      .filter((entry) => entry.binding === PREV_FRAME_BINDINGS.prevDepth)
      .map((entry) => entry.resource)
    return read.at(-1)
  }
  /** The view's uniform as image `image`'s reflections, traced from the screen, read it. */
  const reflected = (image: number) => {
    const encoder = begin(image, false)
    writes.length = 0
    encodeScreenSpaceReflections(rt, device, encoder, cam)
    commitSubmitted(encoder)
    destroyRetired(device, encoder)
    return writes
      .map(({ data }) => data as Float32Array)
      .find((data) => data.length === SCREEN_SPACE_VIEW_WORDS)!
  }
  /** The surfaces of the last images still held, by label. */
  const surfaces = () =>
    textures
      .filter((made) => made.label?.includes('denoise kept') && !destroyed.includes(made))
      .map((made) => made.label!.replace('Trillion3D screen space denoise kept ', ''))
  /** The passes encoded so far that kept a surface, by label. */
  const keeps = () =>
    computePasses.map(({ label }) => label ?? '').filter((at) => at.includes('denoise keep'))
  return { sceneDepth, image, openness, reflected, surfaces, keeps }
}
