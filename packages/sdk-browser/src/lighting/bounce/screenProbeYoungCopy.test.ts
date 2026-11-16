// The screen probes' young history's copies (`youngWgsl.ts`, `youngCopy`): the words of the pixels set aside laid over the history the
// lighting reads after the filter and laid back before the next image's temporal pass, over the listed tiles alone, and the lists of
// young tiles emptied before the temporal passes.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resetYoungTiles,
} from '../../modules/bounce/kit.fixture.ts'
import { SP_ASIDE } from './screen/historyWgsl.ts'
import { written, AT, texture, fieldOf, filterOf, copyOver } from './screenProbeYoung.fixture.ts'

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
