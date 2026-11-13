// The modules a session's handle makes that hold a material's program are counted on their device
// while they live (`programModulesLive`): the count an edit's proof reads; a module of the engine's
// own text is not counted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { GRAPH_VALUES_DECL } from '../../materials/graph/valuesStruct.ts'
import { claimGpuDevice } from './deviceOwners.ts'
import { programModulesLive } from './programModules.ts'

test("a module that holds a material's program is counted while it lives; the engine's own is not", async () => {
  const { device } = fakeDevice()
  const claim = claimGpuDevice(device, {
    error() {},
    closedError() {},
    unownedError() {},
    lost() {},
  })
  const live = [claim.device.createShaderModule({ code: `${GRAPH_VALUES_DECL}{x:f32,}` })]
  claim.device.createShaderModule({ code: 'fn engine()->f32{return 1.0;}' })
  assert.equal(programModulesLive(device), 1)
  const gone = new WeakRef(live[0])
  live.length = 0
  assert.ok(await collectUntil(() => !gone.deref() && programModulesLive(device) === 0, 20, 20))
})
