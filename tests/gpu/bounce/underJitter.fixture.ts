// What the bounce proofs under the antialiasing's jitter read alike (`bounce-under-jitter.gpu.ts`,
// `still-bounce-under-jitter.gpu.ts`): the view held, as many steady frames as jittered ones, the
// steady drawn without a jitter and the jittered with the antialiasing's own.
import assert from 'node:assert/strict'

/** Frames drawn, and the jitter offsets they were drawn at. */
type Frames = { frames: number; jitters: number }

/** Asserts the play held, drew `frames` steady frames and as many jittered ones, the steady without
 *  a jitter and the jittered with the antialiasing's own, eight offsets at least. */
export function assertJittered(held: boolean, steady: Frames, jittered: Frames, frames: number) {
  assert.equal(held, true)
  assert.deepEqual([steady.frames, jittered.frames], [frames, frames])
  assert.equal(steady.jitters, 0, 'the steady frames are drawn without a jitter')
  assert.ok(jittered.jitters >= 8, `the antialiasing's own jitter: ${jittered.jitters} offsets`)
}
