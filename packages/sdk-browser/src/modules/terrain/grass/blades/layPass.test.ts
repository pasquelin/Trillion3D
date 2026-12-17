// The fine grass laid by a step in the blades' image (`layPass.ts`, `bladesFrame.ts`): its pass is
// encoded while the push field holds a push alone, before the blades are drawn over it, held by a
// scissor to the box the field bends, its roughness the laid grass's; a variety that lies down
// none, or grows no fine grass, or whose terrain the cover leaves bare, lays none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { engineCameraAt } from '../../../../camera/engineCamera.ts'
import { encodeBlades, releaseBladesOfView } from './bladesFrame.ts'
import { localHeight } from '../../ground.ts'
import { blades, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { windSpeed } from './bladesFrameKit.fixture.ts'
import { GRASS_BLADES_LAY_PASS, grassLayProgram, layReach } from './layPass.ts'
import { GRASS_BLADES_DRAW_PASS } from './bladePass.ts'
import { bladeRoughness } from './blade.ts'
import { PUSH_FIELD_TEXEL } from './pushWgsl.ts'
import { UPRIGHT } from './pushers.ts'
import type { CheckedBlades } from '../grassOptions.ts'

type Recorded = {
  commands: string[]
  passes: { label?: string; commands: [string, unknown[]][] }[]
}

/** A still session of a variety on the hills, the lay's program ready, and its next image. */
async function meadow(variety: CheckedBlades = blades) {
  const { store, entry } = grassOn()
  entry.variety = variety
  const kit = session(store)
  await ready(kit.device)
  await grassLayProgram(kit.device).prepare()
  windSpeed(kit.rt, 0)
  // The fixture's camera stands under these hills: this one 2 m over the ground 4 m behind the
  // step, looking down at it.
  const a = -0.3,
    y = localHeight(entry.samples, 24, 30) + 2
  const world = [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0]
  const cam = engineCameraAt([...world, 24, y, 30, 1], {
    fov: 60,
    aspect: 4 / 3,
    near: 0.1,
    far: 1000,
    zoom: 1,
  })
  const commands = (kit.fake as unknown as Recorded).commands
  /** The image's render passes, by label. */
  const image = (seconds = 1 / 60) => {
    kit.clock[0] += seconds
    nextImage(kit.rt)
    const from = commands.length
    encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
    return commands.slice(from).filter((c) => c.startsWith('render '))
  }
  /** A node of half a metre's reach set on the grass at (24, 26), pushing it. */
  const tread = () => {
    const node = new Group()
    node.position.set(24, localHeight(entry.samples, 24, 26) + 0.2, 26)
    node.updateWorldMatrix(true, false)
    entry.pushers.add(node, { radius: 0.5 })
    return node
  }
  return { ...kit, entry, image, tread }
}

const LAY = `render ${GRASS_BLADES_LAY_PASS}`,
  DRAW = `render ${GRASS_BLADES_DRAW_PASS}`

test('the fine grass is laid while a push is held, before the blades are drawn, and no more once the wake stands up', async () => {
  const { rt, entry, image, tread } = await meadow()
  assert.ok(!image().includes(LAY), 'no step, no pass')
  const node = tread()
  image()
  node.position.x += 0.05
  node.updateWorldMatrix(true, false)
  const trodden = image()
  assert.ok(trodden.includes(LAY), 'laid under a step')
  assert.ok(trodden.indexOf(LAY) < trodden.indexOf(DRAW), 'before the blades are drawn')
  entry.pushers.remove(node)
  let seconds = 0,
    laid = true
  while (laid && seconds < 10) {
    seconds += 1 / 30
    laid = image(1 / 30).includes(LAY)
  }
  // The default variety stands again 5 s after a step (`trampleDuration`): the field's floor
  // then (`stepPushField`), a frame or so after.
  assert.ok(!laid && seconds > 4.8 && seconds < 5.3, `laid for ${seconds.toFixed(2)} s`)
  releaseBladesOfView(rt.gpu)
})

test('a variety that lies down none, or grows no fine grass, lays none', async () => {
  for (const variety of [
    { ...blades, groundCover: 0 },
    { ...blades, blades: { ...blades.blades, trampleDepth: 0 } },
  ] as CheckedBlades[]) {
    const { rt, image, tread } = await meadow(variety)
    const node = tread()
    image()
    node.position.x += 0.05
    node.updateWorldMatrix(true, false)
    assert.ok(!image().includes(LAY))
    releaseBladesOfView(rt.gpu)
  }
})

test('a variety of blades of no width or no length lays no fine grass: no streak to draw', async () => {
  for (const variety of [
    { ...blades, blades: { ...blades.blades, width: [0, 0] } },
    { ...blades, blades: { ...blades.blades, height: [0, 0] } },
  ] as CheckedBlades[]) {
    const { rt, image, tread } = await meadow(variety)
    const node = tread()
    image()
    node.position.x += 0.05
    node.updateWorldMatrix(true, false)
    assert.ok(!image().includes(LAY))
    releaseBladesOfView(rt.gpu)
  }
})

test('a terrain the ground cover leaves bare lays no fine grass under a step: it holds none', async () => {
  const { rt, entry, image, tread } = await meadow()
  entry.covered = false
  const node = tread()
  image()
  node.position.x += 0.05
  node.updateWorldMatrix(true, false)
  assert.ok(!image().includes(LAY), 'its blades bend, no fine grass is laid')
  entry.covered = true
  node.position.x += 0.05
  node.updateWorldMatrix(true, false)
  assert.ok(image().includes(LAY), 'covered again, laid')
  releaseBladesOfView(rt.gpu)
})

test("the lay's pass is held to the bent box and lays the laid grass's roughness", async () => {
  const { rt, fake, image, tread } = await meadow()
  const node = tread()
  image()
  node.position.x += 0.05
  node.updateWorldMatrix(true, false)
  image()
  const pass = (fake as unknown as Recorded).passes.findLast(
    (p) => p.label === GRASS_BLADES_LAY_PASS,
  )
  assert.ok(pass, 'a lay pass recorded')
  const { commands } = pass
  const scissor = commands.find(([name]) => name === 'setScissorRect')?.[1] as number[]
  const constant = commands.find(([name]) => name === 'setBlendConstant')?.[1][0] as {
    a: number
  }
  assert.ok(scissor, 'a scissor set')
  // The step's half metre about (24, 26), seen from 2 m above (24, 30): far less than the image.
  assert.ok(scissor[2]! * scissor[3]! < 64 * 48, `${scissor} smaller than the image`)
  assert.ok(scissor[2]! > 0 && scissor[3]! > 0)
  assert.equal(constant.a, bladeRoughness(blades.blades.roughness, 1))
  assert.ok(constant.a > blades.blades.roughness, 'rougher than its blades standing')
  releaseBladesOfView(rt.gpu)
})

test('the pass reaches a texel of the field past its bent box along x and z: the push is read between texels, and bends the grass that far', () => {
  const out = new Float64Array(4)
  const bent = Float64Array.from([10, -4, 12.5, -1])
  assert.equal(layReach(out, bent), out)
  assert.deepEqual(
    [...out],
    [10 - PUSH_FIELD_TEXEL, -4 - PUSH_FIELD_TEXEL, 12.5 + PUSH_FIELD_TEXEL, -1 + PUSH_FIELD_TEXEL],
  )
  assert.deepEqual([...bent], [10, -4, 12.5, -1], 'the field’s own box kept')
  // A field all upright reaches none.
  layReach(out, UPRIGHT)
  assert.ok(!(out[0]! <= out[2]!) && !(out[1]! <= out[3]!))
})
