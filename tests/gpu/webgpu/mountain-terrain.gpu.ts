// The generated mountain watershed drawn whole by the WebGPU page raster: seen from straight above,
// where no slope hides another, its exact leaves (`pixelError` 0) draw all its 18 592 triangles over
// the image; seen from its slope, as the engine cuts it, the landscape fills the image, the river
// visible through its valley, the lighting and the material strata telling surfaces apart. The scene
// is the repository's own fixture, compiled by the bench runner before the proofs run.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MIB } from '../../../packages/math/src/constants.ts'
import { openTestScene, type TestScene } from '../../kit/device/renderHarness.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { settle } from '../world/proofWorld.ts'
import { FIXED_EXPOSURE } from '../frame/facingWorld.ts'

/** What the held image shows: pixels off the background, river pixels among them, and how many
 *  colour buckets (4 bits a channel) the visible ones fall in. */
function readLandscape(pixels: Uint8Array) {
  const colors = new Set<number>()
  const background = pixels.slice(0, 3)
  let visible = 0,
    river = 0
  for (let index = 0; index < pixels.length; index += 4) {
    const [red, green, blue] = pixels.subarray(index, index + 3)
    const distance =
      Math.abs(red - background[0]) +
      Math.abs(green - background[1]) +
      Math.abs(blue - background[2])
    if (distance <= 24) continue
    visible++
    colors.add(((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4))
    if (blue > red * 1.3 && blue > green * 1.15) river++
  }
  return { visible, river, colorBuckets: colors.size }
}

test(
  'the mountain watershed draws every leaf from above, and from its slope its river and strata',
  { timeout: 120_000 },
  async () => {
    const errors: string[] = []
    /** The terrain from `position` towards `target`, held, in a canvas of its own (`id`): its
     *  metrics, its image's size and reading. The exposure is fixed: the image is held once it has
     *  come to what the lit terrain asks, and a fixed one is there from the first image. */
    const view = async (
      id: string,
      position: [number, number, number],
      target: [number, number, number],
      options?: TestScene['options'],
    ) => {
      const world = await openTestScene({
        id,
        width: 900,
        height: 620,
        pixelRatio: 2,
        folder: 'tests/fixtures/scenes/mountain-terrain',
        texturePoolBytes: 64 * MIB,
        position,
        target,
        options: { ...FIXED_EXPOSURE, ...options },
      })
      try {
        const metrics = await settle(world)
        return {
          metrics,
          size: [world.canvas.width, world.canvas.height],
          ...readLandscape(new Uint8Array(await world.capture())),
        }
      } finally {
        await world.dispose()
      }
    }
    const [above, reading] = await runOnDawn(
      async () => [
        // A hair off the vertical: a view straight down has no up.
        await view('terrain-above', [0, 60, 0.01], [0, 0, 0], { pixelError: 0 }),
        await view('terrain-proof', [10.5, 8.2, 12.5], [0, 1.1, 0]),
      ],
      null,
      errors,
    )
    const drawn = above.metrics?.drawnTriangles
    console.log(
      JSON.stringify({
        ...reading,
        metrics: undefined,
        above: { ...above, metrics: undefined, drawn },
      }),
    )
    assert.deepEqual(errors, [])
    assert.ok(above.metrics && reading.metrics, 'the images are held')
    assert.equal(drawn, 18592, 'from above, every leaf is drawn')
    assert.ok(above.visible > 150_000, 'from above, the landscape occupies the image')
    assert.deepEqual(reading.size, [1800, 1240])
    assert.ok(reading.visible > 150_000, 'the landscape occupies a meaningful image area')
    assert.ok(reading.river > 8, 'the river remains visible through the mountain valley')
    assert.ok(reading.colorBuckets > 24, 'lighting and material strata remain visually distinct')
  },
)
