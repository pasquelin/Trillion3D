import assert from 'node:assert/strict'
import { deferredLightingHarness } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { holdWebgpuFrame, imageDrawn, keepWebgpuFrame } from './hold.ts'
import { createImageDelay } from './imageDelay.ts'
import { FRAMES_NOT_DRAWN, imageCounted } from './imageCount.fixture.ts'
import { NO_RASTERS, noRefusals } from '../../materials/graph/graphRasters.ts'
import type { GuideSet } from '../../modules/guides/engine.ts'
import { createScaleControl } from '../scale/scaleControl.ts'
import { createFrameGateCore } from '../gate/gateCore.ts'
import { HOLD_SIGNATURE_VALUES, sampleWebgpuFrame } from './signature.ts'
import { createTaaFrameState, STOCHASTIC_SLOTS } from '../../post/taa/frameState.ts'
import { isFinalImage } from '../render/finalImage.ts'
import { createImageScratch } from '../backend/state/gpu.ts'
import { createWebgpuTimingState } from '../backend/state/timing.ts'
import { createImageClock } from '../../diagnostic/time/imageClock.ts'
import { createCadence } from '../../diagnostic/time/gpu/cadence.ts'
import type { createDeferredLighting } from '../../lighting/deferred/deferred.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { createKindSettings, type WebgpuEffects } from '../../modules/effects/engine.ts'
import type { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { createRootOffsets } from '../render/rootOffsets.ts'
import { taaForgettingImages } from '../../post/taa/landing.ts'
import { createWhyRecord } from '../../diagnostic/why/record.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { newHeldCensus } from '../../diagnostic/why/heldCensus.ts'
import { createWebgpuBounceState } from '../backend/state/bounce.ts'

/** No simple light: a store's own, which a test may fill. */
const noSimpleLights = () => ({ capacity: 0, count: 0 })

/** An `rt` reduced to the strict necessary read by `frameSettled`/`holdWebgpuFrame`/`keepWebgpuFrame`:
 *  every `frameSettled` condition is true there by construction. `gpu.presenter` and
 *  `gpu.displayTexture` stay absent so hold encodes no present command. */
export function settledRt() {
  const run = {
    // The world's record of why each image was drawn, no reader open: the gate stamps its causes.
    gate: createFrameGateCore(HOLD_SIGNATURE_VALUES, createWhyRecord()),
    delay: createImageDelay(),
    lost: false,
    gpuMetricsReady: true,
    cutHeld: true,
    cutPosesHeld: true,
    overBudget: false,
    coverageBudgetLimited: false,
    noOccluderHistory: false,
    deferredDrops: new Set<string>(),
    frame: FRAMES_NOT_DRAWN, // a loading's frames not drawn: the frame ahead of the images
    images: 0,
    viewFrames: FRAMES_NOT_DRAWN,
    viewImages: 0,
    frameHeld: false,
    heldEmpty: false,
    heldOn: -1,
    imageAsked: { verdict: -1, because: -1, unsettled: 0, forSlot: false },
    ...newHeldCensus(),
    imageRevision: 0,
    // Read by `sampleWebgpuFrame`, constant, so `keep()` judges two consecutive frames identical.
    cutEpoch: 1,
    pageArrayEpoch: 1,
    visible: 1,
    selectedTriangles: 3,
    submittedTriangles: 3,
    frustumRejected: 0,
    lodLevel: 0,
    gpuDrawCalls: 2,
    blendDrawCalls: 0,
    blendSubmittedTriangles: 0,
    blendFrustumRejected: 0,
  }
  // One packed page, opaque, its cluster record written: what `sampleWebgpuFrame` and the mask of
  // what a still view owes read of the layout. No surface of a resident cluster: none asks the
  // subsurface target, which a row of the pass slots reads (`wantsSubsurface`).
  const surfaces: never[] = []
  const clusters = { infoEpoch: 1, touchRevision: () => 0, surfaces: { list: () => surfaces } }
  // The main view alone, drawn, its scale the world's controller.
  const scale = createScaleControl(undefined),
    main = { scale, overrides: NO_OVERRIDES, role: VIEW_ROLE.main, index: 0 }
  const rt = {
    run,
    // The project switch of the fog spheres, on (the programs the session makes hold their
    // code); no record: the surfaces a graph rebuild reads are the census's (`followGraphRasters`).
    setup: { fogSphere: true, allPages: [] as PageRec[] },
    views: { main, active: main, persistent: [] },
    // No root: the frame entry asks no roots' pass (`askFramePipelines`).
    layout: {
      clusters,
      packedPages: [{}] as unknown[],
      blendedPageCount: 0,
      selectionRoots: [] as unknown[],
      rootIndex: { revision: 0 },
    },
    vis: {
      imprintClasses: createPresentClasses(),
      displacedClasses: createPresentClasses(),
      // No class the path tracer shades.
      pathTracedClasses: [] as number[],
      textureJobs: [] as unknown[],
      gpuHiz: undefined,
      // No displaced surface: the frame tessellates nothing (`tessellationWanted`); no record keeps
      // a program worn in place of a refused one (`keptPrograms`).
      materialTable: {
        displaced: { count: 0 },
        offsetEpoch: 0,
        dithers: false,
        keptPrograms: [],
        rereadAccepted() {},
      },
      // No graph output the rasters hold, none joined late, none refused.
      rasters: NO_RASTERS,
      rasterRebuild: undefined,
      rastersRefused: noRefusals(),
      // No root is in a light group but the default's (`channelledFor`).
      rootOffsets: createRootOffsets(),
    },
    lights: {
      // A manual exposure: the lit image asks no exposure meter (`../../post/exposure/frame.ts`).
      store: { count: 0, epoch: 1, environment: { exposure: 1 }, simple: noSimpleLights() },
      // The declared lights' buffer the lit program binds (`directLightResources`, `preparePages.ts`).
      buffer: {} as GPUBuffer,
    },
    bounce: { probes: undefined as unknown },
    capture: { capturing: false, capturePending: false },
    services: {
      bootstrapState: { ready: true },
      // No cluster owes its record.
      clustersOwed: () => false,
      residency: { busy: false, progress: async () => {} },
      // Count of cut pages still waiting for their bytes, held by the difference.
      cutPending: { count: 0 },
    },
    timing: {
      frameEncoder: undefined as unknown,
      // The world's clock of its images, and the frame's stamp every image's records carry: a world
      // that drew some before (`stampMainImage`).
      clock: createImageClock(),
      mainImage: 41,
      mainAtMs: 61_234,
      // `recordHeldFrameWork` writes the row of a held frame in the real profile, as in production: a
      // hand-built object would not have the exact width of `CPU_STEP`.
      profiler: createWebgpuTimingState().profiler,
      // No draw forced (`drawsForced`).
      forced: createCadence(),
      rowFilled: false,
      cpuSample: undefined as Record<string, unknown> | undefined,
      lastGpuPassMs: null as number | null,
      lastGpuFrameMs: null as number | null,
      lastGpuHostGapMs: null as number | null,
      lastSubmitMs: null as number | null,
    },
    texturePump: { inFlight: false },
    gpu: {
      presenter: undefined as unknown,
      displayTexture: undefined as unknown,
      displaySize: [4, 4] as [number, number],
      targetSize: [4, 4] as [number, number],
      allocatedSize: [4, 4] as [number, number],
      // Made at the display's size: an image with a display apart takes it (`renderedSize`).
      allocatedScale: 1,
      deferred: undefined as Awaited<ReturnType<typeof createDeferredLighting>> | undefined,
      effects: undefined as WebgpuEffects | undefined,
      effectsRevision: 0,
      kindSettings: createKindSettings(),
      guideRevision: 0,
      images: createImageScratch(),
    },
    // No effect chain and no guides unless a test gives them (`world.effects`, `world.guides`).
    context: {} as { effects?: EffectChain; guides?: GuideSet },
    // No transparent: the frame entry asks no share seed (`askFramePipelines`). None retired by a
    // class move either, as a session's blend state opens (`../../blend/state.ts`): a test that
    // gives it items has them drawn (`drawnBlendItems`).
    blendState: {
      blendGpu: [] as unknown[],
      retiredItems: 0,
      waterItems: [] as unknown[],
      blendIndex: { revision: 0 },
      channelled: false,
    },
    // A session without traces: a drawn frame says nothing (`traceDrawnFrame`).
    diag: { traceEnabled: false },
    // A session open: what is made off the frame checks it was not closed meanwhile
    // (`rt.signal.throwIfAborted()`, `../prepare/lateGraphs.ts`).
    signal: new AbortController().signal,
  }
  return rt as unknown as WebgpuPagesRuntime & typeof rt
}

/** `rt` given the session's own bounce state (`createWebgpuBounceState`), the host's word `asked`: the
 *  image's word (`wanted`) is then read from the host's and the module's, as the frame reads it, where
 *  the stand-in of `settledRt` names the image's word alone. */
export function sessionBounce(rt: ReturnType<typeof settledRt>, asked: boolean) {
  Object.assign(rt, { bounce: createWebgpuBounceState(asked, rt.context) })
  return rt
}

/** The image the frame entry ends on (`../render/gpuCut.ts`): the image asked submitted, so recorded (`imageDrawn`), its number moves on, the world's time it was drawn at is stamped (`WebgpuRun.drawnTime`, none without a world), the frame is kept. */
export function keptImage(rt: WebgpuPagesRuntime) {
  imageDrawn(rt)
  imageCounted(rt.run)
  const clock = rt.context.worldClock
  rt.run.drawnTime = clock ? clock[0] : Number.NaN
  keepWebgpuFrame(rt)
}

/** Two identical frames kept, each the end of a frame entry (`keptImage`): what arms the hold. */
export function armHold(rt: WebgpuPagesRuntime) {
  for (let i = 0; i < 2; i++) keptImage(rt)
}

/** A settled runtime whose view is established: the hold armed (`armHold`), then its
 *  establishment's images drawn to the final one, so the next frame that moves nothing is held.
 *  `before` sets it up ahead of the establishment. */
export function establishedRt(before: (rt: ReturnType<typeof settledRt>) => void = () => {}) {
  const { device } = deferredLightingHarness()
  const rt = settledRt()
  before(rt)
  armHold(rt)
  drawFinalImage(rt, device)
  return { rt, device, why: rt.run.gate.why! }
}

/** A settled runtime with temporal accumulation on, the hold armed by two identical frames. */
export function temporalRt() {
  const rt = settledRt()
  const frame = createTaaFrameState()
  frame.viewSeen = rt.run.gate.temporalRevision
  Object.assign(rt.gpu, {
    temporalLevel: 'max',
    targetSize: [64, 32],
    allocatedSize: [64, 32],
    displaySize: [64, 32],
    temporal: { frame },
  })
  Object.assign(rt.run, { diagnostic: 'beauty', textureConverging: false })
  armHold(rt)
  return { rt, frame }
}

/** The images a view is given to hold: those of its establishment, a cycle of the noise after its last change, and the final image. */
export const HOLD_WITHIN = 8 + STOCHASTIC_SLOTS + 1

/** The counters a held frame rewrites (`recordHeldFrameWork`), in the signature's own names. */
const COUNTERS = ['gpuDrawCalls', 'blendDrawCalls'] as const

/** The slot of the signature each of `COUNTERS` stands in, read off a sample of the signature's own function over distinct counters: the one place the layout is written stays the signature's. */
const SIGNATURE_SLOT = (() => {
  const run = Object.fromEntries(COUNTERS.map((counter, k) => [counter, 1000 + k]))
  const probe = {
    run: { gpuSelection: undefined, ...run },
    layout: { packedPages: [], clusters: { infoEpoch: 0, touchRevision: () => 0 } },
  } as unknown as Parameters<typeof sampleWebgpuFrame>[0]
  const into = new Float64Array(HOLD_SIGNATURE_VALUES)
  sampleWebgpuFrame(probe, into)
  return Object.fromEntries(
    COUNTERS.map((counter, k) => {
      const slot = into.indexOf(1000 + k)
      assert.ok(slot >= 0, `${counter} stands in the signature`)
      return [counter, slot]
    }),
  ) as Record<(typeof COUNTERS)[number], number>
})()

/**
 * The images an establishment draws once everything else is established, the last of them the final one at the canonical phase of the noise (`isFinalImage`): each is checked to be drawn,
 * lets the test encode it (`draw`, told whether it is the final one) and plays its end as the frame entry does (the image number advances, the frame is kept); the holds that follow
 * are the view's. Returns the images drawn: at most a cycle of the noise and the final image.
 */
export function drawFinalImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  draw: (final: boolean) => void = () => {},
) {
  let drawn = 0,
    final = false
  // A temporal history that followed a change is drawn on till it has forgotten the view before it (`taaForgettingImages`), then a cycle of the noise.
  const temporal = rt.gpu.temporal?.frame,
    forgetting = temporal
      ? taaForgettingImages(temporal, rt.gpu.targetSize[0], rt.gpu.displaySize[0])
      : 0
  while (!final) {
    assert.ok(
      drawn <= forgetting + STOCHASTIC_SLOTS,
      'the final image comes within the history’s forgetting and a cycle of the noise',
    )
    assert.equal(
      holdWebgpuFrame(rt, device),
      false,
      'established: the image is drawn before the hold',
    )
    assert.equal(rt.run.frameHeld, false)
    // The image draws what the frames before it drew (a held frame wrote its own counters, which the signature would read as another image).
    const { sample } = rt.run.gate.hold
    for (const counter of COUNTERS) rt.run[counter] = sample[SIGNATURE_SLOT[counter]]
    final = isFinalImage(rt.run)
    draw(final)
    keptImage(rt)
    drawn++
  }
  return drawn
}
