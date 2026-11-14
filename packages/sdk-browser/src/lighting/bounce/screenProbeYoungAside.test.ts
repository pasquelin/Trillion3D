// The screen probes' young history's bit: the temporal pass's part (the bit that sets a pixel's words aside, the tiles listed once, a
// settled pixel that pays nothing), the one predicate the filter and the copies read, and the young words not held (the copies:
// `screenProbeYoungCopy.test.ts`; the view of the history's frames: `screenProbeHistoryFramesView.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { SP_ASIDE } from './screen/historyWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'
import { words, asideOf, written, filterField } from './screenProbeYoung.fixture.ts'

test('a settled pixel pays nothing: the temporal pass stores its four textures alone, sets no word aside and lists no tile, and the filter stores nothing', () => {
  const seen = filterField(
    { light: 1, occlusion: 0.9, frames: 8, occlusionFrames: 10 },
    { light: 0.5, occlusion: 0.5, frames: 0 },
  )
  assert.equal(seen.stored, undefined, 'nothing stored over the temporal pass’s words')
  assert.equal(seen.setAside, undefined, 'nor set aside')
  const settled = temporalPixel({
    fresh: [1, 1, 1, 0.01],
    occlusion: [0, 1, 0, 0.6],
    hood: [
      [0, 1, 0, 0.6],
      [0.2, 0.2, 0.2, 0.2],
    ],
    kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts: [LONGEST, 0, LONGEST] },
  })
  assert.equal(settled.aside, false, 'its words are the history’s, which the lighting reads')
  assert.equal(
    settled.stores.size,
    4,
    'the history’s words, the shading, the depth and the light’s short memory: no store more',
  )
  assert.equal(settled.youngTiles.count, 0, 'and its tile is not listed')
  assert.ok(settled.youngMarks.every((mark) => mark === 0))
})

test('the temporal pass sets a pixel’s words aside where its light’s or its occlusion’s frames are under eight, never where both are settled', () => {
  const pixelOf = (counts: number[]) =>
    temporalPixel({
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 1, 0, 0.6],
      hood: [
        [0, 1, 0, 0.6],
        [0.2, 0.2, 0.2, 0.2],
      ],
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts },
    })
  const pixels = [
    [LONGEST, 0, LONGEST],
    [LONGEST, 0, 2],
    [2, 0, LONGEST],
    [6, 0, 6],
    [7, 0, 9],
  ].map(pixelOf)
  for (const pixel of pixels)
    assert.equal(
      pixel.aside,
      asideOf(pixel.frames, pixel.occlusionFrames),
      `${pixel.frames} and ${pixel.occlusionFrames} frames`,
    )
  assert.deepEqual(
    pixels.map((pixel) => pixel.aside),
    [false, true, true, true, false],
    'settled, the occlusion young, the light young, both young, eight frames and ten',
  )
})

test('an occlusion kept in no history counts as its light does: settled at rest, so a still view sets nothing aside', () => {
  const pixelOf = (flags: number) =>
    temporalPixel(
      {
        fresh: [1, 1, 1, 0.01],
        occlusion: [0, 1, 0, 0.6],
        hood: [
          [0, 1, 0, 0.6],
          [0.2, 0.2, 0.2, 0.2],
        ],
        kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts: [LONGEST, 0, LONGEST] },
      },
      flags,
    )
  const kept = pixelOf(F.temporal | F.occlusion | F.occlusionTemporal | F.youngHistory)
  assert.deepEqual([kept.occlusionFrames, kept.aside], [LONGEST, false], 'kept in time: settled')
  const raw = pixelOf(F.temporal | F.occlusion | F.youngHistory)
  assert.deepEqual(
    [raw.frames, raw.occlusionFrames, raw.aside],
    [LONGEST, LONGEST, false],
    'this image’s alone, counted as the light: nothing set aside at rest',
  )
})

test('the bit is read by `spAside` alone: every count of the word, its deviation and its neighbourhood’s mean read the same with it up', () => {
  const code =
    (words.spFramesOf(3, 0.5, 6) | words.spDeviationOf(0.2) | words.spHoodMeanOf(1)) >>> 0
  const up = (code | SP_ASIDE) >>> 0
  assert.ok(words.spAside(up) && !words.spAside(code))
  for (const read of [
    'spFramesHeld',
    'spFastHeld',
    'spOcclusionFramesHeld',
    'spDeviationHeld',
    'spHoodMeanHeld',
  ] as const)
    assert.equal(words[read](up), words[read](code), read)
  assert.equal(words.spHoodMeanHeld(code), 1, 'the mean whole, past the deviation and the bit')
  assert.equal(
    words.spHoodMeanHeld(words.spHoodMeanOf(0)),
    1 / 255,
    'a neighbourhood taken is never none',
  )
})

test('the filter follows the bit, never the counts: a young pixel whose bit is down is left as the temporal pass wrote it, a settled one whose bit is up gives its own words', () => {
  const other = { light: 0.5, occlusion: 0.5, frames: 0 }
  const down = filterField({ light: 1, occlusion: 0.9, frames: 0, aside: false }, other)
  assert.equal(down.stored, undefined, 'no filtered word')
  assert.equal(down.setAside, undefined, 'and nothing set aside')
  const own = { light: 1, occlusion: 0.9, frames: 8, occlusionFrames: 10, aside: true }
  const up = filterField(own, other)
  assert.deepEqual(up.setAside, written(own).word)
  assert.deepEqual(
    up.stored,
    written(own).word,
    'settled counts: its filtered words are its own, bit for bit',
  )
})

test('the temporal pass sets a young pixel’s words aside, stores no more than a settled one, and lists its tile once, the first to mark it', () => {
  const young = temporalPixel({
    fresh: [1, 1, 1, 0.5],
    occlusion: [0, 1, 0, 0.9],
    hood: [
      [0, 1, 0, 0.9],
      [0, 0, 0, 0],
    ],
  })
  assert.ok(young.aside)
  assert.equal(
    young.stores.size,
    4,
    'the history’s words, the shading, the depth and the light’s short memory',
  )
  assert.deepEqual(
    young.youngTiles.entries,
    [1 | (1 << 16)],
    'the tile (1, 1) of the pixel (10, 10)',
  )
  assert.equal(young.youngTiles.count, 1)
  assert.deepEqual([young.youngTiles.x, young.youngTiles.y], [1, 1], 'one workgroup to dispatch')
  assert.equal(young.youngMarks[1 * 8 + 1], 1)
})

test('where the young history’s words are not held, the temporal pass sets no pixel aside and lists no tile: drawn without its filter', () => {
  const young = temporalPixel(
    { fresh: [1, 1, 1, 0.5], occlusion: [0, 1, 0, 0.9], hood: [] },
    F.temporal | F.occlusion | F.occlusionTemporal,
  )
  assert.equal(young.frames, 0, 'a young pixel')
  assert.equal(young.aside, false)
  assert.equal(young.youngTiles.count, 0)
  assert.ok(young.youngMarks.every((mark) => mark === 0))
  const viewed = temporalPixel(
    { fresh: [1, 1, 1, 0.5], occlusion: [0, 1, 0, 0.9], hood: [] },
    F.temporal | F.occlusion | F.occlusionTemporal | F.historyView,
  )
  assert.equal(viewed.aside, false, 'nor under the view of the history’s frames')
})

test('a pixel that holds nothing keeps its neighbours’ words as its history, so that a still one counts and settles; one that holds its own keeps its own', () => {
  const empty = filterField(
    { light: 0, occlusion: 0, frames: 0, none: true },
    { light: 0.5, occlusion: 0.5, frames: 0 },
  )
  assert.ok(empty.stored![3] !== 0, 'filled from its neighbours')
  assert.deepEqual(empty.setAside, empty.stored, 'and that is the history laid back')
  const own = { light: 1, occlusion: 0.9, frames: 0 }
  const held = filterField(own, { light: 0.5, occlusion: 0.5, frames: 0 })
  assert.deepEqual(held.setAside, written(own).word, 'its own samples, never its neighbours’')
})
