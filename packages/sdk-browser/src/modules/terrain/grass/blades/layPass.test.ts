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
import {
  GRASS_BLADES_LAY_PASS,
  grassLayProgram,
  layDrawnReach,
  layReach,
  writeGrassLay,
  writeLayCuts,
  type GrassLayDraw,
} from './layPass.ts'
import { GRASS_BLADES_DRAW_PASS } from './bladePass.ts'
import { GRASS_LAY, LAY_ANGLES, LAY_SLACK, LAY_TILE } from './layWgsl.ts'
import { bladeRoughness, bladeSpace, createBladeSpace } from './blade.ts'
import { PUSH_FIELD_TEXEL } from './pushWgsl.ts'
import { UPRIGHT } from './pushers.ts'
import { invertMatrix4 } from '../../../../../../math/src/matrix/matrix4Inverse.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'
import type { CheckedBlades } from '../grassOptions.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../../sdk-core/src/world/texture/texture.ts'

/** The terrain's material where it moves nothing: the slack alone. */
const flat = material.meshStandard()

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

/** A draw whose uniform's words are read in place, the frame of an eye at `eyeWorld` (its clip
 *  space the world's), and a box about it that lays pixels. */
function layAlone(eyeWorld: number[]) {
  const f = new Float32Array(GRASS_LAY.words),
    i = new Int32Array(f.buffer)
  const draw = {
    layUniform: { words: { f, i }, send() {} },
    layRect: new Float64Array(4),
    layRoughness: 0,
    ground: undefined,
  } as unknown as GrassLayDraw
  const frame = {
    clipToEye: IDENTITY_MATRIX4,
    worldToClip: IDENTITY_MATRIX4,
    eyeWorld,
    size: [64, 48] as const,
  }
  return { f, i, draw, frame, box: Float64Array.from([-0.5, -0.5, 0.5, 0.5, 0.5, 0.9]) }
}

test('on a terrain scaled up, the laid blades are written in its own metres, the eye taken into its tile there', () => {
  const { f: words, draw, frame, box } = layAlone([9000.5, 12, -3000.25])
  const { at } = GRASS_LAY,
    { width, height } = blades.blades
  for (const scale of [1, 2, 0.5]) {
    const m = Float64Array.from([scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, 100, 0, -50, 1]),
      inverse = new Float64Array(16),
      space = createBladeSpace()
    invertMatrix4(inverse, m)
    assert.ok(bladeSpace(space, m))
    assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, flat))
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
    // A surface off the ground by `LAY_SLACK` of the world's metres is its own: the terrain's; a
    // material that moves nothing adds nothing.
    near(words[at.ground]!, LAY_SLACK / scale)
    assert.equal(words[at.ground + 1], 0)
  }
})

test('the cuts the eye’s tile adds to the laid blades are counted where the tile or the blades’ size moved, and only there', () => {
  const eye = [7040.5, 3, -6811.25]
  const { f: words, i: signed, draw, frame, box } = layAlone(eye)
  const inverse = Float64Array.from(IDENTITY_MATRIX4),
    space = createBladeSpace()
  assert.ok(bladeSpace(space, IDENTITY_MATRIX4))
  const { at } = GRASS_LAY,
    cuts = (of: Int32Array | Float32Array, from: number): number[] =>
      Array.from(of.subarray(from, from + 4 * LAY_ANGLES))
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
  /** The words' cuts against those counted for them. */
  const countedAgain = () => {
    const want = counted()
    assert.deepEqual(cuts(signed, at.cutWhole), cuts(want.i, at.cutWhole))
    assert.deepEqual(cuts(words, at.cutPart), cuts(want.f, at.cutPart))
  }
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, flat))
  countedAgain()
  assert.ok(cuts(signed, at.cutWhole).some((n) => n !== 0))
  // A step within the tile: the cuts left as they were, not counted again.
  words[at.cutPart] = -1
  eye[0] = 7041.75
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, flat))
  assert.equal(words[at.cutPart], -1, 'not counted again within the tile')
  // Into the next tile: counted again for it.
  eye[0] = 7040.5 + LAY_TILE
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, flat))
  countedAgain()
  // Blades of another size, in the same tile: counted again.
  words[at.cutPart] = -1
  const wider: CheckedBlades = { ...blades, blades: { ...blades.blades, width: [0.01, 0.02] } }
  assert.ok(writeGrassLay(draw, wider, frame, { inverse, space }, box, flat))
  countedAgain()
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

test('a terrain whose material moves its drawn surface lays the grass as far off the clipmap as it declares, in its own metres; one that moves nothing, none past the slack', () => {
  const scale = [2, 0.5, 1]
  // A plain material, a graph of a colour alone, a bound declared with no offset wired: nothing.
  const colour = material.graph('surface')
  colour.output('baseColor', colour.constant(0.2, 0.3, 0.1))
  for (const plain of [
    material.meshStandard(),
    material.meshStandard({ graph: colour }),
    material.meshStandard({ maxWorldPositionOffset: 0.5 }),
  ])
    assert.equal(layDrawnReach(plain, scale), 0)
  // A height map: its reach, `(1 − centre) · magnitude` or `centre · magnitude`, in its space.
  const relief = material.meshStandard({
    displacementMap: new Texture({ width: 2, height: 2 }),
    displacementMagnitude: 0.2,
    displacementCenter: 0.25,
  })
  assert.ok(Math.abs(layDrawnReach(relief, scale) - 0.15) < 1e-12)
  // Written again, read again.
  relief.displacementCenter = 1
  assert.ok(Math.abs(layDrawnReach(relief, scale) - 0.2) < 1e-12)
  // A world offset wired: √3 times its bound along each axis, over the least stretch.
  const sway = material.graph('surface')
  sway.output('baseColor', sway.constant(0.2, 0.3, 0.1))
  sway.output('worldPositionOffset', sway.multiply(sway.vertexNormal(), 0.1))
  const swaying = material.meshStandard({ graph: sway, maxWorldPositionOffset: 0.1 })
  assert.ok(Math.abs(layDrawnReach(swaying, scale) - (Math.sqrt(3) * 0.1) / 0.5) < 1e-12)
  // Written to the uniform beside the slack.
  const { f: words, draw, frame, box } = layAlone([10, 2, 10])
  const inverse = Float64Array.from(IDENTITY_MATRIX4),
    space = createBladeSpace()
  assert.ok(bladeSpace(space, IDENTITY_MATRIX4))
  assert.ok(writeGrassLay(draw, blades, frame, { inverse, space }, box, swaying))
  const { at } = GRASS_LAY
  assert.equal(words[at.ground], Math.fround(LAY_SLACK))
  assert.equal(words[at.ground + 1], Math.fround(Math.sqrt(3) * 0.1))
})
