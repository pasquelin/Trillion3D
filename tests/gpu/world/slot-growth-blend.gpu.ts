// A transparent surface drawn while the running cut takes more slots (`geometry/dag/slotGrowth.ts`),
// in a world cut in cells: a crowd of glass-like cubes seen from past its edge, then from its middle.
// The blended pass reads its cells' states in the cut's cold words, which the growth puts in another
// texture and then destroys: no command names the old one, and the image is that of the same crowd in
// a session whose cut has a place for every actor from its open, which grows none.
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

/** An actor for each cell of 16 m, loaded within 48 m on the ground plane, in place of the cubes past
 *  16 m: some four from the crowd's edge, some thirty from its middle. */
const HLOD: HlodOptions = {
  layers: [
    {
      ...{ name: 'near', builder: 'merge', cellSize: 16, loadingRange: 48 },
      ...{ lodSelection: 'lowest', mergeMaterials: false },
    },
  ],
  default: 'near',
}

/** Ninety-six hundred cubes half their light passes through, a metre apart. */
const glassCrowd = () =>
  crowdModel(
    'crowd-glass',
    96,
    100,
    [0.2, 0.55, 0.85, 0.5],
    'qem-endpoints',
    { alphaMode: 'BLEND' },
    HLOD,
    { cellSize: 16, loadingRange: 16 },
  )

const poseAt = (position: [number, number, number]): CameraPose => ({
  position,
  target: [0, 0, 0],
  fov: 55,
  near: 0.1,
  far: 2000,
})
/** Past the crowd's edge, few of its cells in range, then in its middle. */
const EDGE = poseAt([0, 9, 106])
const AMONG = poseAt([0, 9, 16])

/** The crowd seen from its edge, then from its middle, in a cut that keeps slots for `slotFloor`
 *  clusters at least (the engine's own floor without): the slots before and after, how many images
 *  were drawn while more were made, the actors left waiting, and the two images. */
async function comeNear(slotFloor: number | undefined) {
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
    world.setPose(EDGE)
    await world.awaitPages()
    const held = [await settle(world, EDGE)]
    const cut = () => runtime()!.run.gpuSelection!
    const slots = () => cut().cutTables()!.slots?.count ?? 0
    const before = slots(),
      edge = await imageOf()
    // Drawn at each step of the way: the growth lands between two of these images.
    let growing = 0
    for (let step = 1; step <= 120; step++) {
      const at = step / 120
      await animationFrame()
      world.render(poseAt([0, 9, 106 + at * (16 - 106)]))
      growing += Number(!!cut().growing)
    }
    await world.awaitPages()
    held.push(await settle(world, AMONG))
    return {
      slots: [before, slots()],
      growing,
      waiting: cut().seats?.waiting ?? 0,
      held: held.every((metrics) => metrics !== null),
      edge,
      among: await imageOf(),
    }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

test('a transparent crowd is drawn whole while its cut takes more slots', async () => {
  const errors: string[] = []
  const grown = await runOnDawn(comeNear, 64, errors),
    whole = await runOnDawn(comeNear, undefined, errors)
  assert.deepEqual(errors, [], 'no page error')
  console.log(JSON.stringify({ slots: [grown.slots, whole.slots], growing: grown.growing }))
  assert.ok(grown.held && whole.held, 'both views held')
  assert.ok(grown.slots[0] > 0 && grown.slots[1] > grown.slots[0], 'the cut took more slots')
  assert.ok(grown.growing > 0, 'images were drawn while they were made')
  assert.equal(grown.waiting, 0, 'every loaded actor sits')
  assert.equal(whole.slots[1], whole.slots[0], 'the world opened whole has room for every actor')
  assertApart(apartOfImages(grown.among, whole.among))
  assert.throws(
    () => assertApart(apartOfImages(grown.edge, whole.among)),
    'the crowd seen from among it lies beyond the bounds',
  )
})
