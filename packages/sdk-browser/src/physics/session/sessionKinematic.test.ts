// A kinematic body's velocity is told only over the steps a frame sends its worker
// (`kinematic.stepped`, `sessionFrame.ts`): before the worker is ready no step goes, and its body
// has not moved — its velocity stays as it was, never one of moves that wait for the worker.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { createKinematicMoves } from '../bodies/kinematicMoves.ts'
import { createSessionFrame } from './sessionFrame.ts'
import { frameParts } from './sessionFrame.fixture.ts'

/** The node's steady speed along x, m/s. */
const SPEED = 1.5

test('a kinematic body moved before its worker is ready reads no velocity until steps go', () => {
  const state = { velocity: new Float32Array(6), stamp: new Uint32Array(1) }
  const moves = createKinematicMoves({ moveKinematic() {} }, new Uint8Array([1]), state)
  const drawn = { step: 0, owed: 0 }
  const clock = {
    drawn,
    advanced: 0,
    left: 0,
    paused: false,
    asked: 0,
    pace: { fixedStep: PHYSICS_STEP },
    frame() {
      clock.advanced = PHYSICS_STEP
      return 1
    },
  }
  const s = {
    ...{ dirty: false, redraw: false, drawnStep: 0, drawnOwed: 0, received: 0, owed: 0 },
    ...{ ready: false, live: false },
  }
  const frame = createSessionFrame(
    frameParts(drawn, {
      s,
      clock,
      bodies: { left: [], slots: { meshes: [] }, kinematic: moves, gpu: { debris: null } },
    }),
  )
  const camera = new Camera('perspective')
  let x = 0
  const run = (frames: number) => {
    for (let f = 0; f < frames; f++) {
      frame.time(PHYSICS_STEP)
      x += SPEED * PHYSICS_STEP
      moves.move(0, [x, 0, 0], [0, 0, 0, 1])
      frame.frame(camera, null)
    }
  }
  run(5)
  assert.deepEqual([...state.velocity], [0, 0, 0, 0, 0, 0], 'no step went: no velocity')
  assert.equal(state.stamp[0], 0, 'nothing written')
  s.ready = s.live = true
  run(5)
  assert.ok(Math.abs(state.velocity[0] / SPEED - 1) < 1e-6, `${state.velocity[0]} m/s once ready`)
})
