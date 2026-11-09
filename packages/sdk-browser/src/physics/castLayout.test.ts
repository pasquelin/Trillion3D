// Scene queries read at the words the page writes them (`CAST_WORDS` each): a module built from an
// older layout read 16 where the page writes 19, wrote past its buffer over the swept sphere a
// character holds — the next sweep trapped and the worker never stepped again (#1286) — and
// answered every query of a batch after the first at another's words. The page now refuses such a
// module by its layout digest (`joltModule.ts`, `layoutDigest.ts`); these hold the rebuilt one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { channelWords, resolveCollision } from '../../../sdk-core/src/physics/collisionChannels.ts'
import { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import { CAST_AT, CAST_WORDS, HIT_AT } from '../../../sdk-core/src/physics/layout.ts'
import { standCharacter, startModule } from './module.fixture.ts'
import { writeCast } from './raycast.ts'
import { body } from './records.fixture.ts'

test('a sphere swept every frame past a character keeps the module whole', async () => {
  const jolt = await startModule()
  const writer = new CommandWriter()
  writer.add({ ...body(1, 0, 1, 0.5), position: [0, 1, -4] })
  standCharacter(jolt, writer.take(), [0, 0, 0])
  const query = new Uint32Array(CAST_WORDS)
  writeCast(query, [0, 1, 2], [0, 0, -1], 10, 0xffffffff, { type: 'sphere', radius: 0.2 })
  query.set(channelWords(resolveCollision({ objectType: 'camera' }, 'BlockAll')), CAST_AT.channel)
  for (let frame = 0; frame < 60; frame++) {
    assert.equal(jolt.cast(query)[HIT_AT.body], 64, `frame ${frame}: the character's capsule`)
    jolt.step(null, 1 / 60)
  }
})

test('two queries in one cast message are answered at their own words', async () => {
  const jolt = await startModule()
  const writer = new CommandWriter()
  writer.add(body(0, 0, -50, 50))
  jolt.step(writer.take(), 1 / 60)
  const words = new Uint32Array(2 * CAST_WORDS)
  for (let i = 0; i < 2; i++) {
    const query = words.subarray(i * CAST_WORDS, (i + 1) * CAST_WORDS)
    writeCast(query, [i, 10, 0], [0, -1, 0], 20, 0xffffffff)
    query.set(
      channelWords(resolveCollision({ objectType: 'visibility' }, 'BlockAll')),
      CAST_AT.channel,
    )
  }
  const hits = jolt.cast(words)
  assert.deepEqual([hits[0], hits[8]], [0, 0], 'both meet the floor')
})
