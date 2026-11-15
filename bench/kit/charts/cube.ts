/**
 * CUBE (#1598): what an image costs against what it draws, for the budget per image. The smallest
 * world: one lit cube turning on a floor, under the room's sun and sky light; `count` lays up to ten
 * thousand of them in a square grid, one geometry and one material, the camera framing them all.
 * They turn a quarter turn a second on the world's clock, so every image is drawn and none held;
 * the pause stands them, and the engine may hold the image. Nothing else moves, nothing caps the
 * rate: one cube holds the display's top rate, and the time an image takes grows with what the
 * count adds — the cubes drawn, their shadows, their turn written each image —, not before. Every
 * pass of the engine stays on at its defaults (no `keepOut`): the cost read is a page's. Its proof
 * is the cost-per-image lot's budget proof, owed while that lot writes it.
 */
import type { Chart } from './chart.ts'
import { room } from './room.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'

/** The most cubes, a cube's side and the grid's spacing, metres. */
const MOST = 10_000
const SIDE = 0.3
const SPACING = 0.6
const FOV = 40

export const cube: Chart = {
  id: 'cube',
  title: 'Cost: cubes on a floor',
  shows:
    'The smallest world, one lit cube turning on a floor, then up to ten thousand of them. It reads what an image costs against what is seen.',
  right:
    'One cube holds the display’s top rate. The time an image takes grows with the count of cubes, not before.',
  proof: 'tests/gpu/cost/cube-budget.gpu.ts',
  owed: 'the cost per image lot',
  controls: { count: [1, MOST, 1, 1], pause: false },
  stats: true,
  dress(world, engine) {
    const { geometry, material, object } = engine
    room(world, engine, { wallZ: -40, width: 80, depth: 80 })
    const shape = geometry.box(SIDE, SIDE, SIDE)
    const paint = material.meshStandard({ color: '#c4c4c4', roughness: 0.5 })
    const cubes: ReturnType<typeof object.mesh>[] = []
    let shown = 0
    // The grid of `count`, its side the fewest rows that hold them, the camera framing it whole.
    const lay = (count: number) => {
      const side = Math.ceil(Math.sqrt(count))
      while (cubes.length < count) cubes.push(object.mesh(shape, paint))
      for (let k = 0; k < count; k++) {
        const [row, column] = [Math.floor(k / side), k % side]
        const across = (column - (side - 1) / 2) * SPACING
        cubes[k]!.position.set(across, SIDE / 2, (row - (side - 1) / 2) * SPACING)
      }
      for (; shown < count; shown++) world.scene.add(cubes[shown]!)
      for (; shown > count; shown--) world.scene.remove(cubes[shown - 1]!)
      const extent = side * SPACING
      world.camera.fov = FOV
      world.camera.position.set(0, 0.5 + 0.55 * extent, 1.2 + 0.95 * extent)
      world.camera.lookAt(0, 0, 0)
      world.camera.updateMatrixWorld(true)
    }
    world.beforeFrame(({ time }) => {
      for (let k = 0; k < shown; k++) cubes[k]!.rotation.y = time * HALF_PI
    })
    return {
      onChange(values, key) {
        if (key === undefined || key === 'count') lay(Number(values.count))
        if (key === undefined || key === 'pause') world.clock.paused = values.pause === true
      },
    }
  },
}
