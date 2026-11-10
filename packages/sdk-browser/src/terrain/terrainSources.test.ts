// What a terrain's frame reads besides the main view's eye: its streaming sources, read at each
// frame whether or not the eye moved.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import { hills } from './terrain.fixture.ts'

const side = 4 * 32 + 1
const heights = Float32Array.from({ length: side * side }, (_, k) =>
  hills(k % side, Math.floor(k / side)),
)
const options = { components: [4, 4] as [number, number], grain: 32, heights }
const heldRanks = (state: ReturnType<typeof bareTerrain>['state']) =>
  state.held.flatMap((held, rank) => (held ? [rank] : []))

test('a streaming source moving under a still eye loads what it nears and lets go what it left', () => {
  const { terrain, frame, state } = bareTerrain({ ...options, loadingRange: 10 })
  const player = new Vector3(112, 0, 16)
  terrain.streamingSources.push(player)
  frame([16, 500, 16], 400)
  assert.deepEqual(heldRanks(state), [0, 3], 'by the eye and by the player')
  // A fixed camera, the player walking on: its components follow it, the eye's stay.
  player.set(112, 0, 112)
  frame([16, 500, 16], 400)
  assert.deepEqual(heldRanks(state), [0, 15], 'the player now over component 3,3')
  assert.equal(terrain.levelOf(3, 3) >= 0, true, 'drawn and solid where the player stands')
  assert.ok(state.held[15]!.collider, 'its collision made')
  // A source taken away is a moved one too.
  terrain.streamingSources.length = 0
  frame([16, 500, 16], 400)
  assert.deepEqual(heldRanks(state), [0])
})
