// What the lit programs last bound of the light profiles (`lightProfileResources`) is forgotten with the atlas
// (`releaseLightProfiles`): kept for the session, it held the retired atlas's view past the module's stop.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { lightProfileResources, releaseLightProfiles } from './frame.ts'

test('the atlas let go, the view the programs last bound is let go with it', async () => {
  // A device for the rect lights' pictures, which no light names: their stand-in is bound.
  installGpuGlobals()
  const { device } = fakeDevice()
  let view: object | undefined = {}
  const seen = new WeakRef(view)
  const rt = {
    context: {},
    gpu: { device },
    lights: {
      store: { profiled: 1, sourceTextured: 0 },
      lightProfile: {
        atlas: { view, sampler: {}, destroy: () => {} },
        reads: new AbortController(),
      },
    },
  } as unknown as WebgpuPagesRuntime
  view = undefined
  assert.equal(lightProfileResources(rt)?.view, seen.deref())
  releaseLightProfiles(rt)
  assert.equal(await collectUntil(() => !seen.deref()), true, 'nothing holds the view')
  assert.ok(rt.lights, 'the session stands')
})
