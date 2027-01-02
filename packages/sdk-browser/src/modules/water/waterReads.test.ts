// How many depths of the scene's copy a pixel of thin water reads: the bent ray's cost, bounded over calm water, waves, a rough bed and beside the edge of an
// object standing in it (#1743). The volume is the shipped one (`waterRefraction.fixture.ts`), at the settings of the quality `max`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { THIN_WATER_PRESET_LEVELS } from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { seen } from './waterRefraction.fixture.ts'
import type { Shot } from './waterShot.fixture.ts'

const VIEW = [960, 540] as const
/** Low over the water, as a person on its bank. */
const BANK: Shot = { depth: 0.4, eye: 1.6, pitch: 21.8, display: VIEW }
const WAVE = { lean: 4, turn: 120 }
/** The ray followed pixel after pixel: what the settings of a quality level are held to. */
const FINEST = { thinWaterRefractionReads: 64, thinWaterRefractionStride: 1 }
const POLE = { x: 0.4, z: -1.5, lean: 0, half: 0.06, top: 2, deep: 0.06 }

/** The reads of the pixels every `across` columns and `down` rows, from the column `from` to `to`: the mean of the whole ones, whose depths are weighed
 *  and which cost ten times a place gone by, the mean of all and their most. */
function reads(shot: Shot, across = 120, down = 80, from = 20, to: number = VIEW[0]) {
  let [whole, all, most, count] = [0, 0, 0, 0]
  for (let y = 100; y < VIEW[1]; y += down)
    for (let x = from; x < to; x += across) {
      const got = seen({ ...shot, at: [(x + 0.5) / VIEW[0], (y + 0.5) / VIEW[1]] })
      whole += got.whole
      all += got.reads
      most = Math.max(most, got.reads)
      count++
    }
  return { whole: whole / count, all: all / count, most }
}

for (const [how, shot, whole, all] of [
  ['calm water', {}, 2.5, 6],
  ['deep calm water', { depth: 2 }, 3.5, 8],
  ['waves', WAVE, 2.7, 5.5],
  ['waves over deep water', { ...WAVE, depth: 2 }, 3.5, 8],
  ['a rough bed', { rough: 0.09 }, 5.2, 8],
  ['the edge of an object', { depth: 0.5, pole: POLE }, 3, 7],
] as const)
  test(`over ${how} a pixel weighs the depths of ${whole} places on the mean, reads ${all} and 21 at the most`, () => {
    const got =
      'pole' in shot ? reads({ ...BANK, ...shot }, 10, 24, 500, 600) : reads({ ...BANK, ...shot })
    assert.ok(got.whole <= whole, `${got.whole} whole reads a pixel`)
    assert.ok(got.all <= all, `${got.all} reads a pixel`)
    assert.ok(got.most <= 21, `${got.most} reads for one pixel`)
  })

test('a long way under deep water meets a pole where a finer one does, within a pixel on the mean', () => {
  const shot: Shot = { ...BANK, depth: 2.2, pole: { ...POLE, z: -4.5 } }
  let [off, count] = [0, 0]
  for (let y = 351; y < 374; y += 2) {
    const at = [520.5 / VIEW[0], y / VIEW[1]],
      [got, fine] = [seen({ ...shot, at }), seen({ ...shot, at, settings: FINEST })]
    assert.equal(got.pole, 1, `the row ${y} shows the pole`)
    off += Math.hypot(got.got[0]! - fine.got[0]!, got.got[1]! - fine.got[1]!)
    count++
  }
  assert.ok(off / count < 1, `${off / count} pixels away on the mean`)
})

/** Four metres of water seen from two metres above it, on a full screen. */
const DEEP: Shot = { depth: 4, eye: 2, pitch: 25, display: [1920, 1080] }
const BEAM = { x: 0, z: -7, lean: 0, half: 3, top: -3, deep: 0.05 }

for (const [level, reads, most] of [
  ['smooth', 4, 5.5],
  ['balanced', 6, 6.5],
  ['fine', 8, 7.5],
  ['max', 12, 9.5],
] as const)
  test(`at the quality ${level} a beam under deep water shows where it stands, by ${reads} places a pixel at the most`, () => {
    const settings = THIN_WATER_PRESET_LEVELS[level]
    let [all, count] = [0, 0]
    for (let y = 130; y < 1080; y += 100)
      for (let x = 592; x < 1420; x += 276) {
        const at = [(x + 0.5) / 1920, (y + 0.5) / 1080],
          [got, fine] = [settings, FINEST].map((settings) =>
            seen({ ...DEEP, pole: BEAM, at, settings }),
          )
        assert.equal(got!.pole > 0.5, fine!.pole > 0.5, `the pixel ${x}, ${y}`)
        all += got!.reads
        count++
        const open = seen({ ...DEEP, at, settings }).reads
        assert.ok(open <= reads + 1, `${open} reads over the bed alone, the pixel's own among them`)
      }
    assert.ok(all / count <= most, `${all / count} reads a pixel`)
  })

test('a ray that comes near a leaning pole under deep water is aimed at it, and meets it', () => {
  const pole = { x: -2, z: -5, lean: 1, half: 0.06, top: 1, deep: 0.06 }
  for (const [x, y] of [
    [1298, 503],
    [1118, 587],
    [1130, 587],
    [1100, 599],
  ] as const) {
    const at = [(x + 0.5) / 1920, (y + 0.5) / 1080]
    assert.equal(seen({ ...DEEP, pole, at }).pole, 1, `the pixel ${x}, ${y}`)
  }
})

test('a mask that refracts all the water moves no pixel of what it shows, by as many reads', () => {
  for (const shot of [{ depth: 2 }, { rough: 0.09 }, { ...WAVE, depth: 2 }] as Partial<Shot>[])
    for (const at of [
      [0.2, 0.3],
      [0.5, 0.45],
      [0.8, 0.7],
    ]) {
      const [bare, masked] = [false, true].map((masked) => seen({ ...BANK, ...shot, at, masked }))
      assert.deepEqual([masked!.got, masked!.reads], [bare!.got, bare!.reads])
    }
})
