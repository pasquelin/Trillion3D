// A depth of field added while the scene plays holds no image: the pipelines of its plan's
// constants are started by the first image that draws it, that image and those after drawn
// without it until every one landed (`arriving` draws them again meanwhile), then with it; what
// reads it beside the image follows the same swap (`WebgpuEffects.drawsKind`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'
import { frameOf, input, loaded, recorder } from './webgpuEffects.fixture.ts'
import { gateCompiles } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'

test('a depth of field added after the first image is drawn without until its programs land, no frame held', async () => {
  const { gpu, effects, lit } = await loaded()
  const lens = effect.depthOfField({ focusDistance: 2, aperture: 2 })
  // Its kind made, as the frame entry that sees the pass loads it (`askEffectChain`).
  lit.ready([lens])
  await effects.settled()
  const gate = gateCompiles(gpu.device)
  const { encoder } = recorder(gpu)
  const frame = frameOf(gpu, 640, 360)
  assert.equal(effects.drawsKind('depthOfField'), false, 'never drawn: not drawn')
  for (let image = 0; image < 3; image++) {
    assert.equal(lit.resolve(encoder, [lens], input, frame), input, 'drawn without it')
    assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for its programs')
    assert.equal(effects.loading, true, 'the image is drawn again until they land')
    assert.equal(effects.drawsKind('depthOfField'), false, 'nothing beside it reads it')
  }
  assert.ok(gate.compiled.async > 0, 'its programs started')
  await gate.land()
  assert.equal(effects.loading, false, 'landed: nothing more to draw again for')
  assert.equal(effects.drawsKind('depthOfField'), true, 'what reads it beside the image follows')
  assert.notEqual(lit.resolve(encoder, [lens], input, frame), input, 'the image after, with it')
  assert.equal(gate.compiled.sync, 0, 'no image compiled one')
})
