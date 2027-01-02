// The image of a scene that holds thin water, drawn at a size whose sides are no multiple of eight, lies in the
// corner of targets made larger (`renderExtent`, `renderAllocation`). On the kit's device, over the shapes of the
// water that change its passes: every attachment of a pass has one size, a copy of a depth texture covers the
// whole of it, both as WebGPU demands, and every draw of the water over a target of the image's size is held to the
// image (its viewport). The uniform its programs read says where the image lies: a fraction of the image, times
// what it says, lands on the image's own texel of the copy, never in the margin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { waterSession } from './waterSession.fixture.ts'
import { waterTileRect } from './waterShown.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import { WATER_AT } from './waterLayout.ts'
import { watchPasses } from './waterPasses.fixture.ts'
import { WATER_MASK_PASS, WATER_TILES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { waterFogCopy } from './passes/waterFogCopy.ts'
import { openWaterFrame } from './passes/waterFrame.ts'
import { encodeCloudsBehindWater, encodeColourCopy } from './passes/waterPassPhases.ts'
import { encodeTileList } from './passes/waterDepthPhases.ts'
import { waterViewOf, type WaterView } from './waterView.ts'

/** A culling that has the refraction's mask drawn. */
const MASKED = { thinWaterRefractionCulling: true, thinWaterRefractionFresnelCulling: 0.5 }
interface Shape {
  viewport: [number, number]
  /** A half where it names none. */
  scale?: number
  drawn: number[]
  /** `ALLOCATED` where it names none. */
  targets?: number[]
  settings: Record<string, unknown>
}
/** The display, and the scale the image is drawn at in it: 46 × 38 in targets of 48 × 40, then 45 × 37; and a display of odd sides the targets
 *  stop at. */
const SHAPES: readonly Shape[] = [
  { viewport: [92, 76], drawn: [46, 38], settings: {} },
  { viewport: [90, 74], drawn: [45, 37], settings: {} },
  { viewport: [90, 74], drawn: [45, 37], settings: { thinWaterRefractionDownsample: 2 } },
  { viewport: [90, 74], drawn: [45, 37], settings: { thinWaterDepthPrepass: false } },
  { viewport: [90, 74], drawn: [45, 37], settings: MASKED },
  {
    viewport: [45, 37],
    scale: 0.92,
    drawn: [42, 35],
    targets: [45, 37],
    settings: { ...MASKED, thinWaterRefractionDownsample: 2 },
  },
]
const ALLOCATED = [48, 40]

for (const { viewport, scale = 0.5, drawn, targets: made = ALLOCATED, settings } of SHAPES)
  test(`thin water drawn at ${drawn.join(' × ')} in targets of ${made.join(' × ')}: ${JSON.stringify(settings)}`, async () => {
    const session = waterSession(settings, true, undefined, {
      viewport,
      renderScale: scale,
    })
    const { passes, partial } = watchPasses(session.gpu.device)
    try {
      await session.backend.prepare()
      await session.draw(4)
      const { gpu, blendState } = session.rt
      assert.deepEqual([...gpu.targetSize], drawn)
      assert.deepEqual([...gpu.allocatedSize], made)
      assert.deepEqual(partial, [], 'a depth texture is copied whole')
      const uneven = passes.filter(({ sizes }) => new Set(sizes.map(String)).size > 1)
      assert.deepEqual(uneven, [], 'the attachments of a pass have one size')

      const water = passes.filter(({ label }) => label.startsWith('Trillion3D water'))
      assert.ok(water.length > 3, 'the water is drawn')
      assert.equal(
        water.some(({ label }) => label === WATER_MASK_PASS),
        !!settings.thinWaterRefractionCulling,
        'the mask is drawn where a culling asks it',
      )
      const targets = blendState.waterTargets!,
        copy = drawn.map((side) => Math.ceil(side / targets.factor))
      for (const { label, sizes, viewports } of water) {
        const held = sizes[0]![0] === made[0] ? drawn : copy
        assert.deepEqual(viewports, [[0, 0, ...held]], `${label} is held to the image`)
      }

      const words = targets.paramWords,
        ints = targets.paramInts
      assert.deepEqual([...ints.subarray(WATER_AT.tiles, WATER_AT.tiles + 4)], [6, 5, ...drawn])
      for (const axis of [0, 1]) {
        // The centre of the image's pixel, as a fraction of the image, then as a texel of the copy's texture.
        const texelOf = (pixel: number) =>
          ((pixel + 0.5) / drawn[axis]!) *
          words[WATER_AT.scene + axis]! *
          words[WATER_AT.scene + 2 + axis]! *
          (axis ? targets.sceneColor.height : targets.sceneColor.width)
        for (let pixel = 0; pixel < drawn[axis]!; pixel++)
          assert.equal(Math.floor(texelOf(pixel)), Math.floor(pixel / targets.factor))
        // The gather at the safe range's end reads the image's last texel, not the one after it.
        const last = words[WATER_AT.bounds + 2 + axis]! * words[WATER_AT.scene + axis]!
        assert.ok(
          Math.floor(last - 0.5) + 1 <= copy[axis]! - 1,
          'the last gather stays in the image',
        )
      }
    } finally {
      await session.close()
    }
  })

test('what is laid on the copy of the scene, and the tiles, cover the image alone in targets a scale left larger', async () => {
  const session = waterSession(
    { thinWaterRefractionDownsample: 2, thinWaterUnderwaterFogWhenCameraIsAboveWater: true },
    true,
    undefined,
    { viewport: [256, 160], renderScale: 1 / 2 },
    MEMBERS.water,
  )
  const { dispatched } = watchPasses(session.gpu.device)
  try {
    await session.backend.prepare()
    await session.draw(4)
    const { rt } = session,
      device = rt.gpu.device!
    // The image of a lower scale in the targets in place: 128 × 80 made, 67 × 21 drawn.
    rt.gpu.targetSize = [67, 21]
    const laid: Record<string, unknown[]> = {}
    const note =
      (what: string) =>
      (...args: unknown[]) =>
        void (laid[what] = args)
    Object.assign(rt.gpu, {
      fogSphere: { plan: { count: 1 } },
      clouds: { deferred: { stage: 'water', behindWater: note('clouds') }, dispose: () => {} },
    })
    const view = waterViewOf(rt) as WaterView
    view.stage = 'after'
    view.intersection = 'possibly'
    const frame = openWaterFrame(rt, device, device.createCommandEncoder())!
    assert.deepEqual([frame.targets.width, frame.targets.height], [128, 80])
    const calls: [string, ...unknown[]][] = []
    const pass = new Proxy({} as GPURenderPassEncoder, {
      get:
        (_, name: string) =>
        (...args: unknown[]) =>
          void calls.push([name, ...args]),
    })
    const encoder = { beginRenderPass: () => pass } as unknown as GPUCommandEncoder
    const fogCopy = waterFogCopy(rt, device)
    assert.ok(fogCopy, 'its programs landed with the water, though the image shows no fog')
    assert.equal(encodeColourCopy({ ...frame, encoder, fogCopy }), 2)
    const viewports = calls.filter(([name]) => name === 'setViewport')
    assert.deepEqual(viewports, [['setViewport', 0, 0, 34, 11, 0, 1]], 'the scene, then its fog')
    assert.equal(calls.filter(([name]) => name === 'end').length, 1, 'in one pass')
    assert.equal(encodeCloudsBehindWater(frame), 1)
    assert.deepEqual(laid.clouds!.slice(-3), [34, 11, 2], 'the clouds')
    delete dispatched[WATER_TILES_PASS]
    assert.equal(encodeTileList(frame), 3)
    const [x, y, endX, endY] = waterTileRect(rt) as unknown as [number, number, number, number]
    assert.ok(endX > x && endX <= 9 && endY > y && endY <= 3)
    // The image is 9 × 3 tiles of eight pixels: those the water may stand on, then 2 × 1 groups of eight tiles, then the arguments of the list.
    assert.deepEqual(dispatched[WATER_TILES_PASS], [
      [endX - x, endY - y, 1],
      [2, 1, 1],
      [1, 1, 1],
    ])
  } finally {
    await session.close()
  }
})
