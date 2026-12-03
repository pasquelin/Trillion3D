// What a frame of the physics draws again (`drawAtTime`, `sessionFrame.ts`): the bodies, wheels and
// soft bodies once the clock moved or a tick came, nothing at a time it drew already; and the counts
// a tick hands the page (`receiveResults`, `world.physics.stats`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { resultWords } from '../protocol.ts'
import { idleTick } from '../worker.fixture.ts'
import { createSessionFrame } from './sessionFrame.ts'
import { createSessionState } from './sessionLink.ts'
import type { SessionParts } from './sessionParts.ts'
import { createStepHooks } from '../step/stepHooks.ts'
import { liveOptions } from './liveOptions.fixture.ts'

/** A session's parts as a frame reads them, its clock at `drawn`, each draw of its bodies, wheels
 *  and soft bodies listed in `draws`. */
function countedParts(drawn: { step: number; owed: number }, draws: string[]) {
  const counted = (kind: string) => ({ apply: () => (draws.push(kind), false) })
  return {
    s: { ...createSessionState(), dirty: false },
    clock: { drawn, frame: () => 0, advanced: 0, paused: false, asked: 0 },
    link: { at: () => 0.5, flush() {}, advance() {} },
    touched: { id: 0, eye: null },
    stats: { mainMs: 0 },
    view: () => 100,
    tiles: { update() {} },
    ragdolls: null,
    pushes: { write() {} },
    character: { flush() {} },
    bodies: { left: [], kinematic: { settle() {} } },
    // No page hook held: the frame sends its steps at once and the page reads the newest tick.
    ...{ hooks: createStepHooks(), reads: { follow() {}, reach() {} } },
    ...{
      poses: counted('bodies'),
      vehicles: { ...counted('wheels'), flush() {} },
      soft: counted('soft'),
    },
  } as unknown as SessionParts
}

test('a frame at the time the last drew draws nothing again; a moved clock or a new tick draws all', () => {
  const draws: string[] = []
  const drawn = { step: 3, owed: 0.25 }
  const parts = countedParts(drawn, draws)
  const session = createSessionFrame(parts)
  const camera = new Camera('perspective')
  /** A frame, then how many times everything was drawn. */
  const frame = () => (session.frame(camera, null), draws.length / 3)
  assert.equal(frame(), 1, 'the first frame draws')
  assert.deepEqual(draws, ['bodies', 'wheels', 'soft'])
  assert.equal(frame(), 1, 'the same step and time: nothing drawn again')
  drawn.owed = 0.5
  assert.equal(frame(), 2, 'the time moved within the step')
  assert.equal(frame(), 2)
  drawn.step = 4
  assert.equal(frame(), 3, 'the step moved, the time owed the same')
  assert.equal(frame(), 3)
  parts.s.redraw = true
  assert.equal(frame(), 4, 'a tick came: drawn again at the same time')
  assert.equal(frame(), 4, 'and once')
})

test('a tick hands the page its counts: bodies awake, poses and events it sent, its step’s time', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const { physics, workers } = world
    /** A tick of `counts` over an idle one, then the counts the page reads. */
    const tick = (counts: Partial<typeof idleTick>) => {
      const buffer = new Uint32Array(resultWords(physics.budget)).buffer
      workers[0].onmessage({ data: { ...idleTick, buffer, ...counts } })
      const { active, poses, events, stepMs, stepMaxMs } = physics.handle.stats
      return { active, poses, events, stepMs, stepMaxMs }
    }
    // Records of no body: a pose and two events that name nothing the page holds.
    const counts = { active: 3, poses: 1, events: 2, steps: 2, stepMs: 3, stepMaxMs: 2 }
    assert.deepEqual(tick(counts), { active: 3, poses: 1, events: 2, stepMs: 1.5, stepMaxMs: 2 })
    assert.deepEqual(
      tick({ active: 0, poses: 0, events: 0, steps: 0 }),
      { active: 0, poses: 0, events: 0, stepMs: 1.5, stepMaxMs: 2 },
      'a tick of no step keeps the last step’s times',
    )
  } finally {
    world.restore()
  }
})
