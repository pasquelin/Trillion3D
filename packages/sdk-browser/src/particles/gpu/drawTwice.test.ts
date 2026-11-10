// A pool drawn twice in one image — the translucency's draw, then the layers' own alpha holdout —
// reads each draw's own words, the queue writing both before the image runs; and the draw's
// per-image calls allocate nothing: one sight of a pool's clip, the asks of its looks hoisted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { getHeapStatistics, setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { ParticleEmitter } from '../../../../sdk-core/src/fluids/emitter.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { DRAW, poolClip } from '../drawWords.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** Smoke stepped on the fake device, its draw's and its holdout's programs landed. */
async function smoke() {
  const gpu = fakeDevice()
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const { pool } = new ParticleEmitter({ capacity: 8, rate: 60, blend: 'premultiplied' })
  const view = {} as GPUTextureView
  const draw = (size: number[], holdout?: GPUTextureView) =>
    particles.draw([pool], {
      ...{ encoder: gpu.device.createCommandEncoder(), target: view, depth: view, size },
      ...{ viewProj: IDENTITY, world: IDENTITY, eye: [0, 0, 1], holdout },
    })
  for (let i = 0; i < 4; i++, await tick()) {
    pool.advance(1 / 60)
    particles.run([pool], gpu.device.createCommandEncoder())
    particles.askHoldout([pool])
    draw([8, 8])
  }
  return { gpu, particles, pool, draw, view }
}

test('WebGPU: a pool drawn twice in one image reads each draw’s own words', async () => {
  const { gpu, draw, view } = await smoke()
  const from = gpu.writes.length
  assert.equal(draw([8, 8]), 1, 'the translucency’s draw')
  assert.equal(draw([16, 16], view), 1, 'the holdout’s, the image drawn larger')
  const writes = gpu.writes.slice(from).filter(({ buffer }) => buffer.label.endsWith(' draw'))
  const drawn = writes.map((write) => {
    const words = new Float32Array(writtenBytes(write).slice().buffer)
    return [write.offset, words[DRAW.at.drawn]]
  })
  assert.equal(drawn.length, 2)
  assert.notEqual(drawn[0][0], drawn[1][0], 'two slots')
  assert.deepEqual(
    drawn.map(([, width]) => width),
    [8, 16],
  )
  // Each draw binds its own slot.
  const offsets = gpu.passes
    .slice(-2)
    .flatMap(({ commands }) =>
      commands.flatMap(([name, args]) =>
        name === 'setBindGroup' && args[0] === 0 ? [(args[2] as number[])[0]] : [],
      ),
    )
  assert.deepEqual(
    offsets,
    drawn.map(([offset]) => offset),
  )
})

test('a pool’s clip is written into one sight, whichever pool', () => {
  const [a, b] = [1, 2].map((x) => new ParticleEmitter({ capacity: 8, origin: [x, 0, 0] }).pool)
  assert.equal(poolClip(a, IDENTITY), poolClip(b, IDENTITY))
})

/** The fewest bytes the heap took over `calls` calls of `run`, after a collection, in five rounds:
 *  its code warmed to the optimizing tier first, what a compile takes is no call's. */
function allocated(run: () => void, calls: number) {
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  let least = Infinity
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < 20_000; i++) run()
    gc()
    const before = getHeapStatistics().used_heap_size
    for (let i = 0; i < calls; i++) run()
    least = Math.min(least, getHeapStatistics().used_heap_size - before)
  }
  return least
}

test('WebGPU: asking a frame’s pipelines of the pools’ looks allocates nothing', async () => {
  const { particles, pool } = await smoke()
  const pools = [pool, pool, pool]
  for (const ask of [particles.askRouted, particles.askHoldout]) {
    const bytes = allocated(() => ask(pools), 10000)
    assert.ok(bytes < 50_000, `${bytes} bytes over ten thousand asks`)
  }
})
