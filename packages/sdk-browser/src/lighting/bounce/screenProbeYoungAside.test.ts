// The screen probes' young history's bit and copies: the temporal pass's part (the bit that sets a pixel's words aside, the tiles listed
// once, a settled pixel that pays nothing), the one predicate the filter and the copies read, the copy over the history and back, the
// lists emptied, the view of the history's frames, and the young words not held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resetYoungTiles } from './screen/encode.ts'
import { SP_ASIDE } from './screen/historyWgsl.ts'
import { IMAGE_READS } from './screen/imageReads.fixture.ts'
import { screenProbeFlags } from './screen/modeFlags.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { DIAGNOSTICS } from '../../../../sdk-core/src/diagnostic/views.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'
import {
  BOUNCE_LIGHT_VIEW,
  keepsBeautyChain,
  lightViewCode,
  showsRaw,
  taaViewCode,
} from '../../visibility/shader/shadeMode.ts'
import {
  type Pixel,
  words,
  asideOf,
  written,
  AT,
  texture,
  fieldOf,
  filterOf,
  filterField,
  copyOver,
  near,
} from './screenProbeYoung.fixture.ts'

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

test('the copy lays the words of the pixels set aside alone, over the listed tiles alone, within the texture', () => {
  // Set aside: two pixels of the listed tile (2, 2), one of the tile (3, 2) not listed, two of the listed tile (7, 7) and one past the
  // texture's edge at 62 in it.
  const aside = ['20,20', '23,21', '24,20', '57,57', '61,61', '62,62']
  const shading = texture((t) => [0, aside.includes(`${t[0]},${t[1]}`) ? SP_ASIDE | 3 : 3, 0, 0])
  const source = texture((t) => [t[0], t[1], 7, 9])
  const target = texture()
  copyOver(
    shading,
    source,
    target,
    [
      [2, 2],
      [7, 7],
    ],
    [62, 62],
  )
  assert.deepEqual([...target.texels.keys()].sort(), ['20,20', '23,21', '57,57', '61,61'])
  for (const [key, value] of target.texels)
    assert.deepEqual(value, [...key.split(',').map(Number), 7, 9], key)
})

test('the lighting reads the filtered words where the bit is up and the history’s elsewhere; the next image’s temporal pass reads the history as it was written', () => {
  // The pixel set aside amid young neighbours, set aside too, and one settled beside it; the filter run over the whole tile.
  const own = { light: 1, occlusion: 0.9, frames: 0 }
  const settled = { light: 0.25, occlusion: 0.75, frames: 8, occlusionFrames: 10 }
  const beside = [AT[0] + 1, AT[1]]
  const other = (t: number[]) =>
    t[0] === beside[0] && t[1] === beside[1] ? settled : { light: 0.5, occlusion: 0.5, frames: 0 }
  const field = fieldOf(own, other)
  const before = (t: number[]) => written(t[0] === AT[0] && t[1] === AT[1] ? own : other(t)).word
  // The history's other turn, which this image's temporal pass read: what the last image kept.
  const last = texture(() => [1, 2, 3, 4])
  const youngWords = texture()
  filterOf(field, { filtered: youngWords, aside: last, whole: true })
  copyOver(field.shading, youngWords, field.words, [[2, 2]])
  assert.deepEqual(
    field.words.load(AT),
    youngWords.at(AT),
    'the filtered words at the pixel set aside',
  )
  assert.notDeepEqual(field.words.load(AT), before(AT))
  assert.deepEqual(field.words.load(beside), before(beside), 'the history’s at the settled pixel')
  // The next image: its turn's texture holds the words set aside, laid back over the history its temporal pass reads.
  copyOver(field.shading, last, field.words, [[2, 2]])
  for (let y = 16; y < 24; y++)
    for (let x = 16; x < 24; x++)
      assert.deepEqual(field.words.load([x, y]), before([x, y]), `${x}, ${y}`)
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

test('every closure’s list of young tiles is emptied before the temporal passes', () => {
  const copies: unknown[][] = []
  const encoder = { copyBufferToBuffer: (...args: unknown[]) => void copies.push(args) }
  const [head, first, second] = ['head', 'first', 'second'] as unknown as GPUBuffer[]
  resetYoungTiles(
    encoder as never,
    { listHead: head, young: first, closures: { sets: [{ young: second }] } } as never,
  )
  assert.deepEqual(copies, [
    [head, 0, first, 0, 16],
    [head, 0, second, 0, 16],
  ])
})

test('the view of the history’s frames is a raw view of the bounced light alone, listed with the probes, and its image raises the flag', () => {
  const mode = 'screen-probe-history-frames'
  assert.equal(lightViewCode(mode), BOUNCE_LIGHT_VIEW)
  assert.ok(showsRaw(mode) && !keepsBeautyChain(mode))
  assert.equal(taaViewCode(mode), 1, 'the counts stored, not accumulated by the temporal resolve')
  assert.deepEqual([DIAGNOSTICS[mode].group, DIAGNOSTICS[mode].available], ['probes', true])
  const settings = screenProbeSettings()
  assert.equal(
    screenProbeFlags(settings, { ...IMAGE_READS, historyView: true }) & F.historyView,
    F.historyView,
  )
  assert.equal(screenProbeFlags(settings, IMAGE_READS) & F.historyView, 0, 'none at any other view')
  assert.equal(
    screenProbeFlags(settings, { ...IMAGE_READS, youngHistory: true }) & F.youngHistory,
    F.youngHistory,
    'the young history’s words held: the bit that lets pixels be set aside',
  )
  assert.equal(
    screenProbeFlags(settings, IMAGE_READS) & F.youngHistory,
    0,
    'none where they are not',
  )
})

test('while the view of the history’s frames is drawn, the temporal pass sets every lit pixel aside, a settled one too', () => {
  const settled = temporalPixel(
    {
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 1, 0, 0.6],
      hood: [
        [0, 1, 0, 0.6],
        [0.2, 0.2, 0.2, 0.2],
      ],
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts: [LONGEST, 0, LONGEST] },
    },
    F.temporal | F.occlusion | F.occlusionTemporal | F.youngHistory | F.historyView,
  )
  assert.ok(settled.aside)
  assert.equal(settled.youngTiles.count, 1, 'its tile listed')
  assert.equal(settled.frames, LONGEST, 'its counts as they are')
})

test('the view of the history’s frames gives the lighting a pixel’s counts in place of its words, under the exposure, and sets its words aside as written', () => {
  const exposure = 0.25
  const shown = (own: Pixel) => {
    const { filtered, aside } = filterOf(fieldOf(own, { light: 0.5, occlusion: 0.5, frames: 0 }), {
      flags: F.historyView,
      exposure,
    })
    assert.deepEqual(aside.at(AT), written(own).word, 'its history’s words set aside')
    const word = filtered.at(AT)!
    const occlusion = words.spBentUnpack(word[3])
    near(occlusion[3], 1, 'all open: the lighting reads its light')
    near(occlusion[1], 1, 'along its normal')
    return words.unpackLight(word[0]).map((c) => c * exposure)
  }
  // Two images of light, the longest of occlusion: red a fifth, green full, blue where the filter stands in; eight: none.
  const cases: [string, number, number[]][] = [
    ['young', 2, [0.2, 1, 1]],
    ['settled', 8, [0.8, 1, 0]],
  ]
  for (const [what, frames, expected] of cases) {
    const counts = shown({
      light: 1,
      occlusion: 0.9,
      frames,
      occlusionFrames: LONGEST,
      aside: true,
    })
    for (const [k, c] of expected.entries()) near(counts[k], c, `${what}, channel ${k}`, 0.01)
  }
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
