// The option off: no device asked for, no driver loaded, and to the worker the words of a world whose
// engine knows no debris.
import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../../session/host/families.ts'
import { debrisWorld, floor, pebble } from './debrisWorld.fixture.ts'

/** What a world on `options` sends its worker for a ball that falls, and what it asked its engine. */
async function told(options: Parameters<typeof debrisWorld>[0]) {
  const world = await debrisWorld(options)
  try {
    world.scene.add(floor(), pebble(3))
    await world.frames(5)
    const words = world.workers[0].words.flatMap((sent) => [...sent])
    return { words, log: world.log, asked: world.drawn.asked, counts: world.fake.counts }
  } finally {
    world.restore()
  }
}

test('without the option, or with it false, decorative bodies go to the worker and nothing else is done', async () => {
  const without = await told({}),
    off = await told({ gpuDebris: false })
  assert.deepEqual(without.log, ['add 0', 'add 1'])
  assert.deepEqual(off.words, without.words)
  for (const { asked, counts } of [without, off]) {
    assert.equal(asked, 0, 'the engine is asked for nothing')
    assert.equal(counts.writes + counts.dispatches, 0)
  }
  assert.equal(families.debris.get(), undefined, 'no byte of the driver is loaded')
})

test('a word on GPU debris that is no boolean is refused', async () => {
  await assert.rejects(debrisWorld({ gpuDebris: 1 as never }), /gpuDebris must be true or false/)
})
