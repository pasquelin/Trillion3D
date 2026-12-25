// A terrain holds its components as its frames load them: a page drawn before one is held holds no
// blade of it, and no write nor step of the eye tells it since (`shadowFrame.ts`, `GroundClipmap.redrawn`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { noteBladeShadows, releaseBladeShadowFrameView } from './shadowFrame.ts'
import { followWrites } from './groundClipmap.ts'
import { kit, GROUND, ONE, EYE } from './shadowFrame.fixture.ts'

test('a component the terrain begins or stops drawing tells the static layer over it alone, once', async () => {
  const { rt, sown, image, boxes, told, data } = await kit()
  const note = () => noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, image, ONE)
  const { grid } = data,
    side = grid.grain * grid.quad
  const hold = (held: ({ level: number } | undefined)[]) => {
    sown.ground.held = held
    followWrites(sown.ground)
    boxes.length = told.length = 0
    note()
  }
  const every = Array.from(data.revisions, () => ({ level: 0 }))
  note()
  hold(every)
  assert.deepEqual(boxes, [], 'every component drawn before and now: nothing told')
  hold(every.map((held, k) => (k === 0 ? undefined : held)))
  assert.deepEqual(boxes, [{ moving: false }], 'the first no longer drawn')
  hold(every)
  assert.deepEqual(boxes, [{ moving: false }], 'drawn again')
  const [{ lo, hi }] = told
  assert.ok(lo[0]! <= 0 && lo[2]! <= 0 && hi[0]! >= side && hi[2]! >= side, 'its whole ground')
  assert.ok(hi[0]! < 2 * side || grid.componentsX === 1, 'its own alone')
  hold(every)
  assert.deepEqual(boxes, [], 'once')
  releaseBladeShadowFrameView(rt.gpu)
})
