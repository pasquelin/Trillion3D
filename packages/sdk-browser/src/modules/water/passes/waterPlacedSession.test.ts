// The water reads its bed at the nearest texel, and says where, in the images whose temporal pass takes the sample there (#1774): drawn
// smaller than the display, the update of that form compiled. Everywhere else — no water, the display's own size, no temporal pass, the
// images before it lands — it reads between four texels and the pass runs the programs it ran before.
import type {} from '../../../../../../bench/runner/harness/pageGlobals.d.ts'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { camera } from '../../../../../sdk-core/src/world/camera/index.ts'
import { flat, waterMaterial } from '../../../../../../tests/gpu/water/waterTargetSizePage.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { pageWorld, quietPage } from '../../../session/world/drawingWorld.fixture.ts'
import { WATER_AT } from '../waterLayout.ts'

const PLACED = / placed /
/** The pass that holds the bed beside something else. */
const HOLD = 'TAA_HOLD_PLACES'

/** What a world of a bed, under water or not, asks of its device over its images: the updates it runs, and whether the water's uniform
 *  asks for the nearest texel, image after image. */
async function played(
  t: TestContext,
  { water = true, scale = 0.5, temporal = true, copy = 1, vectors = true } = {},
) {
  const gpu = quietPage(t)
  const { device } = gpu
  const compiled = new Set<string>()
  const asked: number[] = []
  const module = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) => {
    if (descriptor.label && /^TAA_(UPDATE|HOLD)/.test(descriptor.label))
      compiled.add(descriptor.label)
    return module(descriptor)
  }
  // The texel that stands for the vectors where the bed's motion is not drawn.
  let still = false
  const texture = device.createTexture.bind(device)
  device.createTexture = (descriptor) => {
    still ||= descriptor.label === 'Trillion3D zero rg32uint'
    return texture(descriptor)
  }
  // The groups the pass that holds the bed binds, made at its first dispatch.
  let holds = 0
  const layouts = new Set<object>()
  const layoutOf = device.createBindGroupLayout.bind(device)
  device.createBindGroupLayout = (descriptor) => {
    const layout = layoutOf(descriptor)
    if (descriptor.label?.startsWith(HOLD)) layouts.add(layout)
    return layout
  }
  const groupOf = device.createBindGroup.bind(device)
  device.createBindGroup = (descriptor) => {
    if (layouts.has(descriptor.layout)) holds++
    return groupOf(descriptor)
  }
  const { queue } = device
  const write = queue.writeBuffer.bind(queue)
  queue.writeBuffer = (buffer, offset, data, ...rest) => {
    if (buffer.label === 'Trillion3D water view' && data instanceof Float32Array)
      asked.push(data[WATER_AT.refraction + 3]!)
    write(buffer, offset, data, ...rest)
  }
  const world = pageWorld(gpu, { pixelRatio: 1 } as never)
  t.after(() => world.dispose())
  await world.ready
  world.temporalAntialiasing = temporal
  world.renderScale = scale
  world.thinWater = {
    thinWaterRefractionDownsample: copy,
    ...(!vectors && { thinWaterVelocityOutputPass: 'none' }),
  }
  world.scene.add(flat(9, 9, [0, 0, 0], material.meshBasic({ color: [0.3, 0.3, 0.3] })))
  if (water) world.scene.add(flat(8, 8, [0, 0.5, 0], waterMaterial([0, 0, 0], 1.33)))
  world.camera = camera.perspective({ fov: 45 })
  world.camera.position.set(0, 1.25, 1.4)
  world.camera.lookAt(0, 0, 0)
  for (let n = 0; n < 60; n++) {
    await pause(4)
    world.render()
  }
  return { compiled: [...compiled], asked, holds, still }
}

test('drawn smaller than its display, the water reads the nearest texel once the pass takes it', async (t) => {
  const { compiled, asked, holds } = await played(t)
  assert.ok(
    compiled.some((label) => PLACED.test(label)),
    compiled.join(),
  )
  assert.ok(
    compiled.some((label) => label.startsWith(HOLD)),
    compiled.join(),
  )
  assert.equal(asked[0], 0, 'not before it is compiled')
  assert.equal(asked.at(-1), 1)
  assert.ok(holds > 0, 'the bed beside something else is held')
})

test('the bed is held where its motion is not drawn, and no vector is asked of its layers', async (t) => {
  const { holds, still } = await played(t, { vectors: false })
  assert.ok(holds > 0, 'beside something else')
  assert.ok(still, 'one texel stands for the vectors')
  assert.ok(!(await played(t)).still, 'the motion drawn, they are read')
})

test('over a copy smaller than the image, the water reads between four texels and says that it shows its bed', async (t) => {
  const { asked, holds } = await played(t, { copy: 2 })
  assert.equal(asked[0], 0, 'not before it is compiled')
  assert.equal(asked.at(-1), 2)
  assert.ok(holds > 0, 'the edge of a layer over it is looked for')
  const still = await played(t, { copy: 2, vectors: false })
  assert.equal(still.asked.at(-1), 2)
  assert.ok(still.holds > 0, 'the update reads that it shows its bed off what the pass lays')
})

for (const [name, options] of Object.entries<{
  water?: boolean
  scale?: number
  temporal?: boolean
}>({
  'without water': { water: false },
  "at the display's own size": { scale: 1 },
  'without a temporal pass': { temporal: false },
}))
  test(`${name}, the pass compiles no other update and the water reads between four texels`, async (t) => {
    const { compiled, asked } = await played(t, options)
    assert.deepEqual(
      compiled.filter((label) => PLACED.test(label) || label.startsWith(HOLD)),
      [],
    )
    assert.equal(asked.length > 0, options.water ?? true)
    assert.ok(asked.every((v) => v === 0))
  })
