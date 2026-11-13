// The room a site example stages a feature in, as the bench builds it: a static floor whose top is
// at 0, a static wall at its back, the sun casting its shadows and the sky's light, the sky module off.
import test from 'node:test'
import assert from 'node:assert/strict'
import { stage } from './stage.ts'
import { appendAll } from '../../packages/math/src/sequence/lists.ts'

/** A node as the families make it: what it was made of, where it stands. */
type Node = { made: unknown[]; physics?: string; position: { y: number; at: number[] } }

/** The engine families `stage` builds with, each recording what it is asked. */
function families() {
  const node = (...made: unknown[]): Node => {
    const position = {
      y: 0,
      at: [0, 0, 0],
      set: (...at: number[]) => void ((position.at = at), (position.y = at[1])),
    }
    return { made, position }
  }
  const repeat = { at: [0, 0], set: (...at: number[]) => void (repeat.at = at) }
  const grid = { colorSpace: '', wrap: '', repeat }
  return {
    grid,
    engine: {
      geometry: { box: (...size: number[]) => ({ box: size }) },
      material: { meshStandard: (look: object) => look },
      object: { mesh: node },
      texture: { data: () => grid },
      wrap: { repeat: 'repeat' },
      math: { color: (hex: string) => ({ hex }) },
      light: {
        directional: (light: object) => ({ directional: light }),
        hemisphere: (light: object) => ({ hemisphere: light }),
      },
    },
  }
}

test('the stage: a static floor topped at 0, a static wall at its back, a shadowed sun and a sky light', () => {
  const added: unknown[] = []
  const add = (...nodes: unknown[]) => appendAll(added, nodes)
  const scene = { background: null, sky: true, add }
  const world = { scene }
  const { engine, grid } = families()
  const built = stage(world as never, engine as never, { width: 12, depth: 10 })
  const { floor, wall } = built as unknown as { floor: Node; wall: Node }
  assert.deepEqual(floor.made[0], { box: [12, 0.2, 10] })
  assert.equal(floor.position.y + 0.1, 0, 'the floor’s top at 0')
  assert.deepEqual(wall.made[0], { box: [12, 5, 0.2] })
  assert.deepEqual(wall.position.at, [0, 2.5, -5.1], 'the wall standing at the floor’s back')
  assert.deepEqual([floor.physics, wall.physics], ['static', 'static'])
  assert.deepEqual(grid.repeat.at, [12, 10], 'a tile a metre')
  assert.deepEqual(world.scene.sky, {
    atmosphere: false,
    sun: false,
    skyLight: false,
    clouds: false,
  })
  assert.deepEqual(world.scene.background, { hex: '#cfd6de' })
  const [, , sun, sky] = added as { directional?: { castShadow: boolean }; hemisphere?: object }[]
  assert.equal(added.length, 4)
  assert.equal(sun.directional!.castShadow, true)
  assert.ok(sky.hemisphere)
})
