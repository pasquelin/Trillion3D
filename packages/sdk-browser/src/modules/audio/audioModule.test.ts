// The audio is a module, on by default: a world that says nothing of it plays its sounds as it
// always did; switched off, it plays nothing, as a headless world plays nothing — its sounds,
// volumes and listener's fields held, a start asked held, no family fetched, no context made, no
// frame hook —; its stop keeps what plays declared where it stands, stops every voice and lets go
// of the world's sound, the page's context closed where no other world's sound holds it; its start
// plays the scene's sounds again as if each entered the world then, what played going on from where
// it stood. A world disposed leaves the page's context open, as it always did.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { AUDIO_MODULE } from '../../../../sdk-core/src/modules/audio/descriptor.ts'
import { families } from '../../session/host/families.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { loader } from '../../api/loaderFamily.ts'
import { audioWorld, contexts as made, pageContext } from './audioWorld.fixture.ts'
import { asContext, FakeContext, seconds } from './fakeAudio.fixture.ts'
import { tailOf } from './reverbTail.ts'
import { sequenceOf } from '../../../../sdk-core/src/world/sequence/kit.fixture.ts'


/** A world's sound under its own modules, the audio module's life given to them as a world's
 *  parts give it (`worldParts.ts`); `drawn` counts the times its lights were asked again. */
function worldOf(t: TestContext) {
  const world = audioWorld()
  let drawn = 0
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => void drawn++,
    audio: world.listener._life,
  })
  t.after(() => modules.dispose())
  return { ...world, modules, drawn: () => drawn }
}

/** Where each source `context` made for `sound` started in its buffer, in seconds. */
const startsOf = (context: FakeContext, sound: Sound) =>
  context.sources.filter((source) => source.buffer === sound.buffer).map((s) => s.started?.[1])

/** The page's timers held by hand, from now on: the close of the page's context waits for the
 *  fades of what a stop stopped, `ms` milliseconds of them run by `tick`. */
function handTimers(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return (ms: number) => t.mock.timers.tick(ms)
}

/** The page left with no context open: whatever it held closed, as a stop closes it. */
async function noContext() {
  const { heldPageContext } = await families.pageAudio.load()
  heldPageContext().letGo(0)
  await new Promise((settle) => setTimeout(settle, 1))
}

const looped = () => object.sound(seconds(4), { loop: true })
const played = () => object.sound(seconds(4), { loop: true, autoplay: false })

test('the audio module is on by default, requires nothing and has no parts', () => {
  const { name, enabledByDefault, requires, parts } = AUDIO_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['audio', true, [], []])
})

test('no word: a sound plays as it always did, on the page’s one context', async (t) => {
  const world = worldOf(t)
  assert.deepEqual(world.modules.page.state('audio'), { enabled: true, by: 'default', parts: {} })
  const hum = looped()
  world.add(hum)
  await world.settled()
  const context = await pageContext()
  assert.deepEqual([hum.playing, context.state, startsOf(context, hum)], [true, 'running', [0]])
  assert.equal(world.hooks(), 1, 'its frame hook')
})

test('off: the world plays nothing and asks nothing; its sounds, fields and starts are held', async (t) => {
  await noContext()
  const world = worldOf(t)
  world.modules.page.set('audio', false)
  const loads = t.mock.method(families.audio, 'load')
  const contexts = made.length
  const hum = looped()
  const bell = played()
  world.add(hum, bell, object.audioVolume({ decayTime: 2 }))
  bell.play(1)
  world.listener.volume = 0.5
  world.listener.mixClass('music', { volume: 0.25 })
  world.frame()
  assert.deepEqual([loads.mock.callCount(), made.length - contexts, world.hooks()], [0, 0, 0])
  assert.deepEqual([hum.playing, bell.playing, bell.time], [false, true, 1], 'a start asked held')
  assert.deepEqual([world.listener.volume, world.listener.time], [0.5, 0])
})

test('stop: every voice stops, the world’s sound is let go, the page’s context closed', async (t) => {
  const world = worldOf(t)
  const hum = looped()
  const bell = played()
  world.add(hum, bell)
  bell.play()
  await world.settled()
  const context = await pageContext()
  const tail = tailOf(asContext(context), null)
  assert.equal(context.playing().length, 2)
  world.frame(1.5)
  const tick = handTimers(t)
  world.modules.page.set('audio', false)
  assert.deepEqual([context.playing().length, world.hooks()], [0, 0])
  tick(10)
  assert.equal(context.state, 'running', 'open while what it stopped fades out: no click')
  tick(3)
  assert.equal(context.state, 'closed', 'closed once the fades ran')
  assert.deepEqual([hum.playing, bell.playing], [true, true], 'what played is kept declared')
  assert.deepEqual([hum.time, bell.time], [1.5, 1.5], 'where each stood')
  assert.equal(world.drawn(), 0, 'the audio draws nothing: no light written again')
  assert.ok(hum.parent === world.scene && bell.parent === world.scene, 'left in the scene')
  assert.notEqual(tailOf(asContext(new FakeContext()), null), tail, 'the reverb tails let go')
  assert.notEqual(await pageContext(), context, 'the next sound or file makes a new context')
})

test('start: what played at the stop goes on from where it stood; what had ended stays ended', async (t) => {
  const world = worldOf(t)
  const hum = looped()
  const bell = played()
  const shot = object.sound(seconds(0.5), { autoplay: false })
  world.add(hum, bell, shot)
  bell.play(2)
  shot.play()
  await world.settled()
  const context = await pageContext()
  world.frame(1)
  const tick = handTimers(t)
  world.modules.page.set('audio', false)
  assert.equal(shot.playing, false, 'a one-shot past its end is not kept')
  world.modules.page.set('audio', true)
  await world.settled()
  tick(100)
  assert.equal(await pageContext(), context, 'held again before it closed: the same context')
  assert.equal(context.state, 'running')
  assert.equal(startsOf(context, hum).at(-1), 1, 'one to autoplay goes on from its time, not 0')
  assert.equal(startsOf(context, bell).at(-1), 3, 'one the page played goes on too')
  assert.deepEqual([shot.playing, startsOf(context, shot).length], [false, 1], 'it ended')
  assert.equal(world.hooks(), 1)
})

test('a sequence’s audio section across a stop and a start is heard again at the head’s time', async (t) => {
  const world = worldOf(t)
  const voice = object.sound(seconds(20), { autoplay: false })
  world.add(voice)
  const sequence = sequenceOf(20, [{ kind: 'audio', sections: [{ start: 0, end: 20, voice }] }])
  sequence.play()
  sequence.update(1)
  await world.settled()
  world.modules.page.set('audio', false)
  // The head runs on while the module is off: past half a second of drift the track seeks.
  sequence.update(2)
  assert.deepEqual([voice.playing, voice.time], [true, 3])
  world.modules.page.set('audio', true)
  await world.settled()
  assert.equal(startsOf(await pageContext(), voice).at(-1), 3, 'where the head stands')
})

test('the world’s sound clock goes on across a stop and a start, never back to 0', async (t) => {
  const world = worldOf(t)
  const hum = looped()
  world.add(hum)
  await world.settled()
  world.frame(1.5)
  assert.equal(world.listener.time, 1.5)
  world.modules.page.set('audio', false)
  assert.deepEqual([world.listener.time, hum.clock], [1.5, 1.5], 'its last value while off')
  world.modules.page.set('audio', true)
  await world.settled()
  world.frame(0.5)
  assert.equal(world.listener.time, 2, 'on from where it stood')
})

test('a start asked while off plays where it was asked once the module is back on', async (t) => {
  const world = worldOf(t)
  world.modules.page.set('audio', false)
  const bell = played()
  const cut = played()
  world.add(bell, cut)
  bell.play(1.5)
  cut.play(1)
  cut.stop()
  world.modules.page.set('audio', true)
  await world.settled()
  const context = await pageContext()
  assert.deepEqual([startsOf(context, bell), startsOf(context, cut)], [[1.5], []])
})

test('a sequence’s audio track drives a sound while off without an error, nothing fetched', async (t) => {
  const world = worldOf(t)
  world.modules.page.set('audio', false)
  const loads = t.mock.method(families.audio, 'load')
  // A track's voice is a sound made with `autoplay: false` (`SequenceSoundVoice`): the track
  // writes its levels, plays it where the head stands, reads its clock and seeks it past a drift.
  const voice = object.sound(seconds(8), { autoplay: false })
  world.add(voice)
  voice.volume = 0.5
  voice.pitch = 1.25
  voice.play(1)
  assert.equal(voice.clock, 0, 'no sound clock runs')
  voice.seek(2.5)
  assert.deepEqual([voice.playing, voice.time, loads.mock.callCount()], [true, 2.5, 0])
  world.modules.page.set('audio', true)
  await world.settled()
  assert.deepEqual(startsOf(await pageContext(), voice), [2.5], 'where the head stood')
})

test('the page’s context stays open while another world’s sound holds it', async (t) => {
  const [first, second] = [worldOf(t), worldOf(t)]
  first.add(looped())
  second.add(looped())
  await first.settled()
  await second.settled()
  const context = await pageContext()
  const tick = handTimers(t)
  first.modules.page.set('audio', false)
  tick(100)
  assert.deepEqual([context.state, context.playing().length], ['running', 1], 'the second plays on')
  second.modules.page.set('audio', false)
  tick(100)
  assert.equal(context.state, 'closed', 'closed with the last')
})

test('a stop before the family arrived leaves it unused: nothing made, nothing played', async (t) => {
  const world = worldOf(t)
  const hum = looped()
  world.add(hum)
  world.modules.page.set('audio', false)
  await world.settled()
  assert.deepEqual([world.hooks(), hum.playing], [0, false])
  world.modules.page.set('audio', true)
  await world.settled()
  assert.deepEqual([world.hooks(), hum.playing], [1, true], 'back on, it plays')
})

test('a world disposed lets its sound go and leaves the page’s context open, as ever', async (t) => {
  const world = worldOf(t)
  world.add(looped())
  await world.settled()
  const context = await pageContext()
  // A world's disposal: its listener first, then its modules (`worldMethods.ts`, `runtime.ts`).
  world.listener._dispose()
  world.modules.dispose()
  assert.deepEqual([context.playing().length, context.state, world.hooks()], [0, 'running', 0])
})

test('a listener disposed before the family arrived makes nothing for it, by itself', async (t) => {
  const world = worldOf(t)
  world.add(looped())
  world.listener._dispose() // its ask left by the disposal alone, no module's stop after it
  await world.settled()
  assert.equal(world.hooks(), 0)
})

test('a world that plays no sound starts and stops making nothing', async (t) => {
  await noContext()
  const world = worldOf(t)
  const loads = t.mock.method(families.audio, 'load')
  const contexts = made.length
  world.add(played(), object.audioVolume())
  world.modules.page.set('audio', false)
  world.modules.page.set('audio', true)
  world.frame()
  assert.deepEqual([loads.mock.callCount(), made.length - contexts, world.hooks()], [0, 0, 0])
})

test('loader.sound decodes without the audio module’s family: a host that left it out', async (t) => {
  // The family left out: every ask of it refused, as a file that does not come.
  const left = t.mock.method(families.audio, 'load', () => Promise.reject(new Error('left out')))
  const scope = globalThis as Record<string, unknown>
  const kept = scope.fetch
  scope.fetch = async () => new Response(new Uint8Array(480), { status: 200 })
  t.after(() => void (scope.fetch = kept))
  const samples = await loader.sound('https://example.test/bell.ogg')
  assert.deepEqual([samples.length, left.mock.callCount()], [480, 0])
})
