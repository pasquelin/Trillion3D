// The blend programs checked against the items they draw at a frame's entry (`followBlendWorld`) once
// a glass's rows took a graph (`followBlendGraphs`): the coverage, which reads every item's program,
// is checked only where no cheap answer stands — a build in flight, a feedback variant aside, a build
// refused at this plan for the variant the world asks —, so a refused build costs no image anything;
// and a glass marked again after a refusal is built again, the world's variant unchanged.
import '../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { tinted } from '../materials/graph/tinted.fixture.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { blendWorldLanding, followBlendGraphs, followBlendWorld } from './growth.ts'

/** A runtime holding one glass wearing a graph, its blend programs in place made for the variant the
 *  world asks yet holding no graph, every build of them refused as a device refuses it (a kit's
 *  context, read each time): `reads` counts the reads of its items, what the coverage walks. */
function glassRuntime() {
  installGpuGlobals()
  const { device } = fakeDevice()
  const glass = G.standardSurface({ transparent: true, opacity: 0.5, graph: tinted() })
  const items = [{ surface: glass, transmissive: false }]
  const refused: string[] = []
  let reads = 0
  const rt = {
    context: {
      shadowVirtualEnable: false,
      translucentObjectShadows: false,
      sortedTranslucentPixels: false,
    },
    gpu: { device },
    vis: {
      blendPipelines: { world: { exclusion: false, objectShadow: false, oit: false }, graphs: [] },
    },
    blendState: {
      planPass: 3,
      get blendGpu() {
        reads++
        return items
      },
      waterItems: [],
      waterRanks: [],
    },
    run: { frame: 1, gate: { resourcesChanged() {} } },
    diag: { diagnosticFailure: (phase: string) => void refused.push(phase) },
  } as unknown as WebgpuPagesRuntime
  const reset = () => void (reads = 0)
  return { rt, device, glass, refused, reads: () => reads, reset }
}

test('a glass marked while a feedback variant is aside: its coverage is not walked at the frame’s entry', () => {
  const { rt, device, glass, reads, reset } = glassRuntime()
  followBlendGraphs(rt, new Set([glass]))
  rt.vis.feedbackAside = {} as never
  reset()
  for (let entry = 0; entry < 10; entry++) followBlendWorld(rt, device)
  assert.equal(reads(), 0, 'no item read while the variant is aside')
})

test('a build refused over a glass’s graph costs no image; the glass marked again, or the plan moved, builds them again', async () => {
  const { rt, device, glass, refused, reads, reset } = glassRuntime()
  followBlendGraphs(rt, new Set([glass]))
  await blendWorldLanding(rt)
  assert.deepEqual(
    refused,
    ['forward-material-pipeline-failed'],
    'the build over the glass refused',
  )
  reset()
  for (let entry = 0; entry < 10; entry++) followBlendWorld(rt, device)
  assert.equal(reads(), 0, 'refused at this plan and variant: no item read at the frames’ entries')
  assert.equal(blendWorldLanding(rt), undefined, 'nor built again')
  // Its rows took new values again: the refusal, made for the world's variant, is no answer.
  followBlendGraphs(rt, new Set([glass]))
  const again = blendWorldLanding(rt)
  assert.ok(again, 'the glass marked again: built again, the variant unchanged')
  await again
  assert.equal(refused.length, 2)
  rt.blendState.planPass = 4
  const moved = blendWorldLanding(rt)
  assert.ok(moved, 'the plan moved: built again')
  await moved
  assert.equal(refused.length, 3)
})
