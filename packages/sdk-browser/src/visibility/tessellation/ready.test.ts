// The image's word on the tessellation (`./ready.ts`): before the session's first image the set of
// programs the image binds of it is asked — the frames wait for it — and the word is on, so the
// first image tessellates; off where the image may not tessellate; a frame's entry that followed it
// has the displacement's ask work none of it out again. Its swap after the first image is
// `../../modules/displacement/displacementSwap.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { NO_RASTERS } from '../../materials/graph/graphRasters.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { loadDisplacementCode } from '../../modules/displacement/kit.fixture.ts'
import { followTessellationReady } from './ready.ts'
import { tessellationWanted } from './wanted.ts'

installGpuGlobals()
// The displacement's code loaded, as its family loads it: it lends the renderer the tessellation.
const { passSlot } = await loadDisplacementCode()

test('before the first image the set is asked, the frames waiting for it, and the word is on; off where nothing is displaced', () => {
  const { device } = fakeDevice()
  // A session whose scene holds a displaced surface, the velocity stage drawn, no map of the
  // shadows nor class set yet.
  const rt = {
    context: {},
    setup: {},
    vis: {
      rasters: NO_RASTERS,
      materialTable: { displaced: { count: 1 } },
      displacedClasses: createPresentClasses(),
    },
    gpu: { temporal: {} },
    lights: {},
    run: { gate: { resourcesChanged() {} } },
  } as unknown as WebgpuPagesRuntime
  followTessellationReady(rt, device)
  assert.equal(pipelinesCompiling(device), true, 'asked: the frames wait for the set')
  assert.equal(tessellationWanted(rt), true, 'the word on: the first image tessellates')
  rt.vis.materialTable.displaced.count = 0
  followTessellationReady(rt, device)
  assert.equal(tessellationWanted(rt), false, 'nothing displaced: off')
})

test('the displacement’s ask works the word out no second time where the frame’s entry followed it, and follows it where none did since', () => {
  const { device } = fakeDevice()
  // Each working out of the word reads the session's plane switch once (`fillPrograms`).
  let worked = 0
  const rt = {
    context: {},
    setup: {
      get clipping() {
        worked++
        return false
      },
    },
    vis: {
      rasters: NO_RASTERS,
      materialTable: { displaced: { count: 1 } },
      displacedClasses: createPresentClasses(),
    },
    gpu: { temporal: {} },
    lights: {},
    run: { gate: { resourcesChanged() {} } },
  } as unknown as WebgpuPagesRuntime
  // A frame's entry: the word followed, then the pass slots ask.
  followTessellationReady(rt, device)
  assert.equal(worked, 1, 'the entry works the word out')
  passSlot.ask!(rt, device)
  assert.equal(worked, 1, 'the slot’s ask finds it followed: none worked out again')
  // The preparation's end, no entry since: the ask follows the word.
  passSlot.ask!(rt, device)
  assert.equal(worked, 2, 'no entry followed it since: the ask works it out')
})
