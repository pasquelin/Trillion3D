// The sky module's tests' shared pieces: a sky word, a runtime that holds the session's settings, an engine,
// a runtime whose sky light has a cube ready.
import {
  mergeModuleParts,
  resolveModuleOption,
  type ModuleParts,
} from '../../../../sdk-core/src/modules/descriptor.ts'
import {
  resolveSky,
  SKY_MODULE,
  DEFAULT_SKY_QUALITY,
  type SkyQualityOptions,
  skyLightSource,
} from '../../../../sdk-core/src/modules/sky/engine.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import type { SceneCaptureHost } from '../../modules/sky/kit.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { applySkyToRuntime, followSkyModule } from '../../modules/sky/kit.fixture.ts'
import { skyLightStateOf } from './skyLightState.ts'
import { createFrameGateCore } from '../gate/gateCore.ts'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'

/** The sky module's word with the parts `option` names, resolved. */
export const word = (option: ModuleParts) =>
  resolveSky(
    mergeModuleParts(SKY_MODULE, [resolveModuleOption(SKY_MODULE, option) as never]),
    DEFAULT_SKY_QUALITY,
  )

/** A runtime that holds the session's settings (`context`), an image counter and the image's clocks,
 *  its frame gate and its shown image's read, its lights and no root, over no device. */
export const runtime = (context: SkyQualityOptions) =>
  ({
    run: { frame: 1, graphClocks: { time: 0, realTime: 0 }, gate: createFrameGateCore(1) },
    capture: { capturedRevision: 0 },
    setup: { fogSphere: true },
    context,
    gpu: {},
    bounce: { skyEpoch: 0 },
    lights: { store: createSceneLightStore() },
    layout: { selectionRoots: [], ranksEpoch: 0 },
  }) as unknown as WebgpuPagesRuntime

/** The engine that draws the scene aside for a captured sky light: none is asked here. */
export const SCENE = {} as SceneCaptureHost

/** A runtime whose sky light has a cube ready (a capture that reads one), over a device that records the
 *  light's read uniform it is given; no capture is encoded (the runtime holds no device until `ready`).
 *  Its sky is given before the session's first image, so it is shown at once (`landSky`); given
 *  `shownOn`, the device of a session whose first image was shown before the word came, it is
 *  given after it and not shown until it lands (`skyShown`), as a sky turned on late. */
export function readyLight(shownOn?: GPUDevice) {
  installGpuGlobals()
  const rt = runtime({})
  const main = { overrides: { skyLighting: true } }
  Object.assign(rt, { views: { main, active: main }, capture: { capturing: false } })
  if (shownOn) {
    noteFirstImage(shownOn)
    Object.assign(rt.gpu, { device: shownOn })
  }
  applySkyToRuntime(rt, word({ skyLight: true, clouds: false }), SCENE)
  followSkyModule(rt, {} as GPUDevice)
  // Its light read as it was drawn: what carries it to the backdrop's intensity of now is 1 (`readCaptured`'s `scale`).
  const ready = { cube: {}, harmonics: {}, mips: 3, layer: 0, blend: 0, scale: 1 }
  const state = skyLightStateOf(rt)
  // A light that captures in real time, whatever the defaults, with a capture that reads a cube.
  const { part } = state.source!
  state.source = {
    ...state.source!,
    part: {
      ...part,
      light: { ...part.light, realTimeCapture: true, mobility: 'movable' },
      quality: { ...part.quality, skyLightRealTimeCapture: true },
    },
  }
  if (skyLightSource(state.source.part) !== 'realTime') throw new Error('a real-time light')
  const capture = { read: () => ready } as never
  state.capture = capture
  // The words of each `writeBuffer`, read from the bytes the queue is given.
  const writes: Float32Array[] = []
  const recording = {
    createBuffer: () => ({}),
    queue: {
      writeBuffer: (_b: unknown, _o: number, data: ArrayBuffer, at: number, bytes: number) =>
        writes.push(new Float32Array(data.slice(at, at + bytes))),
    },
  } as unknown as GPUDevice
  return { rt, main, state, capture, writes, device: recording }
}
