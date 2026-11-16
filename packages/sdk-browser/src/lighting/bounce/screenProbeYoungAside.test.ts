// The screen probes' young history's bit: the temporal pass's part (the bit that sets a pixel's words aside, the tiles listed once, a
// settled pixel that pays nothing), the one predicate the filter and the copies read, and the young words not held (the copies:
// `screenProbeYoungCopy.test.ts`; the view of the history's frames: `screenProbeHistoryFramesView.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { SP_ASIDE } from './screen/historyWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { temporalShader } from '../../modules/bounce/screen/temporalWgsl.ts'
import { LONGEST, settledPixel, temporalPixel } from './temporalPixel.fixture.ts'
import { words, asideOf, written, filterField } from './screenProbeYoung.fixture.ts'

test('a settled pixel pays nothing: the temporal pass stores its four textures alone, sets no word aside and lists no tile, and the filter stores nothing', () => {
  const seen = filterField(
    { light: 1, occlusion: 0.9, frames: 8, occlusionFrames: 10 },
    { light: 0.5, occlusion: 0.5, frames: 0 },
  )
  assert.equal(seen.stored, undefined, 'nothing stored over the temporal pass’s words')
  assert.equal(seen.setAside, undefined, 'nor set aside')
  const settled = settledPixel()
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
  const pixelOf = (counts: number[]) => settledPixel(counts)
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
  const pixelOf = (flags: number) => settledPixel(undefined, flags)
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

test('a workgroup’s pixels mark their tile with one atomic of the device’s memory, the first of them to set its words aside, and list it once', () => {
  // The marks of the 8 × 8 tiles of a 64 by 64 image, each write to them one atomic, and their list, shared by the workgroups.
  let atomics = 0
  const youngMarks = new Proxy(new Array<number>(64).fill(0), {
    set(marks, key, value: number) {
      atomics++
      marks[Number(key)] = value
      return true
    },
  })
  const youngTiles = { x: 0, y: 0, one: 1, count: 0, entries: [] as number[] }
  /** The workgroup of the tile `tile`, its memory its own, each of its 64 pixels setting its words aside where `aside` says. */
  const workgroup = (tile: number[], aside: (lane: number) => boolean) => {
    const { spMarkYoung } = shaderRun<{ spMarkYoung: (pixel: number[], code: number) => void }>(
      temporalShader(1, [4, 2], true, 1),
      ['spMarkYoung'],
      {
        sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0], mode: [0, 0, F.youngHistory, 0] },
        youngMarks,
        youngTiles,
        spTileMarked: 0,
      },
    )
    for (let lane = 0; lane < 64; lane++)
      spMarkYoung(
        [tile[0]! * 8 + (lane % 8), tile[1]! * 8 + Math.floor(lane / 8)],
        aside(lane) ? SP_ASIDE : 0,
      )
  }
  workgroup([1, 1], (lane) => lane % 3 !== 0)
  assert.equal(atomics, 1, 'one mark for the 42 pixels set aside')
  assert.deepEqual(youngTiles.entries, [1 | (1 << 16)])
  workgroup([2, 1], () => false)
  assert.equal(atomics, 1, 'none where no pixel is set aside')
  workgroup([2, 1], (lane) => lane === 63)
  assert.equal(atomics, 2, 'one where its last pixel alone is')
  assert.deepEqual(youngTiles.entries, [1 | (1 << 16), 2 | (1 << 16)])
  assert.equal(youngTiles.count, 2)
  assert.equal(youngMarks[1 * 8 + 1], 1)
  assert.equal(youngMarks[1 * 8 + 2], 1)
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
