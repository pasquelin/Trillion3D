// The blades drawn (`bladeWgsl.ts`, its twin `blade.ts`): the shipped text run on the processor
// (`shaderRun`) answers as the twin; a blade's sizes are the world's metres whatever the wind,
// the push or the terrain's stretch; its spine keeps its length, its root at the ground; its strip
// faces the side it is seen from; its colour joins the ground's as the seeding says.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BLADE_DRAW, BLADE_DRAW_WGSL, BLADE_SURFACE_FLAGS } from './bladeWgsl.ts'
import {
  bladeColour,
  bladeCurve,
  bladeJitter,
  bladeLook,
  bladeSpace,
  bladeTilt,
  bladeTintOf,
  bladeVertexAt,
  createBladeSpace,
  localBlades,
} from './blade.ts'
import { MODEL_FLAG } from '../../../../materials/surface/surfaceModelWord.ts'
import { SUBSURFACE_FLAG } from '../../../../materials/surface/subsurface.ts'
import { NO_MARKS_SURFACE_FLAG } from '../../../../materials/surface/surfaceModel.ts'
import {
  bladeCurveLength,
  variety,
  IDENTITY,
  drawOf,
  DRAW,
  runner,
  close,
} from './bladeWgsl.fixture.ts'

test("the uniform's layout holds every member on WGSL's boundaries, and reads back as written", () => {
  assert.equal(BLADE_DRAW.at.worldToClip, 0)
  assert.equal(BLADE_DRAW.at.axisX % 4, 0)
  assert.equal(BLADE_DRAW.at.ranges % 4, 0)
  assert.equal(BLADE_DRAW.words % 4, 0)
  const blades = variety({}, { height: [0.2, 0.7], width: [0.005, 0.01] })
  const draw = drawOf(blades)
  assert.ok(Math.abs(draw.heightMax - 0.7) < 1e-6)
  close(draw.width, [0.005, 0.01], 1e-9, 'widths')
  assert.deepEqual(draw.ranges, [0, 65536, 196608, 458752])
  close(draw.axisX, [1, 0, 0, 0], 0, 'axis')
})

test('the flags: a lit physical surface, a thin transmitting sheet, no tyre mark', () => {
  assert.equal(BLADE_SURFACE_FLAGS, MODEL_FLAG.physical | SUBSURFACE_FLAG | NO_MARKS_SURFACE_FLAG)
  assert.equal(BLADE_SURFACE_FLAGS & 7, MODEL_FLAG.physical)
})

test('the shader and its twin draw the same blade: its look, tilts, spine, vertices and colour', () => {
  const run = runner(DRAW)
  for (let n = 0; n < 40; n++) {
    const packed = (Math.imul(n + 1, 2654435761) ^ (n << 7)) >>> 0
    const look = bladeLook(DRAW, packed)
    const ran = run.bladeLook(packed)
    close(
      [ran.height, ran.yaw, ran.width, ran.dry, ran.tone],
      [look.height, look.yaw, look.width, look.dry, look.tone],
      1e-6,
      'look',
    )
    const root = [n * 1.37 - 20, 31.25 - n * 0.71]
    // The seeding's unit of a hash (`bladeUnit`), to the bit.
    assert.equal(run.bladeJitter(root), bladeJitter(root), 'jitter')
    const u = bladeJitter(root)
    const facing = [-Math.sin(look.yaw), Math.cos(look.yaw)]
    const wind = [Math.cos(n) * n * 0.4, Math.sin(n) * n * 0.3]
    const push = n % 3 === 0 ? [0.3, -0.2] : [0, 0]
    const tilt = bladeTilt(DRAW, facing, wind, push, u)
    close(run.bladeTilt(facing, wind, push, u), tilt, 1e-6, 'tilt')
    const curve = bladeCurve(look.height, tilt)
    const ranCurve = run.bladeCurve(look.height, tilt)
    close([...ranCurve.p1, ...ranCurve.p2], [...curve.p1, ...curve.p2], 1e-6, 'curve')
    const toEye = [Math.cos(n * 0.3), Math.sin(n * 0.3)]
    for (const rows of [6, 4, 2, 1])
      for (let i = 0; i <= 2 * rows; i++) {
        const v = bladeVertexAt(DRAW, i, rows, curve, look.yaw, toEye, 0.4, 0.7, 0.008)
        const r = run.bladeVertexAt(i, rows, curve, look.yaw, toEye, 0.4, 0.7, 0.008)
        close([...r.offset, ...r.normal, r.t], [...v.offset, ...v.normal, v.t], 1e-5, 'vertex')
      }
    const tint = (Math.imul(n + 7, 0x9e3779b1) >>> 0) | 0
    close(run.bladeTintOf(tint >>> 0), bladeTintOf(tint >>> 0), 1e-7, 'tint')
    const t = (n % 7) / 6,
      shade = 0.3 + (n % 5) * 0.15
    close(
      run.bladeColour(look, bladeTintOf(tint >>> 0), t, shade),
      bladeColour(DRAW, look, bladeTintOf(tint >>> 0), t, shade),
      1e-6,
      'colour',
    )
  }
})

test('a blade keeps its length under any tilt: the wind and the push bend it, never stretch it', () => {
  for (const tilt of [
    [0, 0, 0, 0],
    [0.1, 0, 0.5, 0],
    [0.3, 0.2, 0.97, 0],
    [0, 0, 0, 0.97],
    [-0.5, 0.4, 0.6, -0.7],
  ]) {
    const curve = bladeCurve(0.5, tilt)
    const length = bladeCurveLength(curve)
    assert.ok(
      Math.abs(length - 0.5) < 0.5 * (tilt[0]! * tilt[2]! < 0 ? 0.02 : 0.002),
      `tilt ${tilt}: length ${length}`,
    )
    assert.ok(curve.p2[1] > -1e-9, 'its tip never below its root')
  }
  // Upright, the spine is the blade's height, straight up.
  const upright = bladeCurve(0.5, [0, 0, 0, 0])
  close(upright.p2, [0, 0.5, 0], 1e-12, 'upright tip')
})

test('the wind tilts a softer blade more, at most a quarter turn, and its root less than its tip', () => {
  const soft = drawOf(variety({}, { stiffness: 0, lean: 0, bend: 0 })),
    stiff = drawOf(variety({}, { stiffness: 1, lean: 0, bend: 0 }))
  const facing = [0, 1]
  for (const speed of [1, 5, 20, 200]) {
    const a = bladeTilt(soft, facing, [speed, 0], [0, 0], 0.5),
      b = bladeTilt(stiff, facing, [speed, 0], [0, 0], 0.5)
    assert.ok(a[2] > b[2], `${speed} m/s: soft ${a[2]} over stiff ${b[2]}`)
    assert.ok(a[2] <= 1 && a[0] < a[2], 'a quarter turn at most, the root less')
  }
  const still = bladeTilt(soft, facing, [0, 0], [0, 0], 0.5)
  close(still, [0, 0, 0, 0], 0, 'no wind, no lean, no bend: upright')
})

test("a blade's width is the world's metres, never below a pixel, narrowing to a point at its tip", () => {
  const curve = bladeCurve(0.4, [0, 0, 0, 0])
  const width = (i: number) => {
    const left = bladeVertexAt(DRAW, i, 6, curve, 0, [0, -1], 0, 0, 0.006)
    const right = bladeVertexAt(DRAW, i + 1, 6, curve, 0, [0, -1], 0, 0, 0.006)
    return Math.hypot(...left.offset.map((v, k) => v - right.offset[k]!))
  }
  assert.ok(Math.abs(width(0) - 0.006) < 1e-12, 'its root as wide as told')
  for (let i = 2; i < 12; i += 2) assert.ok(width(i) < width(i - 2), 'narrowing')
  const tip = bladeVertexAt(DRAW, 12, 6, curve, 0, [0, -1], 0, 0, 0.006)
  close(tip.offset, curve.p2, 1e-12, 'the tip on the spine')
})

test('a blade of 3 vertices is one triangle: its root across its width, then its tip on the spine', () => {
  const curve = bladeCurve(0.3, [0.1, 0, 0.4, 0.1])
  const [left, right, tip] = [0, 1, 2].map((i) =>
    bladeVertexAt(DRAW, i, 1, curve, 0.5, [0, -1], 0.4, 0.7, 0.008),
  )
  assert.deepEqual([left!.t, right!.t, tip!.t], [0, 0, 1])
  close(tip!.offset, curve.p2, 1e-9, 'the tip at the spine’s end')
  close(
    left!.offset.map((c, k) => c + right!.offset[k]!),
    [0, 0, 0],
    1e-9,
    'the root’s two corners about the root',
  )
  assert.ok(Math.hypot(...left!.offset.map((c, k) => c - right!.offset[k]!)) > 0.0079)
})

test('the strip faces the side its first triangle winds counter-clockwise from', () => {
  const curve = bladeCurve(0.4, [0, 0, 0, 0])
  // Facing along +x at yaw 0 (its width along x), seen from +z.
  const v = [0, 1, 2].map((i) => bladeVertexAt(DRAW, i, 6, curve, 0, [0, 1], 0, 0, 0.01))
  const [a, b, c] = v.map((x) => x.offset)
  const e1 = b!.map((x, k) => x - a![k]!),
    e2 = c!.map((x, k) => x - a![k]!)
  const n = [
    e1[1]! * e2[2]! - e1[2]! * e2[1]!,
    e1[2]! * e2[0]! - e1[0]! * e2[2]!,
    e1[0]! * e2[1]! - e1[1]! * e2[0]!,
  ]
  const middle = bladeVertexAt(DRAW, 0, 6, curve, 0, [0, 1], 0, 0, 0)
  assert.ok(n[0]! * middle.normal[0] + n[1]! * middle.normal[1] + n[2]! * middle.normal[2] > 0)
})

test('a terrain stretched keeps its blades the world size, and as many to a world square metre', () => {
  const blades = variety(
    { density: 400, startCullDistance: 30, endCullDistance: 60 },
    { height: [0.2, 0.6], width: [0.004, 0.009] },
  )
  // Stretched 2 along x, 0.5 along z, 3 up, turned a quarter about y.
  const m = [0, 0, -2, 0, 0, 3, 0, 0, 0.5, 0, 0, 0, 10, 0, -5, 1]
  const space = createBladeSpace()
  assert.ok(bladeSpace(space, m))
  close(Array.from(space.scale), [2, 3, 0.5], 1e-12, 'its stretch')
  const local = localBlades(blades, space)
  // A local 100 m² is 2 · 0.5 = 1 world 100 m²: the same blades; at 3 · 2 it would hold six times.
  assert.equal(local.density, 400 * 2 * 0.5)
  const draw = drawOf(blades, m)
  // The raster reads its sizes from the variety's own metres.
  assert.ok(Math.abs(draw.heightMax - 0.6) < 1e-6 && Math.abs(draw.width[1] - 0.009) < 1e-9)
  // The local heights never fall short: their least scale is 0.5.
  assert.ok(local.blades.height[1] * 0.5 >= 0.6 - 1e-12)
  // The normals' frame undoes the stretch: a local up carried stays square to the local ground.
  const n = [draw.normalX, draw.normalY, draw.normalZ]
  const up = [0, 1, 2].map((r) => n[1]![r]!)
  const groundX = [draw.axisX[0], draw.axisX[1], draw.axisX[2]]
  assert.ok(Math.abs(up[0]! * groundX[0]! + up[1]! * groundX[1]! + up[2]! * groundX[2]!) < 1e-9)
  // Unstretched, the variety itself.
  const plain = createBladeSpace()
  bladeSpace(plain, IDENTITY)
  assert.equal(localBlades(blades, plain), blades)
  // A flat axis is no frame to stand blades in.
  assert.equal(
    bladeSpace(createBladeSpace(), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    false,
  )
})

test('the colour runs from the root to the tip and joins the ground by the tint’s share', () => {
  const draw = drawOf(variety({}, { colorVariation: 0, dryness: 0, groundTint: 0 }))
  const look = bladeLook(draw, 255)
  const ground = [0.2, 0.1, 0.05, 0]
  const top = bladeColour(draw, look, ground, 1, 1)
  close(top, draw.tipColor, 1e-6, 'the tip its colour')
  const gone = bladeColour(draw, look, [0.2, 0.1, 0.05, 1], 0.5, 0.4)
  close(gone, [0.2, 0.1, 0.05], 1e-6, 'past the end, the ground')
})

test('the program assembles with its entries, the range read from the uniform', () => {
  const text = String(BLADE_DRAW_WGSL)
  assert.match(text, /@vertex fn bladeVertex/)
  assert.match(text, /@fragment fn bladeFragment/)
  assert.match(text, /draw\.ranges\[min\(BLADE_RANGE,3u\)\]/)
  // A blade a pixel across the ray at least, its width over the share of it seen there.
  assert.match(text, /draw\.minPixels\*depth\/\(draw\.focal\*max\(face,0\.01\)\)/)
  // The one-triangle range's records from 0.
  assert.match(text, /if\(BLADE_RANGE==3u\)\{at=n;\}/)
  // No pixel cut but the dithered range's (`bladeDither.test.ts`), no depth written by hand.
  assert.doesNotMatch(text, /frag_depth/)
})
