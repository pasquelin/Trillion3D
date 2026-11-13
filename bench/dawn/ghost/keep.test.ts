// The keeper of the worst frames: the error map drawn on a fixed scale whatever the map's own
// worst, the mask in white, the first `count` ranked shots written as PNGs that read back as
// given, and the maps of the worst frames held in the order the path's ranking gives.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { judgePath, type ShotError } from './judge.ts'
import { errorPicture, keepWorst, maskPicture, WorstMaps, type KeptShot } from './keep.ts'

/** The RGBA pixels of a picture, four bytes a pixel. */
const pixels = (rgba: Uint8Array) =>
  Array.from({ length: rgba.length / 4 }, (_, i) => [...rgba.subarray(i * 4, i * 4 + 4)])

test('an error map is drawn on a fixed scale: black, red, yellow, white at 0, 1/3, 2/3, 1', () => {
  assert.deepEqual(pixels(errorPicture(Float32Array.of(0, 1 / 3, 2 / 3, 1, 0.5))), [
    [0, 0, 0, 255],
    [255, 0, 0, 255],
    [255, 255, 0, 255],
    [255, 255, 255, 255],
    [255, 128, 0, 255],
  ])
  assert.deepEqual(
    pixels(errorPicture(Float32Array.of(0.5, 0.25))),
    [
      [255, 128, 0, 255],
      [191, 0, 0, 255],
    ],
    'the same error, the same colour, whatever the map’s worst',
  )
})

test('a mask is drawn white where it holds, black elsewhere', () => {
  assert.deepEqual(pixels(maskPicture(Uint8Array.of(1, 0, 255))), [
    [255, 255, 255, 255],
    [0, 0, 0, 255],
    [255, 255, 255, 255],
  ])
})

/** A 4 × 2 shot of frame `frame`: live and reference greys, an error map, a mask if asked. */
function shot(frame: number, withMask: boolean): KeptShot {
  const grey = (level: number) => ({ width: 4, height: 2, rgba: new Uint8Array(32).fill(level) })
  return {
    frame,
    live: grey(frame * 10),
    reference: grey(200),
    map: Float32Array.from({ length: 8 }, (_, i) => i / 8),
    mask: withMask ? Uint8Array.of(1, 1, 0, 0, 0, 0, 1, 1) : null,
  }
}

test('the first count shots are written, ranked, each picture reading back as given', () => {
  const folder = join(mkdtempSync(join(tmpdir(), 'ghost-keep-')), 'worst')
  const shots = [shot(7, true), shot(3, false), shot(5, true)]
  const written = keepWorst(folder, 'forwardRun', shots, 2)
  const names = ['live', 'reference', 'error', 'mask']
  assert.deepEqual(written, [
    ...names.map((kind) => join(folder, `forwardRun-1-frame7-${kind}.png`)),
    ...names.slice(0, 3).map((kind) => join(folder, `forwardRun-2-frame3-${kind}.png`)),
  ])
  const read = (file: string) => decodePng(readFileSync(file)).rgba
  assert.deepEqual(read(written[0]), shots[0].live.rgba)
  assert.deepEqual(read(written[1]), shots[0].reference.rgba)
  assert.deepEqual(read(written[2]), errorPicture(shots[0].map))
  assert.deepEqual(read(written[3]), maskPicture(shots[0].mask!))
  assert.deepEqual(read(written[4]), shots[1].live.rgba)
  assert.ok(!existsSync(join(folder, 'forwardRun-3-frame5-live.png')), 'the third is not kept')
})

test('a shot whose map is not its pictures’ size is refused before any file', () => {
  const folder = join(mkdtempSync(join(tmpdir(), 'ghost-keep-')), 'refused')
  const wrong = { ...shot(1, false), map: new Float32Array(7) }
  assert.throws(() => keepWorst(folder, 'p', [shot(2, false), wrong], 2), /BENCH_GHOST_SIZE/)
  assert.ok(!existsSync(folder))
})

test('the maps held are the worst frames’, in the order of the path’s ranking', () => {
  const means = [0.1, 0.4, 0.2, 0.4, 0.3]
  const errors = means.map((mean): ShotError => ({
    mean,
    p95: mean,
    worst: mean,
    inMask: null,
    settledMean: null,
    map: Float32Array.of(mean),
  }))
  const worst = new WorstMaps(2)
  errors.forEach((error, frame) => worst.offer(frame, error))
  const held = worst.held()
  assert.deepEqual(
    held.map(({ frame, mean, map }) => [frame, mean, map[0]]),
    [
      [1, 0.4, Math.fround(0.4)],
      [3, 0.4, Math.fround(0.4)],
    ],
  )
  const ranked = judgePath(errors.map((error, frame) => ({ frame, error }))).worstFrames
  assert.deepEqual(
    held.map(({ frame }) => frame),
    ranked.slice(0, 2),
    'as worstFrames ranks',
  )
})
