// The fine grass laid by a step in the blades' image (`layPass.ts`, `bladesFrame.ts`): its pass is
// encoded while the push field holds a push alone, before the blades are drawn over it, held by a
// scissor to the box the field bends, its roughness the laid grass's; a variety that lies down
// none, or grows no fine grass, or whose terrain the cover leaves bare, lays none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { engineCameraAt } from '../../../../camera/engineCamera.ts'
import { encodeBlades, groundHeightAt, releaseBladesOfView } from './bladesFrame.ts'
import { blades, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { windSpeed } from './bladesFrameKit.fixture.ts'
import {
  GRASS_BLADES_LAY_PASS,
  grassLayProgram,
  layReach,
  writeGrassLay,
  writeLayCuts,
  type GrassLayDraw,
} from './layPass.ts'
import { GRASS_BLADES_DRAW_PASS } from './bladePass.ts'
import { GRASS_LAY, LAID_ROUGHNESS, LAY_ANGLES, LAY_SLACK, LAY_TILE } from './layWgsl.ts'
import { bladeSpace, createBladeSpace } from './blade.ts'
import { PUSH_FIELD_TEXEL } from './pushWgsl.ts'
import { UPRIGHT } from './pushers.ts'
import { invertMatrix4 } from '../../../../../../math/src/matrix/matrix4Inverse.ts'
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
    y = groundHeightAt(entry.samples, 24, 30) + 2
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
    node.position.set(24, groundHeightAt(entry.samples, 24, 26) + 0.2, 26)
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
  assert.equal(constant.a, LAID_ROUGHNESS * blades.blades.roughness)
  releaseBladesOfView(rt.gpu)
})

test('on a terrain scaled up, the laid blades are written in its own metres, the eye taken into its tile there', () => {
  const words = new Float32Array(GRASS_LAY.words)
  const draw = {
    layUniform: { words: { f: words, i: new Int32Array(words.buffer) }, send() {} },
    layRect: new Float64Array(4),
    layRoughness: 0,
    ground: undefined,
  } as unknown as GrassLayDraw
  const identity = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const frame = {
    clipToEye: identity,
    worldToClip: identity,
    eyeWorld: [9000.5, 12, -3000.25],
    size: [64, 48] as const,
  }
  const box = Float64Array.from([-0.5, -0.5, 0.5, 0.5, 0.5, 0.9])
  const { at } = GRASS_LAY,
    { width, height } = blades.blades
  for (const scale of [1, 2, 0.5]) {
    const m = Float64Array.from([scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, 100, 0, -50, 1]),
      inverse = new Float64Array(16),
      space = createBladeSpace()
    invertMatrix4(inverse, m)
    assert.ok(bladeSpace(space, m))
    assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box))
    const near = (got: number, want: number) =>
      assert.ok(
        Math.abs(got - want) <= 1e-6 * Math.max(1, Math.abs(want)),
        `${got} ≠ ${want} at ×${scale}`,
      )
    near(words[at.blade]!, (width[0] + width[1]) / 2 / scale)
    near(words[at.blade + 1]!, (height[0] + height[1]) / 2 / scale)
    // The eye in the terrain's metres: its tile's index whole, its place in it under a tile.
    const eye = [(9000.5 - 100) / scale, 12 / scale, (-3000.25 + 50) / scale]
    for (const [c, a] of [
      [0, 0],
      [2, 1],
    ] as const) {
      const tile = words[at.eyeTile + a]!,
        rest = words[at.eyeLocal + c]!
      assert.ok(Number.isInteger(tile) && rest >= 0 && rest < LAY_TILE)
      near(tile * LAY_TILE + rest, eye[c]!)
    }
    near(words[at.eyeLocal + 1]!, eye[1]!)
    // A surface off the ground by `LAY_SLACK` of the world's metres is its own: the terrain's.
    near(words[at.blade + 3]!, LAY_SLACK / scale)
  }
})

test('the cuts the eye’s tile adds to the laid blades are counted where the tile or the blades’ size moved, and only there', () => {
  const words = new Float32Array(GRASS_LAY.words),
    signed = new Int32Array(words.buffer)
  const draw = {
    layUniform: { words: { f: words, i: signed }, send() {} },
    layRect: new Float64Array(4),
    layRoughness: 0,
    ground: undefined,
  } as unknown as GrassLayDraw
  const identity = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const eye = [7040.5, 3, -6811.25]
  const frame = {
    clipToEye: identity,
    worldToClip: identity,
    eyeWorld: eye,
    size: [64, 48] as const,
  }
  const box = Float64Array.from([-0.5, -0.5, 0.5, 0.5, 0.5, 0.9])
  const inverse = Float64Array.from(identity),
    space = createBladeSpace()
  assert.ok(bladeSpace(space, identity))
  const { at } = GRASS_LAY,
    cuts = (from: number) => [...words.subarray(from, from + 4 * LAY_ANGLES)]
  /** The cuts `writeLayCuts` counts for the words' own tile and blades. */
  const counted = () => {
    const want = { f: new Float32Array(GRASS_LAY.words), i: new Int32Array(GRASS_LAY.words) }
    writeLayCuts(
      want,
      words[at.eyeTile]!,
      words[at.eyeTile + 1]!,
      words[at.blade]!,
      words[at.blade + 1]!,
    )
    return want
  }
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box))
  let want = counted()
  assert.deepEqual(
    [...signed.subarray(at.cutWhole, at.cutWhole + 4 * LAY_ANGLES)],
    [...want.i.subarray(at.cutWhole, at.cutWhole + 4 * LAY_ANGLES)],
  )
  assert.deepEqual(cuts(at.cutPart), [...want.f.subarray(at.cutPart, at.cutPart + 4 * LAY_ANGLES)])
  assert.ok(signed.subarray(at.cutWhole, at.cutWhole + 4 * LAY_ANGLES).some((n) => n !== 0))
  // A step within the tile: the cuts left as they were, not counted again.
  words[at.cutPart] = -1
  eye[0] = 7041.75
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box))
  assert.equal(words[at.cutPart], -1, 'not counted again within the tile')
  // Into the next tile: counted again for it.
  eye[0] = 7040.5 + LAY_TILE
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box))
  want = counted()
  assert.deepEqual(cuts(at.cutPart), [...want.f.subarray(at.cutPart, at.cutPart + 4 * LAY_ANGLES)])
  // Blades of another size, in the same tile: counted again.
  words[at.cutPart] = -1
  const wider = { ...blades, blades: { ...blades.blades, width: [0.01, 0.02] } }
  assert.ok(writeGrassLay(draw, wider as CheckedBlades, frame, { inverse, space }, box))
  want = counted()
  assert.deepEqual(cuts(at.cutPart), [...want.f.subarray(at.cutPart, at.cutPart + 4 * LAY_ANGLES)])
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
