// The renderer's particles given back while an image that names them is still open — one the paced
// loop holds for its display window, which the particles module's stop may meet
// (`releaseParticles`): every buffer they hold, the count words, the readback that image took, the
// steps' words, the empty word, each pool's draw words, is retired with that image, destroyed only
// once it is submitted. The fake device records each destroy but refuses no submit that names a
// destroyed buffer: what is proved is that none is destroyed while the open image may name it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ParticleEmitter } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import {
  commitSubmitted,
  destroyRetired,
  openEncoder,
  submitCommands,
} from '../../../gpu/core/frameRetire.ts'
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { releaseParticles } from './webgpuParticleFrame.ts'

test('a release meeting an open image retires every buffer of the particles with it', async () => {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const pools = [0, 1].map((seed) => new ParticleEmitter({ capacity: 64, rate: 60, seed }).pool)
  pools[0]!.counted = true
  const step = (encoder: GPUCommandEncoder) => {
    for (const pool of pools) pool.advance(1 / 60)
    return particles.run(pools, encoder)
  }
  for (let i = 0; i < 4; i++, await tick()) step(gpu.device.createCommandEncoder())
  // The image held open: its pools stepped, their counts copied into a readback it took.
  const held = openEncoder(gpu.device, () => gpu.device.createCommandEncoder())
  assert.ok(step(held) > 0, 'the held image steps the pools')
  const own = gpu.buffers.filter(
    (buffer) => buffer.label?.startsWith(PARTICLES_PASS) && !gpu.destroyed.includes(buffer),
  )
  const labels = new Set(own.map(({ label }) => label!.slice(PARTICLES_PASS.length + 1)))
  for (const label of ['counts', 'steps', 'empty', 'draw'])
    assert.ok(labels.has(label), `${label}: made, and named by the held image`)
  assert.equal(releaseParticles({ particles }), true, 'a renderer given back')
  destroyRetired(gpu.device)
  assert.deepEqual(
    own.filter((buffer) => gpu.destroyed.includes(buffer)).map(({ label }) => label),
    [],
    'none destroyed while the held image may name it',
  )
  assert.ok(submitCommands(gpu.device, held), 'the held image sent')
  commitSubmitted(held)
  destroyRetired(gpu.device, held)
  assert.deepEqual(
    own.filter((buffer) => !gpu.destroyed.includes(buffer)).map(({ label }) => label),
    [],
    'every one destroyed once it is submitted',
  )
})
