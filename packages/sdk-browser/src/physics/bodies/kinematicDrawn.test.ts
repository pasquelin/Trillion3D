// Where the frame draws a kinematic body its node's last move carries on (`drawn`,
// `kinematicMoves.ts`): read before the frame writes the node, the body is carried on along that
// move; out of a leap, only as fast as its node is taken to have gone, as its body is driven
// (`drawnShare`, `carried`). A node set metres away in one frame then left still is drawn on it,
// never as far again past it: the feet a lift carries, and the camera on them, would leap as far
// for one image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createKinematicMoves } from './kinematicMoves.ts'

/** A frame's simulated seconds. */
const FRAME = 1 / 60

/** A kinematic body in slot 0, its node written at `places` along x turned `turns` about y (rad),
 *  one a frame after the frame's commands, then a frame that writes it not yet: the x the frame
 *  draws it at, and the angle about y. */
function drawnAfter(places: number[], turns = places.map(() => 0)) {
  const state = { velocity: new Float32Array(6), stamp: new Uint32Array(1) }
  const moves = createKinematicMoves({ moveKinematic() {} }, new Uint8Array([1]), state)
  places.forEach((x, n) => {
    moves.frame(FRAME, 0)
    moves.settle()
    moves.stepped(FRAME)
    moves.move(0, [x, 0, 0], [0, Math.sin(turns[n] / 2), 0, Math.cos(turns[n] / 2)])
  })
  moves.frame(FRAME, 0)
  const place = new Float64Array(3),
    turn = new Float64Array(4)
  assert.ok(moves.drawn(0, place, turn), 'a pose known')
  return [place[0], 2 * Math.atan2(turn[1], turn[3])]
}

test('a node going steadily is drawn carried on along its last move', () => {
  const [x] = drawnAfter([0, 0.1, 0.2, 0.3, 0.4, 0.5])
  assert.ok(Math.abs(x - 0.6) < 1e-9, `drawn at ${x}`)
})

test('a node set metres away in one frame then still is drawn on it, never as far again past it', () => {
  const [x] = drawnAfter([0, 0, 0, 0, 10])
  assert.ok(Math.abs(x - 10) < 1e-9, `drawn at ${x}, its node at 10`)
})

test('a node turned a quarter at once then still is drawn at its turn, never as far again past it', () => {
  const [, angle] = drawnAfter([0, 0, 0, 0, 0], [0, 0, 0, 0, Math.PI / 2])
  assert.ok(Math.abs(angle - Math.PI / 2) < 1e-6, `drawn turned ${angle} rad`)
})

test('a node set metres away twice running is drawn on it, never past it on the second leap', () => {
  const [x] = drawnAfter([0, 0, 0, 0, 10, 20])
  assert.ok(Math.abs(x - 20) < 1e-9, `drawn at ${x}, its node at 20`)
})

test('a node turned a quarter at once twice running is drawn at its turn, never past it', () => {
  const [, angle] = drawnAfter([0, 0, 0, 0, 0, 0], [0, 0, 0, 0, Math.PI / 4, Math.PI / 2])
  assert.ok(Math.abs(angle - Math.PI / 2) < 1e-6, `drawn turned ${angle} rad`)
})
