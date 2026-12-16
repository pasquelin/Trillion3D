// The tufts far off (`tuftCards`, `bladeWgsl.ts` and `seedWgsl.ts`, their twins `blade.ts` and
// `seed.ts`): a blade under a few pixels goes to a tuft by its own share, one in four drawn as a card
// of four silhouettes, so the coverage stays; the card's silhouettes cover, box filtered, their leaf
// area at any size; the shader answers as its twin; off by default, the image as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { functionsOf } from '../../../../materials/texture/shaderRule.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  BLADE_DRAW_PARTS_WGSL,
  BLADE_DRAW_WGSL,
  bladeDrawnWidthWgsl,
  tuftAlphaWgsl,
  tuftBladeWideWgsl,
  tuftCornerAtWgsl,
  tuftShapeWgsl,
} from './bladeWgsl.ts'
import {
  bladeCurve,
  bladeDrawnWidth,
  tuftAlpha,
  tuftBladeWide,
  tuftCornerAt,
  tuftShape,
  type BladeCurve,
  type TuftShape,
} from './blade.ts'
import {
  BLADE_ARGS_WGSL,
  BLADE_ARGS_WORDS,
  BLADE_CARD_PIXELS,
  BLADE_CARD_RANGE,
  BLADE_CARD_VERTICES,
  BLADE_CARDS,
  BLADE_NO_RECORD,
  BLADE_NONE,
  BLADE_TUFT,
  bladeDrawArgsOffset,
  bladePlaceWgsl,
  bladeRangeWgsl,
} from './seedWgsl.ts'
import {
  BLADE_RECORDS_MOST,
  BLADE_ROOM_STEP,
  bladePlace,
  bladeRange,
  type BladeSeed,
} from './seed.ts'
import { DRAW, close } from './bladeWgsl.fixture.ts'
import { valuesAt, variety } from './seed.fixture.ts'

const run = () =>
  shaderRun<{
    tuftShape(root: number[]): TuftShape
    tuftCornerAt(
      i: number,
      curve: BladeCurve,
      side: number[],
      wide: number,
    ): { offset: number[]; uv: number[] }
    tuftAlpha(uv: number[], du: number, share: number, centres: number[], leans: number[]): number
  }>(
    wgslModule(...BLADE_DRAW_PARTS_WGSL, tuftShapeWgsl, tuftCornerAtWgsl, tuftAlphaWgsl),
    ['tuftShape', 'tuftCornerAt', 'tuftAlpha'],
    { draw: { ...DRAW, worldToClip: new Mat(DRAW.worldToClip) } },
  )

test('the shader and its twin draw the same tuft: its blades, its corners and its coverage', () => {
  const shader = run()
  for (let n = 0; n < 30; n++) {
    const root = [n * 1.37 - 20, 31.25 - n * 0.71]
    const shape = tuftShape(root),
      ran = shader.tuftShape(root)
    close([...ran.centres, ...ran.leans], [...shape.centres, ...shape.leans], 1e-6, 'shape')
    // Every blade within the card, root to top.
    for (let k = 0; k < 4; k++)
      for (const v of [0, 1]) {
        const c = shape.centres[k]! + shape.leans[k]! * v
        assert.ok(c > 0.02 && c < 0.98, `blade ${k} at ${c}`)
      }
    const curve = bladeCurve(0.4, [0.1 * Math.sin(n), 0.05, 0.3 * Math.cos(n), 0.2])
    const side = [Math.cos(n * 0.7), Math.sin(n * 0.7)]
    for (let i = 0; i < BLADE_CARD_VERTICES; i++) {
      const c = tuftCornerAt(i, curve, side, 0.2),
        r = shader.tuftCornerAt(i, curve, side, 0.2)
      close([...r.offset, ...r.uv], [...c.offset, ...c.uv], 1e-6, 'corner')
    }
    for (const du of [1e-3, 0.05, 0.4]) {
      const uv = [(n % 10) / 10 + 0.03, (n % 7) / 7]
      close(
        [shader.tuftAlpha(uv, du, 0.04, shape.centres, shape.leans)],
        [tuftAlpha(DRAW, uv, du, 0.04, shape)],
        1e-5,
        'alpha',
      )
    }
  }
})

test('a card is three pairs up its spine, its width across the ray, its top the spine’s end', () => {
  const curve = bladeCurve(0.5, [0.2, 0, 0.5, 0.1])
  const corners = Array.from({ length: BLADE_CARD_VERTICES }, (_, i) =>
    tuftCornerAt(i, curve, [0, 1], 0.25),
  )
  assert.deepEqual(
    corners.map(({ uv }) => uv),
    [
      [0, 0],
      [1, 0],
      [0, 0.5],
      [1, 0.5],
      [0, 1],
      [1, 1],
    ],
  )
  const top = corners[4]!.offset.map((c, k) => (c + corners[5]!.offset[k]!) / 2)
  close(top, curve.p2, 1e-9, 'the top’s middle at the spine’s end')
  close([corners[5]!.offset[2]! - corners[4]!.offset[2]!], [0.25], 1e-9, 'its width across')
})

test('the silhouettes cover their leaf area over the card, at any size of the pixel: box filtered, never more', () => {
  const shape = tuftShape([3.5, -7.25]),
    share = 0.03,
    p = 4 + (1 - 4) * DRAW.tipTaper,
    area = 4 * share * (p / (p + 1))
  // Over the card's rows and columns, pixels from a thousandth of it to half of it across: the
  // mean share covered is the blades' area, as a pixel larger than the card would see it.
  for (const du of [1e-3, 0.02, 0.1, 0.5]) {
    let sum = 0,
      count = 0
    const rows = 200,
      columns = Math.round(1 / du)
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < columns; i++) {
        const a = tuftAlpha(DRAW, [(i + 0.5) * du, (j + 0.5) / rows], du, share, shape)
        assert.ok(a >= 0 && a <= 1)
        sum += a
        count++
      }
    const mean = sum / count
    assert.ok(Math.abs(mean - area) < 0.02 * area, `${du}: ${mean} for ${area}`)
  }
  // Fine pixels see the silhouettes whole: a pixel on a blade's middle at its root is covered,
  // one between two blades is not.
  assert.ok(tuftAlpha(DRAW, [shape.centres[1]!, 0], 1e-4, share, shape) > 1 - 1e-9)
  const between = (shape.centres[1]! + shape.centres[2]!) / 2
  assert.equal(tuftAlpha(DRAW, [between, 0], 1e-4, share, shape), 0)
})

/** A blade 10 m ahead of an eye 1.7 m up, `tall` pixels high, its shares `card` and `tuft`. */
const seedAt = (tall: number, card: number, tuft: number): BladeSeed => ({
  kept: true,
  root: [10, 0, 0],
  height: tall / 20,
  width: 0.05,
  distance: 10,
  widen: 0,
  packed: 64 << 8,
  fade: 0,
  normal: [0, 1, 0],
  weight: 1,
  lod: 0.5,
  card,
  tuft,
})

test('with tufts, a blade under a few pixels goes to one by its own share, one in four a card: its coverage its own, none of one triangle', () => {
  const tufted = valuesAt(variety({ tuftCards: true }), [0, 1.7, 0], {}, [1, 0, 0], 200)
  const plain = valuesAt(variety(), [0, 1.7, 0], {}, [1, 0, 0], 200)
  assert.ok(tufted.flags & BLADE_CARDS)
  assert.equal(plain.flags & BLADE_CARDS, 0, 'off by default')
  const none = () => false
  const shares = Array.from({ length: 200 }, (_, k) => (k + 0.5) / 200)
  for (const tall of [3, 4, 5, 6, 7, 7.9, 8.1, 12]) {
    let cards = 0,
      blades = 0
    for (const card of shares)
      for (const tuft of [0.1, 0.3, 0.6, 0.9]) {
        const range = bladeRange(tufted, seedAt(tall, card, tuft), none)
        if (range === 3) cards++
        else if (range !== BLADE_NONE) blades++
      }
    const gone = Math.min(Math.max((BLADE_CARD_PIXELS[0] - tall) / 4, 0), 1)
    const all = shares.length * 4
    // Of the blades gone, a quarter drawn as cards of four: the coverage the same.
    assert.ok(Math.abs(cards / all - gone / BLADE_TUFT) < 0.01, `${tall} px: ${cards} cards`)
    assert.ok(Math.abs(blades / all - (1 - gone)) < 0.01, `${tall} px: ${blades} blades`)
    // Without tufts the same blades are all drawn, those under the band as one triangle.
    for (const card of shares)
      assert.notEqual(bladeRange(plain, seedAt(tall, card, 0.6), none), BLADE_NONE)
  }
  // With tufts the blades not gone are never of one triangle: the room is the cards'.
  for (const card of shares) assert.notEqual(bladeRange(tufted, seedAt(4.5, card, 0.9), none), 3)
})

test('with tufts, a near blade coming or going never goes to one: the fifth range draws it alone, its coverage its own', () => {
  const tufted = valuesAt(variety({ tuftCards: true }), [0, 1.7, 0], {}, [1, 0, 0], 200)
  const none = () => false
  const shader = shaderRun<{ bladeRange(s: BladeSeed, inside: boolean): number }>(
    wgslModule(bladeRangeWgsl),
    ['bladeRange'],
    { uni: { ...tufted, localToClip: new Mat(tufted.localToClip) }, hiddenByPyramid: none },
  )
  const shares = Array.from({ length: 50 }, (_, k) => (k + 0.5) / 50)
  for (const tall of [3, 5, 7])
    for (const card of shares)
      for (const tuft of [0.1, 0.6]) {
        const fading = { ...seedAt(tall, card, tuft), fade: 0.4 }
        const range = bladeRange(tufted, fading, none)
        assert.equal(range, 2, `${tall} px, ${card}: drawn as a blade`)
        assert.equal(shader.bladeRange(fading, false), range)
        // The same blade settled goes to its tuft by its share as before.
        const settled = seedAt(tall, card, tuft)
        assert.equal(shader.bladeRange(settled, false), bladeRange(tufted, settled, none))
      }
})

test('with tufts, the one-triangle room is drawn as cards alone, and no other range’s surplus takes it', () => {
  const uni = valuesAt(variety({ tuftCards: true }), [40, 5, 40])
  uni.ranges.splice(0, 4, 2, 4, 5, 7)
  uni.ditherEnd = 7
  const args = new Array<number>(BLADE_ARGS_WORDS).fill(0)
  shaderRun<{ bladeDrawArgs(): void }>(BLADE_ARGS_WGSL, ['bladeDrawArgs'], {
    uni,
    counters: [0, 0, 0, 0, 5, 0, 0, 0],
    args,
  }).bladeDrawArgs()
  const at = (r: number) => bladeDrawArgsOffset(r) / 4
  assert.deepEqual(args.slice(at(3), at(3) + 4), [3, 0, 0, 0], 'no blade of one triangle')
  assert.deepEqual(
    args.slice(at(BLADE_CARD_RANGE), at(BLADE_CARD_RANGE) + 4),
    [BLADE_CARD_VERTICES, 2, 0, 0],
    'the cards, no more than the room',
  )
  // The farthest range full and the nearest's room given: its surplus is lost, never a card.
  const counters = [0, 0, 1, 2, 0, 0, 0, 2]
  assert.equal(bladePlace(uni, [...counters], 2, 7), BLADE_NO_RECORD)
  const shader = [...counters]
  const ran = shaderRun<{ bladePlace(range: number, at: number): number }>(
    wgslModule(bladePlaceWgsl),
    ['bladePlace'],
    { uni, counters: shader },
  ).bladePlace(2, 7)
  assert.equal(ran, BLADE_NO_RECORD)
  // A card past its room is lost, never drawn as one blade in a blade's room, nor taking one's place.
  const full = [0, 0, 1, 2, 3, 0, 0, 0]
  const twin = [...full]
  assert.equal(bladePlace(uni, twin, 3, 2), BLADE_NO_RECORD)
  assert.deepEqual(twin, full, 'no counter of the blades’ rooms moved')
  const ranCounters = [...full]
  assert.equal(
    shaderRun<{ bladePlace(range: number, at: number): number }>(
      wgslModule(bladePlaceWgsl),
      ['bladePlace'],
      { uni, counters: ranCounters },
    ).bladePlace(3, 2),
    BLADE_NO_RECORD,
  )
  assert.deepEqual(ranCounters, full)
  // Without tufts, the cards' draw draws none.
  const plain = valuesAt(variety(), [40, 5, 40])
  plain.ranges.splice(0, 4, 2, 4, 5, 7)
  plain.ditherEnd = 7
  shaderRun<{ bladeDrawArgs(): void }>(BLADE_ARGS_WGSL, ['bladeDrawArgs'], {
    uni: plain,
    counters: [0, 0, 0, 0, 5, 0, 0, 0],
    args,
  }).bladeDrawArgs()
  assert.deepEqual(args.slice(at(3), at(3) + 4), [3, 2, 0, 0])
  assert.deepEqual(args.slice(at(BLADE_CARD_RANGE), at(BLADE_CARD_RANGE) + 4), [6, 0, 0, 0])
})

test('with tufts, the one-triangle room holds a card for every four blades the rooms are made for; the blades’ rooms as without', () => {
  for (const eye of [
    [40, 5, 40],
    [0, 1.7, 0],
    [10, 0.3, -20],
  ] as [number, number, number][]) {
    const tufted = valuesAt(variety({ tuftCards: true }), eye)
    const plain = valuesAt(variety(), eye)
    const r = tufted.ranges,
      p = plain.ranges
    // The rings' and the near rings' blades, every room of the plain variety's.
    assert.ok(BLADE_TUFT * r[0] >= p[3], `${r[0]} cards for ${p[3]} blades`)
    assert.ok(r[0] > p[0], 'more than the one-triangle range’s eighth')
    assert.equal(r[0] % BLADE_ROOM_STEP, 0)
    for (let k = 0; k < 3; k++) assert.equal(r[k + 1]! - r[k]!, p[k + 1]! - p[k]!, `room ${k}`)
    assert.equal(tufted.ditherEnd - r[3], plain.ditherEnd - p[3])
    assert.ok(tufted.ditherEnd <= BLADE_RECORDS_MOST)
  }
})

test('a tuft’s silhouettes are as wide across the ray as the raster draws its blades: their width seen, a pixel at least', () => {
  const shader = shaderRun<{
    bladeDrawnWidth(width: number, face: number, depth: number): number
    tuftBladeWide(width: number, face: number, depth: number): number
  }>(
    wgslModule(...BLADE_DRAW_PARTS_WGSL, bladeDrawnWidthWgsl, tuftBladeWideWgsl),
    ['bladeDrawnWidth', 'tuftBladeWide'],
    { draw: { ...DRAW, worldToClip: new Mat(DRAW.worldToClip) } },
  )
  let wider = 0
  for (const width of [0.003, 0.01, 0.04, 0.12])
    for (const face of [0.24, 0.4, 0.7, 1])
      for (const depth of [2, 10, 40, 160]) {
        const drawn = bladeDrawnWidth(DRAW, width, face, depth),
          wide = tuftBladeWide(DRAW, width, face, depth)
        close([shader.bladeDrawnWidth(width, face, depth)], [drawn], 1e-6, 'drawn')
        close([shader.tuftBladeWide(width, face, depth)], [wide], 1e-6, 'tuft')
        // What a blade drawn covers across the ray, its tuft's silhouette covers.
        close([wide], [drawn * face], 1e-9 * drawn, `${width} m by ${face} at ${depth} m`)
        // The blade's whole width would cover 1 / face as much, seen by its edge.
        if (wide < Math.max(width, (DRAW.minPixels * depth) / DRAW.focal) * 0.99) wider++
      }
  assert.ok(wider > 10, `${wider} cases a silhouette of the whole width would cover more`)
  // The tufts' vertex reads the blade's face from its root, as the blades' vertex does.
  const text = String(BLADE_DRAW_WGSL)
  assert.match(
    functionsOf(text, ['bladeRootOf']),
    /let far=bladeFar\(look\.width\*draw\.focal\/depth\);/,
  )
  assert.match(functionsOf(text, ['bladeRootOf']), /bladeSeenFace\(look\.yaw,eye,far\)/)
  assert.match(
    functionsOf(text, ['tuftVertex']),
    /let blade=tuftBladeWide\(look\.width,b\.face,b\.depth\);/,
  )
  assert.match(
    functionsOf(text, ['bladeVertex']),
    /let width=bladeDrawnWidth\(look\.width,b\.face,depth\);/,
  )
})

test('the tufts’ program: its card from record 0, its pixels cut by its blades’ coverage', () => {
  const text = String(BLADE_DRAW_WGSL)
  const vertex = functionsOf(text, ['tuftVertex'])
  assert.match(vertex, /let r=bladeRecords\[n\];/)
  // The blades' root, wind and push: the one reading both vertices share.
  assert.match(vertex, /let b=bladeRootOf\(r\);/, 'the blades’ root')
  assert.match(functionsOf(text, ['bladeVertex']), /let b=bladeRootOf\(r\);/)
  assert.match(
    functionsOf(text, ['bladeRootOf']),
    /bladeTilt\(facing,windAt\(world,wind\.now\),push,u\)/,
    'the blades’ wind',
  )
  const fragment = functionsOf(text, ['tuftFragment'])
  assert.match(fragment, /if\(bladeDitherCut\(vary\.position\.xy,1\.0-alpha\)\)\{discard;\}/)
})
