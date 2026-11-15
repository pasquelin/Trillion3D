// No stop, steal, hold or seek steps the wave: each source runs through a gain of its own, eased in
// from inside its buffer and out over a few milliseconds before it stops, as the reference fades a
// voice it stops over 512 frames; a voice's nodes are let go once its last source ended.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { seconds, type FakeContext, type FakeNode, type FakeSource } from './fakeAudio.fixture.ts'

type Param = {
  value: number
  calls: { kind: string; value: number; at: number; seconds?: number }[]
}
type Gain = FakeNode & { gain: Param }

const sourcesOf = (context: FakeContext, sound: Sound) =>
  context.sources.filter((source) => source.buffer === sound.buffer)
/** The gain a source runs through, between it and its voice's fader. */
const edgeOf = (source: FakeSource) => [...source.outputs][0] as Gain
const faderOf = (sound: Sound) =>
  (sound._voice as unknown as { fader: { node: FakeNode } }).fader.node

/** Asserts `source` was eased out from `now` and stopped a few milliseconds later. */
function easedOut(source: FakeSource, now: number, what: string) {
  assert.deepEqual(
    edgeOf(source).gain.calls.at(-1),
    { kind: 'target', value: 0, at: now, seconds: 0.003 },
    what,
  )
  assert.equal(source.stopAt, now + 0.012, `${what}: stopped once silent`)
}

async function playing(...sounds: Sound[]) {
  const world = audioWorld()
  for (const sound of sounds) world.add(sound)
  await world.settled()
  const context = await pageContext()
  return { world, context, start: context.currentTime }
}

test('a source runs through a gain of its own into the fader; from its start it is not eased in', async () => {
  const sound = object.sound(seconds(4), { loop: true })
  const { context } = await playing(sound)
  const [source] = sourcesOf(context, sound)
  const edge = edgeOf(source)
  assert.ok(edge.outputs.has(faderOf(sound)), 'source → its gain → the fader')
  assert.equal(edge.gain.value, 1)
  assert.deepEqual(edge.gain.calls, [], 'a start from the first sample is the sound’s own')
})

test('a stop eases the source out and lets the voice go once it ended', async () => {
  const sound = object.sound(seconds(4), { loop: true })
  const { context, start } = await playing(sound)
  const fader = faderOf(sound)
  const [source] = sourcesOf(context, sound)
  const edge = edgeOf(source)
  context.currentTime = start + 1
  sound.stop()
  easedOut(source, start + 1, 'stopped')
  assert.ok(fader.outputs.size > 0, 'heard through its fade out')
  context.endStopped()
  assert.equal(fader.outputs.size, 0, 'its nodes let go once its source ended')
  assert.equal(source.outputs.size + edge.outputs.size, 0)
})

test('a pause eases out, a resume eases in from where it stood, a seek crosses from one to the other', async () => {
  const sound = object.sound(seconds(4), { loop: true })
  const { context, start } = await playing(sound)
  context.currentTime = start + 1
  sound.paused = true
  const [first] = sourcesOf(context, sound)
  easedOut(first, start + 1, 'paused')
  context.currentTime = start + 2
  sound.paused = false
  const second = sourcesOf(context, sound)[1]
  assert.deepEqual(edgeOf(second).gain.calls, [
    { kind: 'target', value: 1, at: start + 2, seconds: 0.003 },
  ])
  assert.deepEqual(second.started, [start + 2, 1])
  sound.seek(3)
  easedOut(second, start + 2, 'sought away')
  const third = sourcesOf(context, sound)[2]
  assert.deepEqual(edgeOf(third).gain.calls.at(-1)?.value, 1, 'the new one eased in')
})

test('a voice stolen by its group or held past the world’s voices is eased out', async () => {
  const group = { maxCount: 1, rule: 'stopOldest' as const }
  const [old, young] = [0, 1].map(() =>
    object.sound(seconds(4), { loop: true, concurrency: group }),
  )
  const { world, context, start } = await playing(old)
  const [stolen] = sourcesOf(context, old)
  world.add(young)
  easedOut(stolen, start, 'stolen')
  world.listener.maxVoices = 0
  const [held] = sourcesOf(context, young)
  easedOut(held, start, 'held virtual')
})
