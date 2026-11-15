// An A/B's images held to each other: per image the pixels apart, those past 3 levels, the worst
// level and the two phases; sides drawn at two phases end by name (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  abPairs,
  pairRows,
  pixelsApart,
  refuseAbCensus,
  refuseAbPhases,
  refuseSideRefusals,
  sideCensus,
} from './abPairs.ts'

test('each side’s census is said by segment; sides that drew two scenes end by name', () => {
  const drew = (clusters: number) => ({
    segments: [
      { name: 'walk', census: { objects: 40, clusters } },
      { name: 'still', census: { objects: 40, clusters: 9000 } },
    ],
  })
  const same = sideCensus(drew(9000), drew(9500))
  assert.deepEqual(same.lines.slice(0, 3), [
    '## What each side drew',
    '',
    '- walk: A objects 40, clusters 9000; B objects 40, clusters 9500',
  ])
  assert.deepEqual(same.moved, [])
  assert.doesNotThrow(() => refuseAbCensus(same.moved))
  const half = sideCensus(drew(9000), drew(4000))
  assert.deepEqual(half.moved, ['walk: clusters 9000→4000'])
  assert.throws(() => refuseAbCensus(half.moved), {
    message:
      'BENCH_AB_CENSUS: the two sides drew two scenes in 1 segments:\nwalk: clusters 9000→4000',
  })
  // What a side could not draw is said, and ends the run by name: no A/B has an anchor to excuse it.
  const refusing = drew(9000)
  refusing.segments[0] = { ...refusing.segments[0], refusals: ['small box: cut failed'] } as never
  const refused = sideCensus(drew(9000), refusing)
  assert.equal(refused.lines[3], '  - B could not draw: small box: cut failed')
  assert.deepEqual(refused.refused, ['walk: B could not draw small box: cut failed'])
  assert.throws(() => refuseSideRefusals(refused.refused), {
    message: 'BENCH_WORLD_REFUSED: walk: B could not draw small box: cut failed',
  })
  assert.doesNotThrow(() => refuseSideRefusals(same.refused))
})

/** A 2×2 image whose red channel is `reds`, alpha whole. */
const image = (reds: number[]) => ({
  width: 2,
  height: 2,
  rgba: Uint8Array.from(reds.flatMap((red) => [red, 10, 10, 255])),
})

test('two images are apart by their pixels with a colour channel apart, past 3 levels, and the worst', () => {
  // 3 levels apart is not past them.
  assert.deepEqual(pixelsApart(image([0, 3, 5, 9]), image([0, 0, 0, 0])), {
    differing: 3,
    over3: 2,
    worst: 9,
    pixels: 4,
  })
  const alpha = image([0, 0, 0, 0])
  alpha.rgba[3] = 0
  assert.equal(pixelsApart(alpha, image([0, 0, 0, 0])).differing, 0, 'alpha is no colour')
  const wide = { ...image([0, 0, 0, 0]), width: 4, height: 1 }
  assert.throws(
    () => pixelsApart(wide, image([0, 0, 0, 0])),
    /^Error: BENCH_AB_SIZE: 4×1 against 2×2/,
  )
})

test('each image is held to the other side’s of its name, with both phases; two phases end by name', () => {
  const files: Record<string, number[]> = {
    a1: [0, 0, 0, 0],
    b1: [0, 0, 0, 4],
    a2: [1, 1, 1, 1],
    b2: [1, 1, 1, 1],
  }
  const read = (path: string) => image(files[path])
  const a = [
    { shot: 's-f0', path: 'a1', phase: 'pages=3 noise=0' },
    { shot: 's-f1', path: 'a2', phase: 'pages=3 noise=1' },
  ]
  const b = [
    { shot: 's-f1', path: 'b2', phase: 'pages=3 noise=1' },
    { shot: 's-f0', path: 'b1', phase: 'pages=4 noise=0' },
  ]
  const pairs = abPairs(a, b, read)
  assert.deepEqual(pairRows(pairs), [
    ['s-f0', '1 (25.00 %)', '1', '4', 'pages=3 noise=0', 'pages=4 noise=0'],
    ['s-f1', '0 (0.00 %)', '0', '0', 'pages=3 noise=1', '='],
  ])
  assert.throws(() => refuseAbPhases(pairs), {
    message:
      'BENCH_AB_PHASE: 1 of 2 images drawn at two phases; the first, s-f0: pages 3 on A, 4 on B',
  })
  assert.doesNotThrow(() => refuseAbPhases(abPairs(a.slice(1), b, read)))
})
