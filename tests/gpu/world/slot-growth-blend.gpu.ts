// A transparent surface drawn while the running cut takes more slots (`geometry/dag/slotGrowth.ts`), in
// a world cut in cells: a crowd of glass-like cubes seen from above its cells' ranges, then from among
// them. The blended pass reads its cells' states in the cut's cold words, which the growth puts in
// another texture and then destroys: no command names the old one, and the image is that of the same
// crowd in a session whose cut packs every actor whole, which grows none.
//
//   node bench/dawn/proofs.ts tests/gpu/world/slot-growth-blend.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import type { CameraPose } from '../../../packages/sdk-core/src/contracts/base.ts'
import type { HlodOptions } from '../../../packages/sdk-core/src/contracts/hlodOptions.ts'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import { measurementSdk, proofCanvas } from '../../kit/device/renderHarness.ts'
import { assertApart } from './appendCases.ts'
import { apartOfImages, type Image } from './appendProof.ts'
import { crowdModel } from './generatedModels.ts'
import { settle } from './proofWorld.ts'

const [WIDTH, HEIGHT] = [320, 240]

/** Small cells, so that a few steps of the camera load many: an actor each, under one of 32 m. */
const HLOD: HlodOptions = {
  layers: [
    { name: 'near', builder: 'instanced', parent: 'far', cellSize: 8, loadingRange: 32 },
    {
      name: 'far',
      builder: 'merge',
      cellSize: 32,
      loadingRange: 4096,
      lodSelection: 'lowest',
      mergeMaterials: false,
    },
  ],
  default: 'near',
}

/** Twenty-four hundred cubes half their light passes through, a metre apart. */
const glassCrowd = () =>
  crowdModel(
    'crowd-glass',
    48,
    50,
    [0.2, 0.55, 0.85, 0.5],
    'qem-endpoints',
    { alphaMode: 'BLEND' },
    HLOD,
  )

const poseAt = (position: [number, number, number]): CameraPose => ({
  position,
  target: [0, 0, 0],
  fov: 55,
  near: 0.1,
  far: 2000,
})
/** Past the range of every near cell, then among them. */
const ABOVE = poseAt([0, 300, 1])
const AMONG = poseAt([0, 9, 16])

/** The crowd seen from above, then from among it, its cut's slots at `slotFloor` clusters at least (the
 *  engine's own without): the slots before and after, the images drawn while more were made, the
 *  blended draws of the last one, and the two images. */
async function descend(slotFloor: number | undefined) {
  const { openMeasuredWorld } = await measurementSdk()
  const { factory, runtime } = runtimeKeepingEngine()
  const canvas = proofCanvas(`slot-growth-blend-${slotFloor}`)
  const world = await openMeasuredWorld(canvas, {
    manifestUrl: glassCrowd(),
    scope: 'full',
    interactive: false,
    width: WIDTH,
    height: HEIGHT,
    pixelRatio: 1,
    pixelError: 0,
    temporalAntialiasing: false,
    freezeTemporalSequences: true,
    engine: factory,
    slotFloor,
  })
  const imageOf = async (): Promise<Image> => ({
    body: Buffer.from(new Uint8Array(await world.capture())),
    w: WIDTH,
    h: HEIGHT,
  })
  try {
    world.addLight(SUN)
    world.setPose(ABOVE)
    await world.awaitPages()
    const held = [await settle(world, ABOVE)]
    const cut = () => runtime()!.run.gpuSelection!
    const slots = () => cut().cutTables()!.slots?.count ?? 0
    const before = slots(),
      above = await imageOf()
    // Drawn at each step of the way: the growth lands between two of these images.
    let growing = 0
    for (let step = 1; step <= 120; step++) {
      const at = step / 120
      await animationFrame()
      world.render(poseAt([0, 300 + at * (9 - 300), 1 + at * (16 - 1)]))
      growing += Number(!!cut().growing)
    }
    await world.awaitPages()
    held.push(await settle(world, AMONG))
    return {
      slots: [before, slots()],
      growing,
      waiting: cut().seats?.waiting ?? 0,
      held: held.every((metrics) => metrics !== null),
      above,
      among: await imageOf(),
    }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

test('a transparent crowd is drawn whole while its cut takes more slots', async () => {
  const errors: string[] = []
  const grown = await runOnDawn(descend, 64, errors),
    whole = await runOnDawn(descend, undefined, errors)
  assert.deepEqual(errors, [], 'no command names a table let go')
  console.log(JSON.stringify({ slots: [grown.slots, whole.slots], growing: grown.growing }))
  assert.ok(grown.held && whole.held, 'both views held')
  assert.ok(grown.slots[0] > 0 && grown.slots[1] > grown.slots[0], 'the cut took more slots')
  assert.ok(grown.growing > 0, 'images were drawn while they were made')
  assert.equal(grown.waiting, 0, 'every loaded actor sits')
  assert.deepEqual(whole.slots, [0, 0], 'the reference packs every actor')
  assertApart(apartOfImages(grown.among, whole.among))
  assert.throws(
    () => assertApart(apartOfImages(grown.above, whole.among)),
    'the crowd seen from among it lies beyond the bounds',
  )
})
