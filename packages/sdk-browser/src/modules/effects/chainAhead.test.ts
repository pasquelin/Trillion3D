// The kinds of the chain's passes that draw are asked at prepare, the first image waiting for them
// (`askEffectChain`, held): it is drawn whole, never without its bloom and then again. A kind no image
// waits for (`KindRules.ahead`: the motion blur) is no held ask's: the unheld ask that ends prepare
// starts it, swapped in — no frame waits for it, a page's read does (#1677). Asked by a frame entry —
// a pass the world added since —, they are started, no frame held (`MadeKinds.ask`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createKinds } from './effectKinds.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { landCompiled, landUntil } from '../../lighting/deferred/swapIn.fixture.ts'
import { pipelinesCompiling, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'

const fail = (error: unknown) => assert.fail(String(error))
const passes = new EffectChain().add(effect.bloom()).add(effect.motionBlur()).passes

test('the chain’s kinds asked at prepare hold the frames until each and its own programs arrived, the motion blur’s aside', async () => {
  const gpu = gatedDevice()
  const kinds = createKinds(gpu.device, fail)
  kinds.ask(passes, true)
  assert.equal(pipelinesCompiling(gpu.device), true, 'the first image waits for them')
  await landCompiled(gpu.land, gpu.device, 50)
  assert.equal(pipelinesCompiling(gpu.device), false)
  assert.equal(
    kinds.loading,
    false,
    'every kind asked held arrived whole once the frames are let go',
  )
  assert.deepEqual(
    [!!kinds.made.bloom, !!kinds.made.motionBlur],
    [true, false],
    'the bloom made for the first image, the motion blur not asked by it',
  )
  // Prepare's last ask, unheld, once the first image's programs landed (`finishPreparation`).
  kinds.ask(passes, false)
  assert.equal(kinds.loading, true, 'the motion blur loads')
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for it')
  assert.ok(swapsSettled(gpu.device), 'a page’s read waits for it')
  await landUntil(gpu.land, () => !kinds.loading, 50)
  assert.equal(!!kinds.made.motionBlur, true, 'it joins once landed')
  assert.equal(swapsSettled(gpu.device), undefined, 'nothing left for a read to wait for')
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
