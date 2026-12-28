// A session whose blended layers mark their shadow pages (`layerMarksPass.ts`), over a kit device and an encoder that records its passes.
import { recordedPasses } from '../../../../blend/recordedPasses.fixture.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { noteFirstImage, pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { landShadows } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { markingView, oneBinFrame, recordingMarking } from '../markingRecorder.fixture.ts'
import { ASKED } from '../markedMaps.fixture.ts'
import type { PagedShadowMarkingFrame } from '../markingPass.ts'
import { encodeLayerMarks } from './layerMarksPass.ts'
import { createPresentClasses } from '../../../../gpu/core/presentClasses.ts'
import { startLayerMarks } from './layerMarksStage.ts'

const FLAT_VIEW = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)

/** A session of a lit view with two blended layers drawn by the main view, `more` laid over its lights, its blend state and its context. */
export function session({ lights = {}, blend = {}, context = {}, frame = {}, quality = 0 } = {}) {
  const { device, res, marking, fake } = recordingMarking()
  // The group of the items names a whole scene's resources: the runtime below holds none.
  const groups: GPUBindGroupDescriptor[] = []
  device.createBindGroup = ((d: GPUBindGroupDescriptor) => (groups.push(d), d)) as never
  const { passes, encoder } = recordedPasses()
  const steps = { apart: () => encoder } as unknown as ComputeRun
  const viewKey = {},
    landed: number[] = []
  const rt = {
    context,
    setup: { translucentShadow: { quality, localShadows: false } },
    gpu: { device, targetSize: [64, 32], allocatedSize: [72, 40], viewKey },
    capture: { capturing: false },
    run: {
      frame: 5,
      gpuDrawCalls: 0,
      // A flat view one unit wide each side of the origin.
      gate: { resourcesChanged: () => void landed.push(1), cam: { viewProjection: FLAT_VIEW } },
    },
    views: { mainImages: 1, active: { overrides: { lighting: true } } },
    lights: {
      store: { unlit: false, shadowedSuns: 1, shadowedLocals: 0 },
      pagedShadow: { res },
      buffer: {},
      ...lights,
    },
    vis: {
      drawnClasses: createPresentClasses(),
      materialTable: { viewFor() {} },
      graphFrame: { bufferOn() {} },
      blendPipelines: {
        translucentShadow: {},
        layerMarks: { graphs: [], translucentShadow: ASKED },
      },
    },
    blendState: {
      preparedFrame: 5,
      waterItems: [],
      blendGpu: [{}, {}],
      runCount: 2,
      argsBuffer: {},
      slotPipelines: [0, 1],
      planRegion: { args: 0 },
      maxPlanEntries: 4,
      viewGroups: new WeakMap([
        [viewKey, { identity: { slot: 0 }, sharedGroups: [], filteredGroups: [] }],
      ]),
      slotOwns: [0, 1],
      ownSeeds: [0, 1],
      seeds: [0, 1],
      drawsPacked: new Uint32Array(8),
      frameViews: [{ exclude: 1 << 5, require: 0 }],
      ...blend,
    },
  } as unknown as WebgpuPagesRuntime
  landShadows(rt.lights)
  const view = {
    ...markingView(64, (label) => ({ label }) as GPUBuffer),
    depth: { label: 'depth' },
    view: { label: 'view' },
  }
  const image = {
    ...oneBinFrame(),
    settings: PAGED_SHADOW_DEFAULT_SHADOWS,
    view,
    ...frame,
  } as unknown as PagedShadowMarkingFrame
  const draw = () => encodeLayerMarks(rt, device, steps, res, marking, image)
  return { rt, device, res, marking, fake, passes, groups, draw, view, landed, image }
}
/** The same once its programs landed, its first image shown. */
export async function ready(more?: Parameters<typeof session>[0]) {
  const made = session(more)
  startLayerMarks(made.rt)
  await pipelinesSettled(made.device)
  noteFirstImage(made.device)
  return made
}
