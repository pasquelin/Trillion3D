// The kinds of the chain's passes that draw are asked at prepare, the first image waiting for them
// (`askEffectChain`, held): it is drawn whole, never without its bloom and then again. Asked by a frame
// entry — a pass the world added since —, they are started, no frame held (`MadeKinds.ask`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createKinds } from './effectKinds.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { landUntil } from '../../lighting/deferred/swapIn.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'

const fail = (error: unknown) => assert.fail(String(error))
const passes = new EffectChain().add(effect.bloom()).add(effect.motionBlur()).passes

test('the chain’s kinds asked at prepare hold the frames until each and its own programs arrived', async () => {
  const gpu = gatedDevice()
  const kinds = createKinds(gpu.device, fail)
  kinds.ask(passes, true)
  assert.equal(pipelinesCompiling(gpu.device), true, 'the first image waits for them')
  await landUntil(gpu.land, () => !pipelinesCompiling(gpu.device), 50)
  assert.equal(pipelinesCompiling(gpu.device), false)
  assert.equal(kinds.loading, false, 'every kind arrived whole once the frames are let go')
  kinds.dispose()
})

test('the chain’s kinds asked by a frame entry are started, no frame held', async () => {
  const gpu = gatedDevice()
  const kinds = createKinds(gpu.device, fail)
  kinds.ask(passes, false)
  assert.equal(kinds.loading, true, 'they load')
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for them')
  await landUntil(gpu.land, () => !kinds.loading, 50)
  kinds.dispose()
})
