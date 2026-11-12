// Page of the water-cost measure (`bench/dawn/costs/waterCost.ts`), run only when
// invoked: no engine optimisation, no pass timing reconstruction.
import type { EngineDiagnostic } from '../../../packages/sdk-browser/src/diagnostic/events/types.ts'
import type { EngineFactory } from '../../../packages/sdk-browser/src/session/engine/factory.ts'
import { summarize } from '../../../packages/sdk-core/src/diagnostic/frameStatistics.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { engine, releaseScene } from '../../kit/device/sharedSceneProof.ts'
import { BACKGROUND, WATER_ATTACHMENT_BYTES } from './waterPassCases.ts'
import {
  DISTORTION_APPLY_PASS,
  DISTORTION_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import {
  SIZE,
  waterCostScene,
  waterCostCamera,
  poseWaterCost,
  projectedFraction,
  tileHalfWidthPixels,
} from './waterCostScene.ts'

export interface WaterCostOptions {
  fraction: number
  enabled: boolean
  moving: boolean
  frames: number
  warmup: number
}

export async function run(factory: EngineFactory, options: WaterCostOptions) {
  // The engine's own device, holding the timestamps and the transparents' targets; the kit refuses
  // a device lacking the limit.
  const gpu = await openGpuDevice(['timestamp-query'], {
    maxColorAttachmentBytesPerSample: WATER_ATTACHMENT_BYTES,
  }).catch((error: Error) => ({ unavailable: error.message }))
  if (!gpu) return { unavailable: 'no WebGPU adapter' }
  if ('unavailable' in gpu) return gpu
  if (!gpu.device.features.has('timestamp-query')) {
    gpu.device.destroy()
    return { unavailable: 'timestamp-query unavailable' }
  }
  const { adapter, device, errors } = gpu
  const scene = waterCostScene(options.fraction, options.enabled)
  const diagnostics: EngineDiagnostic[] = []
  const { backend, canvas } = engine(
    scene,
    device,
    (e) => {
      if (/failed|unavailable|status|lost|refused/.test(e.phase)) diagnostics.push(e)
    },
    {
      viewport: [...SIZE],
      pixelRatio: () => 1,
      pixelError: 0,
      stageProfile: true,
      clearColor: BACKGROUND,
      temporalAntialiasing: false,
    },
    factory,
  )
  const camera = waterCostCamera()
  const observedPassNames = new Set<string>()
  const samples: { frame: number; submittedMs: number; hostGapMs: number | null }[] = []
  let waterPassMismatches = 0,
    invalidSamples = 0
  let lastSample = -1,
    held = 0,
    minCoverage = 1,
    maxCoverage = 0
  try {
    await backend.prepare()
    for (let frame = 0; frame < options.warmup + options.frames; frame++) {
      await animationFrame()
      const offset = poseWaterCost(camera, frame, options.moving)
      // The clear colour alternated by one unit of blue: each image is drawn, never the one held,
      // with the camera where its row poses it — the resources revision alone moves, the colour
      // held asking no image. No pixel shows it: the ground covers the view. Applied equally to
      // both camera regimes and both water states.
      backend.setClearColor(frame & 1 ? BACKGROUND ^ 1 : BACKGROUND)
      backend.render(camera)
      backend.cpuFrameEnd()
      // Like the existing anisotropy cost fixture, serialize frames, but skip image readback.
      // This host wait is outside the engine's timestamp spans; no wall-clock GPU estimate.
      await backend.flush({ image: false })
      const metrics = backend.metrics()
      const sample = metrics.gpuPassMs
      const fresh = sample && sample.frame !== lastSample
      if (sample) lastSample = sample.frame
      if (frame < options.warmup) continue
      held += Number(metrics.frameHeld === true)
      const coverage = options.enabled ? projectedFraction(options.fraction, offset) : 0
      minCoverage = Math.min(minCoverage, coverage)
      maxCoverage = Math.max(maxCoverage, coverage)
      if (fresh) {
        for (const pass of sample.passes) observedPassNames.add(pass.name)
        if (
          sample.error ||
          typeof metrics.gpuFrameMs !== 'number' ||
          typeof metrics.gpuHostGapMs !== 'number'
        )
          invalidSamples++
        const accumulated = sample.passes.some((p) => p.name === DISTORTION_PASS)
        const applied = sample.passes.some((p) => p.name === DISTORTION_APPLY_PASS)
        if (options.enabled ? !accumulated || !applied : accumulated || applied)
          waterPassMismatches++
      }
      if (
        fresh &&
        !sample.error &&
        typeof metrics.gpuFrameMs === 'number' &&
        typeof metrics.gpuHostGapMs === 'number'
      )
        samples.push({
          frame: sample.frame,
          submittedMs: metrics.gpuFrameMs,
          hostGapMs: metrics.gpuHostGapMs ?? null,
        })
    }
    return {
      options,
      requestedSize: SIZE,
      size: [canvas.width, canvas.height],
      dpr: devicePixelRatio,
      pixelError: 0,
      temporalAntialiasing: false,
      adapter: {
        vendor: adapter.info.vendor,
        architecture: adapter.info.architecture,
        device: adapter.info.device,
        description: adapter.info.description,
      },
      browser: navigator.userAgent,
      colorAttachmentBytesPerSample: {
        adapter: adapter.limits.maxColorAttachmentBytesPerSample,
        device: device.limits.maxColorAttachmentBytesPerSample,
      },
      held,
      samples,
      waterPassMismatches,
      observedPassNames: [...observedPassNames],
      invalidSamples,
      gpuFrameMs: summarize(samples.map((s) => s.submittedMs)),
      gpuEnvelopeMs: summarize(
        samples.flatMap((s) => (s.hostGapMs === null ? [] : [s.submittedMs + s.hostGapMs])),
      ),
      gpuHostGapMs: summarize(samples.flatMap((s) => (s.hostGapMs === null ? [] : [s.hostGapMs]))),
      declaredFraction: options.enabled ? options.fraction : 0,
      projectedFraction: { min: minCoverage, max: maxCoverage },
      tileProjectedSize: [
        2 * tileHalfWidthPixels(options.fraction),
        SIZE[1] * Math.sqrt(options.fraction),
      ],
      rasterCoverage: null,
      errors,
      diagnostics,
      transparentDrawCalls: backend.metrics().transparentDrawCalls,
    }
  } finally {
    await backend.dispose()
    canvas.remove()
    releaseScene(scene)
    await device.queue.onSubmittedWorkDone()
    device.destroy()
  }
}
