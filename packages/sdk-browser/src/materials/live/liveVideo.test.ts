// A video texture is live by itself — each frame the video presents moves its picture —,
// and a paused video asks for nothing: a still scene does no work.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { followVideoFrames } from './liveVideo.ts'
import { pictureSize, videoWithoutFrame } from '../texture/imageExtent.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

/** A video element stand-in: its frame callbacks and `play` listeners, run by the test. */
function video(options: { clock: boolean; paused: boolean }) {
  const frames: (() => void)[] = [],
    plays: (() => void)[] = [],
    loads: (() => void)[] = []
  const element = {
    paused: options.paused,
    ended: false,
    addEventListener: (type: string, listener: () => void, options?: { signal?: AbortSignal }) => {
      const listeners = type === 'play' ? plays : loads
      listeners.push(listener)
      options?.signal?.addEventListener('abort', () =>
        listeners.splice(listeners.indexOf(listener), 1),
      )
    },
    requestVideoFrameCallback: options.clock
      ? (callback: () => void) => frames.push(callback)
      : undefined,
  }
  /** Presents one frame: the callbacks registered so far, once each. */
  const present = () => frames.splice(0).forEach((callback) => callback())
  return { element, frames, plays, loads, present }
}

test('each frame the video presents moves the picture, one callback at a time', () => {
  const map = new Texture(null)
  const { element, frames, present } = video({ clock: true, paused: false })
  followVideoFrames(map, element as never)
  for (let frame = 1; frame <= 120; frame++) {
    const before = map.version
    present()
    assert.ok(map.version > before, `frame ${frame}: the picture moved`)
    assert.equal(frames.length, 1, 'one callback waits for the next frame')
  }
})

test('a video not played shows its first frame once loaded, with no frame clock to tell', () => {
  const map = new Texture(null)
  const { element, loads } = video({ clock: true, paused: true })
  followVideoFrames(map, element as never)
  const before = map.version
  assert.equal(loads.length, 1)
  loads[0]()
  assert.ok(map.version > before, 'the picture moved')
})

test('without a frame clock, a paused video asks for nothing until it plays', () => {
  const map = new Texture(null)
  const { element, plays } = video({ clock: false, paused: true })
  const displayed: (() => void)[] = []
  followVideoFrames(map, element as never, (callback) => displayed.push(callback))
  assert.equal(displayed.length, 0, 'paused: nothing asked')
  element.paused = false
  plays.forEach((play) => play())
  plays.forEach((play) => play())
  assert.equal(displayed.length, 1, 'playing: one display frame asked, once however told')
  displayed.shift()!()
  const first = map.version
  assert.ok(first > 0, 'the frame moved the picture')
  element.paused = true
  displayed.shift()!()
  assert.ok(map.version > first, 'the last frame copied')
  assert.equal(displayed.length, 0, 'paused again: the loop stops')
})

test('a video is as large as its frames, not as its element box', () => {
  assert.deepEqual(
    pictureSize({ videoWidth: 640, videoHeight: 360, width: 0, height: 0 }),
    [640, 360],
  )
  assert.deepEqual(pictureSize({ width: 16, height: 9 }), [16, 9])
  assert.deepEqual(pictureSize({ videoWidth: 0, videoHeight: 0 }), [1, 1], 'no frame yet')
  assert.deepEqual(pictureSize(null), [1, 1])
})

test('only a video can lack a frame: one with data for its position and a size holds one', () => {
  assert.equal(videoWithoutFrame(null), false)
  assert.equal(videoWithoutFrame(undefined), false)
  assert.equal(videoWithoutFrame({ width: 4, height: 4 }), false)
  assert.equal(videoWithoutFrame({ readyState: 2, videoWidth: 4 }), false)
  assert.equal(videoWithoutFrame({ readyState: 1, videoWidth: 4 }), true)
  assert.equal(videoWithoutFrame({ readyState: 2, videoWidth: 0 }), true)
})

test('an element shown by several textures is followed once: one loop, its listeners once, each texture moved', () => {
  const { element, frames, plays, loads, present } = video({ clock: true, paused: false })
  const maps = [new Texture(null), new Texture(null), new Texture(null)]
  for (const map of maps) followVideoFrames(map, element as never)
  assert.deepEqual([plays.length, loads.length, frames.length], [1, 1, 1])
  const before = maps.map((map) => map.version)
  present()
  maps.forEach((map, k) => assert.ok(map.version > before[k], `texture ${k}: its picture moved`))
  assert.equal(frames.length, 1, 'one callback waits for the next frame')
})

test('the textures let go, the next frame takes the listeners off and asks for no other', async () => {
  const { element, frames, plays, loads, present } = video({ clock: true, paused: false })
  const shown = (() => {
    const map = new Texture(null)
    followVideoFrames(map, element as never)
    followVideoFrames(new Texture(null), element as never)
    return new WeakRef(map)
  })()
  assert.ok(await collectUntil(() => !shown.deref()), 'the page let its textures go')
  present()
  assert.deepEqual([plays.length, loads.length, frames.length], [0, 0, 0])
  const again = new Texture(null)
  followVideoFrames(again, element as never)
  assert.deepEqual([plays.length, frames.length], [1, 1], 'shown again: followed anew')
})

test("a stopped follow's frame landing late leaves the element's newer follow in place", async () => {
  const { element, plays, loads, present } = video({ clock: true, paused: false })
  const shown = (() => {
    const map = new Texture(null)
    followVideoFrames(map, element as never)
    return new WeakRef(map)
  })()
  assert.ok(await collectUntil(() => !shown.deref()), 'the page let its texture go')
  loads[0]()
  assert.equal(plays.length, 0, 'its load stopped the follow, its frame still asked')
  const [again, more] = [new Texture(null), new Texture(null)]
  followVideoFrames(again, element as never)
  present()
  followVideoFrames(more, element as never)
  assert.equal(plays.length, 1, 'one follow of the element, both textures in it')
})
