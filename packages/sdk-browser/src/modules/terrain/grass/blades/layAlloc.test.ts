// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { settingsWritten } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { engineCameraAt } from '../../../../camera/engineCamera.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import { encodeBlades, releaseBladesOfView } from './bladesFrame.ts'
import { localHeight } from '../../ground.ts'
import { blades, grassOn, ready, session } from './bladesFrame.fixture.ts'
import { GRASS_BLADES_LAY_PASS, grassLayProgram } from './layPass.ts'

/**
 * Images of the blades of `variety` under a walker, image after image — the push field stepped, and
 * where the variety lays its fine grass (`layPass.ts`), the bent box over the ground found, its
 * uniform and scissor written, its group found again, its pass encoded —: the bytes they grew by
 * over `SAMPLES` images, the lay's passes begun while measured, the groups and buffers made.
 */
async function walk(variety: CheckedBlades) {
  const { store, entry } = grassOn()
  entry.variety = variety
  const { fake, device, rt, clock } = session(store)
  await ready(device)
  await grassLayProgram(device).prepare()
  device.queue.writeBuffer = () => {}
  device.queue.writeTexture = () => {}
  let laid = 0
  const quiet = {
    setPipeline() {},
    setBindGroup() {},
    setViewport() {},
    setScissorRect() {},
    setBlendConstant() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    draw() {},
    drawIndirect() {},
    end() {},
  }
  const encoder = {
    clearBuffer() {},
    beginComputePass: () => quiet,
    beginRenderPass: (pass: GPURenderPassDescriptor) => {
      if (pass.label === GRASS_BLADES_LAY_PASS) laid++
      return quiet
    },
  } as unknown as GPUCommandEncoder
  ;(rt.vis.gpuHiz as unknown as { encodeFromDepth: unknown }).encodeFromDepth = () => true
  ;(rt.context as { windGustFrequency?: number }).windGustFrequency = 0
  settingsWritten(rt.context)
  // A camera 2 m over the ground, looking down at a walker 4 m ahead of it, both walking along x.
  const a = -0.3
  const world = [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0]
  const y = localHeight(entry.samples, 24, 30) + 2
  const cam = engineCameraAt([...world, 24, y, 30, 1], {
    fov: 60,
    aspect: 4 / 3,
    near: 0.1,
    far: 1000,
    zoom: 1,
  })
  const node = new Group()
  node.position.set(24, localHeight(entry.samples, 24, 26) + 0.2, 26)
  node.updateWorldMatrix(true, false)
  entry.pushers.add(node, { radius: 0.5 })
  const timing = rt.timing as { mainImage: number },
    run = rt.run as { images: number; viewImages: number }
  let step = 0
  const image = () => {
    clock[0] += 1 / 60
    timing.mainImage++
    run.images++
    run.viewImages++
    // Back and forth over two metres, never on a whole metre.
    step++
    const x = 24 + Math.sin(step * 0.0137) * 1.03
    node.position.x = x
    node.updateWorldMatrix(true, false)
    cam.eye[0] = x
    encodeBlades(rt, device, encoder, cam)
  }
  // The field's groups, made once each of its textures' pairings is first met (`pushReadGroup`).
  for (let k = 0; k < 8; k++) image()
  const groups = fake.bindGroups.length,
    buffers = fake.buffers.length,
    before = laid
  const bytes = grown(image, [encodeBlades])
  const made = { groups: fake.bindGroups.length - groups, buffers: fake.buffers.length - buffers }
  releaseBladesOfView(rt.gpu)
  return { bytes, laid: laid - before, made }
}

// The walker alone is measured too, the floor: the pushers' gathering boxes the numbers it hands
// the ground's reader (`PusherSources.groundAt`), the push field's to answer for, not the lay's.
test('an image that lays the fine grass under a walker allocates nothing past the walker', async () => {
  // The floor's variety made as the world's are (`checkedGrass`): one shape for both, as a world's
  // varieties have.
  const bare = checkedGrass(
    { layer: 'grass', varieties: [{ groundCover: 0, blades: {} } as never] },
    [{ name: 'rock' }, { name: 'grass' }],
  ).blades[0] as CheckedBlades
  // The lay first: a session the process ran before leaves the sites it shares with this one
  // seeing two of each object, which boxes a number or two an image no single session boxes.
  const lay = await walk(blades)
  const floor = await walk(bare)
  assert.equal(floor.laid, 0, 'the floor lays none')
  assert.ok(lay.laid > SAMPLES, `laid at every image: ${lay.laid}`)
  assert.deepEqual(lay.made, { groups: 0, buffers: 0 }, 'no group nor buffer made')
  assert.ok(
    lay.bytes - floor.bytes < SAMPLES,
    `${lay.bytes} bytes over ${SAMPLES} images, the walker's ${floor.bytes}`,
  )
})
