/**
 * CUBE (#1598): what an image costs against what it draws, for the budget per image. The smallest
 * world: one lit cube turning on a floor, under the room's sun and sky light; `count` lays up to ten
 * thousand of them in a square grid, one geometry and one material, the camera framing them all.
 * They turn a quarter turn a second on the world's clock, so every image is drawn and none held;
 * the pause stands them, and the engine may hold the image. Nothing else moves, nothing caps the
 * rate: one cube holds the display's top rate, and the time an image takes grows with what the
 * count adds — the cubes drawn, their shadows, their turn written each image —, not before. Every
 * pass of the engine stays on at its defaults (no `keepOut`): the cost read is a page's. The guides'
 * ground grid (#1612, `world.guides.grid`, its look at its defaults) lies over the floor, shown at
 * first; `groundGrid` hides it, so that the image with it and the image without it are read on
 * the same world. Its proof holds the work of each pass to what the image shows
 * (`tests/gpu/cost/cube-budget.gpu.ts`); the grid's own cost is read with `groundGrid`.
 */
import { turned, type Chart } from './chart.ts'
import { stand } from './ghost.ts'
import { room, shownNodes } from './room.ts'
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
    'The smallest world, one lit cube turning on a floor under the ground grid, then up to ten thousand of them. It reads what an image costs against what is seen, with the grid and without it.',
  right:
    'One cube holds the display’s top rate, and the time an image takes grows with the count of cubes, not before. The grid’s cost is read by hiding it: the image with it against the image without it.',
  proof: 'tests/gpu/cost/cube-budget.gpu.ts',
  controls: { count: [1, MOST, 1, 1], pause: false, groundGrid: true },
  stats: true,
  dress(world, engine) {
    const { geometry, material, object } = engine
    room(world, engine, { wallZ: -40, width: 80, depth: 80 })
    const shape = geometry.box(SIDE, SIDE, SIDE)
    const paint = material.meshStandard({ color: '#c4c4c4', roughness: 0.5 })
    const cubes = shownNodes(world.scene, () => object.mesh(shape, paint))
    const grid = world.guides.grid()
    // The world's time the cubes were last turned to: none at first and once the count changes, so
    // the cubes it adds turn too. A paused clock writes no turn: the engine may hold the image.
    let turnedAt = NaN
    // The grid of `count`, its side the fewest rows that hold them, the camera framing it whole.
    const lay = (count: number) => {
      const side = Math.ceil(Math.sqrt(count))
      cubes.show(count)
      turnedAt = NaN
      for (let k = 0; k < count; k++) {
        const row = Math.floor(k / side)
        const column = k % side
        const across = (column - (side - 1) / 2) * SPACING
        cubes.nodes[k]!.position.set(across, SIDE / 2, (row - (side - 1) / 2) * SPACING)
      }
      const extent = side * SPACING
      world.camera.fov = FOV
      world.camera.position.set(0, 0.5 + 0.55 * extent, 1.2 + 0.95 * extent)
      world.camera.lookAt(0, 0, 0)
      world.camera.updateMatrixWorld(true)
    }
    world.beforeFrame(({ time }) => {
      if (time === turnedAt) return
      turnedAt = time
      for (let k = 0; k < cubes.count; k++) cubes.nodes[k]!.rotation.y = time * HALF_PI
    })
    return {
      onChange(values, key) {
        if (turned(key, 'count')) lay(Number(values.count))
        if (turned(key, 'pause')) stand(world, values)
        if (turned(key, 'groundGrid')) grid.setVisible(values.groundGrid === true)
      },
    }
  },
}
