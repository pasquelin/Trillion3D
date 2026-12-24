// The screen's indirect light places the last image's light by the depth that image showed (`prevFrameWgsl.ts`: a pixel takes the
// last image's colour only where the point that image's depth puts there is its own). The depth the scene's reflection trace keeps
// (`ScreenReflection.depthView`) is the last image's only where that trace ran in it (`ReflectionFrame.depthKept`): a view whose
// reflections are the screen's too traces the scene once, at its first image, the screen not yet holding a lit image, and never again.
// Read as the last image's, that depth held the first image's pose for ever: a camera that moved since placed the last image's light
// against a view it left, and the light it bounced stayed apart, image after image, from a world that always stood there (#1679, the
// screen traces' ghost proof, `tests/gpu/ghost/screen-trace.gpu.ts`, its camera cases 12 levels apart 358 images after the stop).
//
// Mutant, red: the reduction reads the scene trace's depth whatever image kept it —
//   in `encodeScreenSpaceIndirect` (`stage.ts`), `lastDepth` replaced by `reflection.depthView`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commitSubmitted } from '../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { heldImage } from '../reflections/heldImage.fixture.ts'
import { PREV_FRAME_BINDINGS } from './prevFrameWgsl.ts'
import { encodeScreenSpaceIndirect } from './stage.ts'

const SIZE = 16
const TEXTURE = 4 | 8 | 16
const IDENTITY = Float64Array.from(IDENTITY_MATRIX4)

/** A view whose reflections and indirect light are the screen's, on the kit's device: its runtime, its camera, the depth the scene's
 *  trace kept, and the image `image` encoded (`depthKept`: whether the scene's trace kept the last image's depth), submitted. */
function screenView() {
  installGpuGlobals()
  const { device, bindGroups } = fakeDevice()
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
      targetSize: [SIZE, SIZE],
      reflection: {
        frame,
        lit: { image: { view: view('rgba16float') }, held },
        depthView: sceneDepth,
        noVectors: view('r32uint'),
      },
      surfaces: { views: () => [normals, normals, flags, flags], lobesView: view('r32uint') },
    },
    vis: { gpuHiz: { depth: () => hiz } },
    run: { frame: 0, viewImages: 0, images: 0 },
    context: { freezeTemporalSequences: true },
    lights: {},
  } as unknown as WebgpuPagesRuntime
  const cam = { projection: IDENTITY, perspective: 1 } as unknown as EngineCamera
  /** The depth the reduction of image `image` read as the last image's (`depthKept`: whether the scene's trace kept the last image's). */
  const image = (image: number, depthKept: boolean) => {
    Object.assign(rt.run, { frame: image, viewImages: image, images: image })
    Object.assign(frame, { image, depthKept })
    held.image = image - 1
    const encoder = device.createCommandEncoder()
    encodeScreenSpaceIndirect(rt, device, encoder, cam)
    commitSubmitted(encoder)
    // The reduction's group is made again where what it binds changed, else kept: the last one made is the one bound.
    const read = bindGroups
      .flatMap((group) => [...group.entries])
      .filter((entry) => entry.binding === PREV_FRAME_BINDINGS.prevDepth)
      .map((entry) => entry.resource)
    return read.at(-1)
  }
  return { sceneDepth, image }
}

test('the screen’s indirect light reads the last image’s depth where the scene’s trace kept it, and the one the screen kept where it did not', () => {
  const { sceneDepth, image } = screenView()
  // Image 1: the scene's trace ran at image 0 (the screen held no lit image yet) and kept its depth.
  assert.equal(image(1, true), sceneDepth, 'the scene trace’s depth, image 0’s')
  // Images 2 and 3: the screen's alone ran since; the depth the scene's trace kept is image 0's.
  const read = [2, 3].map((at) => image(at, false))
  read.forEach((depth, at) => {
    assert.ok(depth, `image ${at + 2}: the reduction reads a depth`)
    assert.notEqual(
      depth,
      sceneDepth,
      `image ${at + 2}: not the depth the scene’s trace kept at image 0`,
    )
  })
  // Each reads the depth of the image just before, kept in turn in one of two slots.
  assert.notEqual(read[0], read[1], 'image 3 reads image 2’s depth, not image 1’s')
})
