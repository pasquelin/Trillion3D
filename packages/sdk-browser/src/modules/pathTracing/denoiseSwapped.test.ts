// The path tracer accumulates: while a program of its own compiles after the session's first image,
// no frame is held — its samples are shown undenoised while the denoiser compiles, the normal
// lighting draws while its trace or shade does, no sample traced —, a page's read waits for it, and
// its landing draws a view at rest again, whose next image goes on with it (`planOf`, `listSwapped`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { PATH_TRACING_RULES } from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { denoisePipelinesOf } from './denoisePipelines.ts'
import type { SettledImage } from './frameRun.ts'
import { planOf } from './frameShown.ts'
import { stateOn } from './frameState.ts'

test("the path tracer's denoiser compiling holds no frame: the samples shown undenoised, a page's read waits for it, its landing draws the view again", async () => {
  installGpuGlobals()
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const rt = {
    context: { pathTracing: true },
    gpu: { viewKey: {} },
    lights: { store: { epoch: 1 } },
    run: { gate: { revisions: { scene: 1 } } },
  } as unknown as WebgpuPagesRuntime
  const settings = resolveSettings(PATH_TRACING_RULES, {
    pathTracing: true,
    pathTracingDenoiser: true,
  })
  const image = { state: stateOn(rt, device), settings, size: [8, 8] } as unknown as SettledImage
  const plan = planOf(device, gate, image)
  assert.equal(plan.denoiser, undefined, 'compiling: the sample planned undenoised')
  assert.equal(plan.planned.pathTracingDenoiser, false)
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(swapsSettled(device), "a page's read waits for it")
  planOf(device, gate, image)
  assert.equal(
    pipelinesCompiling(device),
    false,
    'asked again by the next image: still no frame held',
  )
  const { all } = denoisePipelinesOf(device)
  for (let tries = 0; tries < 5 && !all.every((stage) => stage.ready); tries++) await land()
  await land()
  assert.ok(
    all.every((stage) => stage.ready),
    'the denoiser landed',
  )
  assert.ok(told.length > 0, 'its landing draws the view again')
  assert.ok(
    told.every((cause) => cause === CAUSE.programLanded),
    'told as programs landed',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})
