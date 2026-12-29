// What bounds the water's reads of the scene: how far apart two texels of one bed may lie (`waterBehind`), and how far the depth
// pyramid clears the way of the bent ray (`waterClear`): the shipped text run over the words the engine writes of a camera.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { waterCamera, waterWords } from './waterCamera.fixture.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'
import { WATER_WAY_WGSL } from './waterWayWgsl.ts'
import { seen } from './waterRefraction.fixture.ts'
import type { Shot } from './waterShot.fixture.ts'
import { LIT_VIEW } from '../../lighting/direct/litViewWgsl.ts'

const SIZE = [640, 360] as const
/** The camera's height over the water, metres, and what a pixel covers there, seen straight down: the fixture's view is 50° high, or 4 m. */
const EYE = 2
const COVERS = { false: (2 * EYE * Math.tan((25 * Math.PI) / 180)) / SIZE[1], true: 4 / SIZE[1] }

/** The depth `waterBehind` gives `share` of a texel past the middle of the texel (320, 180), under still water seen straight down, where the
 *  copy holds `depthAt(x, y)`, `x` and `y` in texels from that one. */
function behind(depthAt: (x: number, y: number) => number, share: number, flat: boolean) {
  const { water, copy } = waterWords(waterCamera(90, SIZE, flat, EYE), SIZE, 1)
  const run = shaderRun<{ waterBehind: (...args: unknown[]) => { depth: number } }>(
    WATER_COMMON_WGSL,
    ['waterBehind'],
    {
      ...{ water, waterDepth: {}, waterPoint: null },
      textureGather: (_: number, __: object, ___: unknown, uv: number[]) => {
        const [x, y] = uv.map((c, i) => Math.floor(c * copy[i]! - 0.5) - [320, 180][i]!)
        return [depthAt(x!, y! + 1), depthAt(x! + 1, y! + 1), depthAt(x! + 1, y!), depthAt(x!, y!)]
      },
    },
  )
  const uv = [320, 180].map((texel, i) => (texel + 0.5 + share - 0.5 / 256) / SIZE[i]!)
  return run.waterBehind(uv, EYE, 0).depth
}

for (const flat of [false, true]) {
  const covers = COVERS[`${flat}`]
  test(`a bed that slopes under a hair of water, seen from above, is read smooth, ${flat ? 'orthographic' : 'perspective'}`, () => {
    // As steep as 45° across, down and both ways, two millimetres under the surface at the first texel.
    for (const [across, down] of [
      [covers, 0],
      [0, covers],
      [covers, covers / 2],
    ] as const)
      for (const share of [0.1, 0.4, 0.6, 0.9]) {
        const got = behind((x, y) => EYE + 0.002 + across * x + down * y, share, flat),
          want = EYE + 0.002 + (across + down) * share
        assert.ok(Math.abs(got - want) < 1e-5, `${got} m, not ${want}`)
      }
  })

  test(`the edge of an object in the water gives no depth between its own and the bed's, ${flat ? 'orthographic' : 'perspective'}`, () => {
    const [object, bed] = [EYE + 0.2, EYE + 0.5]
    for (const edge of [(x: number) => x, (_: number, y: number) => y])
      for (const share of [0.1, 0.4, 0.6, 0.9]) {
        const got = behind((x, y) => (edge(x, y) > 0 ? bed : object), share, flat)
        assert.ok(Math.abs(got - (share > 0.5 ? bed : object)) < 1e-6, `${got} m`)
      }
  })
}

/** How far the pyramid clears the way of the ray bent straight down from the pixel (`px`, `py`), over a scene whose nearest thing lies
 *  `under` metres deeper than the surface, along `to` metres of it: the share of it, and the ray's depth past the surface at that share. */
function cleared(px: number, py: number, under: number, to: number, strands?: number[]) {
  const { water } = waterWords(waterCamera(30, SIZE, false, EYE), SIZE, 1, {}, strands),
    { depthRow, eye, bounds } = water
  const run = shaderRun<{
    waterRay: (e: object, bent: number[]) => object
    waterWay: (e: object, ray: object, along: number) => { depth: number; offset: number[] }
    waterClear: (...args: unknown[]) => number
  }>(WATER_WAY_WGSL(true), ['waterRay', 'waterWay', 'waterClear'], {
    water,
    uni: { viewProj: new Mat([...viewProj]), clipW: [3, 7, 11, 15].map((i) => viewProj[i]!) },
    hizLevels: { count: [12, 0, 0, 0] },
    hizCellNearest: () => 0.5,
    waterLinearDepth: () => surface + under,
  })
  const uv = [px / SIZE[0], py / SIZE[1]]
  // The pixel's point on the water, at height 0: along the camera's own axes, which the fixture tilts 30° down.
  const tan = Math.tan((25 * Math.PI) / 180),
    [sin, cos] = [0.5, Math.sqrt(0.75)],
    right = (uv[0]! * 2 - 1) * tan * (SIZE[0] / SIZE[1]),
    up = (1 - uv[1]! * 2) * tan,
    by = [right, up * cos - sin, -up * sin - cos],
    far = -EYE / by[1]!,
    P = by.map((c, i) => eye[i]! + c * far),
    long = Math.hypot(by[0]!, by[1]!, by[2]!),
    V = by.map((c) => -c / long)
  const surface = [...P, 1].reduce((sum, c, i) => sum + c * depthRow[i]!, 0),
    straight = -V.reduce((sum, c, i) => sum + c * depthRow[i]!, 0)
  const e = { pixel: [px, py], uv, size: SIZE, P, V, depth: surface, slope: 0, straight }
  assert.ok(bounds[3]! < 1)
  const ray = run.waterRay(e, [0, -1, 0]),
    share = run.waterClear(e, ray, 0, [px, py], to, run.waterWay(e, ray, to))
  return { share, reached: run.waterWay(e, ray, share * to).depth - surface }
}

test('the pyramid clears the ray no farther than the nearest thing, at the edge of the view too, where the ray is held inside it', () => {
  let held = 0
  for (const px of [320.5, 600.5, 636.5, 3.5])
    for (const py of [200.5, 330.5, 350.5, 357.5])
      for (const under of [0.05, 0.2, 0.6]) {
        const { share, reached } = cleared(px, py, under, 2)
        assert.ok(share > 0, `nothing cleared at ${px}, ${py}`)
        assert.ok(
          reached <= under + 1e-6,
          `${reached} m at ${px}, ${py}, past what lies at ${under}`,
        )
        if (reached < under - 1e-3 && share < 1) held++
      }
  assert.ok(held > 0, 'the ray is held inside the view at some of these places')
})

test('the pyramid clears nothing of a way that crosses the pixels hair strands wrote their depth in, and all it did elsewhere', () => {
  const free = cleared(320.5, 200.5, 0.2, 2).share
  assert.ok(free > 0)
  const share = (rect: number[]) => cleared(320.5, 200.5, 0.2, 2, rect).share
  // The way goes down the image from the pixel (320, 200).
  for (const rect of [
    [300, 180, 340, 220],
    [300, 210, 340, 215],
    [322, 190, 330, 210],
  ])
    assert.equal(share(rect), 0, `strands over ${rect}`)
  for (const rect of [
    [0, 0, 640, 190],
    [0, 0, 300, 360],
    [340, 0, 640, 360],
  ])
    assert.equal(share(rect), free, `strands over ${rect}`)
})

test('where the bed ends beside the pixel, the bent ray shows what lies past it where it was aimed, not the far end of the image', () => {
  // Straight down, a wave bends the ray to the left by some pixels: over the bed's end from those that stand near it.
  const shot: Shot = { depth: 2, pitch: 90, flat: true, lean: 25, turn: 0 },
    whole = seen({ ...shot, at: [400.5 / 640, 0.5] }).got[0]!
  assert.ok(whole < -20, `a level bed is read ${whole} pixels aside`)
  let past = 0
  for (const pyramid of [undefined, 'none'] as const)
    for (let x = 400; x < 440; x += 3) {
      const { got } = seen({ ...shot, pyramid, bedFrom: 400, at: [(x + 0.5) / 640, 0.5] })
      assert.ok(Math.abs(got[0]! - whole) < 1, `read ${got[0]} pixels aside at ${x}, not ${whole}`)
      if (x + got[0]! < 399) past++
    }
  assert.ok(past > 8, `the ray leaves the bed from ${past} pixels`)
})

test('the view of the indirect diffuse light, which shows no reflection, keeps what lies behind whole', () => {
  const light = (view: number) => seen({ depth: 2, pitch: 45, fresnel: 0.6, view }).light
  assert.ok(Math.abs(light(LIT_VIEW.indirectDiffuse) - 1) < 1e-6)
  assert.ok(Math.abs(light(LIT_VIEW.lighting) - 0.4) < 1e-6, 'the composite adds it to that view')
})

test('four depths of the scene read at once are each the one the copy keeps', () => {
  for (const flat of [false, true])
    for (const high of [2, 3000]) {
      const { water } = waterWords(waterCamera(40, SIZE, flat, high), SIZE, 1)
      const run = shaderRun<{
        waterLinearDepth: (pixel: number[], size: number[], z: number) => number
        waterLinearDepths: (x: number[], y: number[], size: number[], z: number[]) => number[]
      }>(WATER_COMMON_WGSL, ['waterLinearDepth', 'waterLinearDepths'], { water })
      const x = [0.5, 639.5, 320.5, 12.5],
        y = [0.5, 359.5, 100.5, 200.5],
        z = [0.2, 1e-4, 0.013, 0],
        read = run.waterLinearDepths(x, y, [...SIZE], z)
      x.forEach((column, i) => {
        const alone = run.waterLinearDepth([column, y[i]!], [...SIZE], z[i]!)
        assert.ok(Math.abs(read[i]! / alone - 1) < 1e-9, `${read[i]} m, not ${alone}`)
      })
    }
})
