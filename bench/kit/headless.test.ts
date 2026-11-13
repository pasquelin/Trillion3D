// The site's page helpers, headless: the opening poses the camera at once and ahead of every frame
// by its step, holds between two frames the pose the last one drew, stands while the clock stands,
// and ends when the pose says so.
import test from 'node:test'
import assert from 'node:assert/strict'
import { language, opening, readout, viewModes, words } from './headless.ts'

/** A world's loop as the opening sees it: its hooks ahead of a frame and after it. */
function world() {
  const drawn = new Set<(frame: { delta: number }) => void>()
  const ahead = new Set<(frame: { realDelta: number }) => void>()
  let invalidated = 0,
    updated = 0
  return {
    count: () => [invalidated, updated],
    hooks: () => drawn.size + ahead.size,
    onFrame: (hook: (frame: { delta: number }) => void) => (
      drawn.add(hook),
      () => void drawn.delete(hook)
    ),
    beforeFrame: (hook: (frame: { realDelta: number }) => void) => (
      ahead.add(hook),
      () => void ahead.delete(hook)
    ),
    invalidate: () => void invalidated++,
    controls: { update: () => void updated++ },
    /** The hooks ahead of a frame of `realDelta` seconds. */
    ahead: (realDelta = 1 / 120) => ahead.forEach((hook) => hook({ realDelta })),
    /** The hooks after a frame drawn `delta` seconds of the world after the last. */
    drawn: (delta = 1 / 120) => drawn.forEach((hook) => hook({ delta })),
    /** One frame: its early hooks, its draw, its hooks after it. */
    frame(realDelta = 1 / 120) {
      this.ahead(realDelta)
      this.drawn(realDelta)
    },
  }
}

test('the opening poses at once, then ahead of each frame by its step, and ends when the pose answers false', () => {
  const w = world(),
    posed: number[] = []
  const glide = opening(w, (time) => (posed.push(time), time < 0.1), 1 / 60)
  assert.deepEqual(posed, [0], 'posed at once')
  w.frame()
  assert.deepEqual(posed, [0], 'the first frame draws the pose placed at once')
  w.frame()
  assert.deepEqual(posed, [0, 1 / 60], 'a step a drawn frame, whatever its time')
  for (let i = 0; i < 10; i++) w.frame()
  assert.equal(glide.gliding, false, 'landed')
  assert.equal(posed.at(-1)! >= 0.1, true)
  assert.equal(w.count()[1], posed.length, 'the controls updated at each pose')
  const before = posed.length
  w.frame()
  assert.equal(posed.length, before, 'no pose after it landed')
  glide.restart()
  assert.equal(glide.gliding, true)
  glide.dispose()
  assert.equal(w.hooks(), 0, 'both hooks gone')
})

test('between two frames the world holds the pose the last frame drew, and asks for the next', () => {
  const w = world(),
    posed: number[] = []
  opening(w, (time) => void posed.push(time), 1 / 60)
  w.frame()
  w.ahead()
  assert.deepEqual(posed, [0, 1 / 60], 'the second frame’s pose placed ahead of it')
  const asked = w.count()[0]
  w.drawn()
  assert.deepEqual(posed, [0, 1 / 60], 'drawn, nothing moves before the next frame')
  assert.equal(w.count()[0], asked + 1, 'the next frame asked for, which moves it on')
})

test('a frame of no time — the clock standing — moves the glide on by nothing', () => {
  const w = world(),
    posed: number[] = []
  opening(w, (time) => void posed.push(time), 1 / 60)
  w.frame()
  w.frame(0)
  w.frame(0)
  assert.deepEqual(posed, [0], 'stands with the clock')
  w.frame()
  assert.deepEqual(posed, [0, 1 / 60], 'one step at the first frame the clock moves')
})

test('without a step the glide follows the drawn frame, a hidden tab bounded at 50 ms', () => {
  const w = world(),
    posed: number[] = []
  opening(w, (time) => void posed.push(time))
  w.ahead()
  w.drawn(9)
  w.ahead()
  assert.equal(posed.at(-1), 0.05)
})

test('readouts write nothing, the words are their keys, the language is English', () => {
  assert.equal(readout('trianglesDrawn')('1'), undefined)
  assert.equal(viewModes({}), undefined)
  assert.equal(words()('notCounted'), 'notCounted')
  assert.equal(language(), 'en')
})
