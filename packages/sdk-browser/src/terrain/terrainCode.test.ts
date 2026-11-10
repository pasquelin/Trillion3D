// A terrain in a world chooses its levels from the world's main camera as the world draws it: the
// picture an overscan widens shows each error smaller, so its levels are coarser.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import type { World } from '../session/world/world.ts'
import { createTerrain } from './terrainCode.ts'
import { stateOf } from './terrain.ts'
import { hills } from './terrain.fixture.ts'

/** The levels a terrain of 4 × 4 components chose, seen from 80 units up through a 50° camera
 *  overscanned by `overscan`, on a 400 pixel canvas, once each holds one: its builds run within
 *  the main thread's budget of time a frame (`builds.ts`), over more frames on a loaded machine. */
function levelsSeen(overscan: number) {
  const camera = new Camera('perspective', { fov: 50, overscan })
  camera.position.set(80, 80, 80)
  let frame = () => {}
  const world = {
    camera,
    canvas: { height: 400 },
    pixelError: 1,
    scene: { add() {} },
    invalidate() {},
    beforeFrame: (step: () => void) => ((frame = step), () => {}),
  } as unknown as World
  const side = 4 * 16 + 1,
    heights = new Float32Array(side * side)
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) heights[j * side + i] = hills(i, j)
  const terrain = createTerrain(world, { components: [4, 4], grain: 16, heights })
  const levels = () => stateOf(terrain).held.map((held) => held!.level)
  for (let frames = 0; frames < 600 && (frames === 0 || levels().includes(-1)); frames++) frame()
  return levels()
}

test('an overscanned camera chooses its terrain’s levels by the picture it draws', () => {
  const plain = levelsSeen(0),
    wide = levelsSeen(1)
  assert.ok(
    wide.every((level, rank) => level >= plain[rank]!),
    'never finer than its field drawn plain',
  )
  assert.ok(
    wide.some((level, rank) => level > plain[rank]!),
    `coarser where its error shows smaller: ${plain} → ${wide}`,
  )
})
