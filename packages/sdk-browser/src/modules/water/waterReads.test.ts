// How many depths of the scene's copy a pixel of thin water reads: the bent ray's cost, bounded over calm water, waves, a rough bed and beside the edge of an
// object standing in it (#1743). The volume is the shipped one (`waterRefraction.fixture.ts`), at the settings of the quality `max`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { seen, type Shot } from './waterRefraction.fixture.ts'

const VIEW = [960, 540] as const
/** Low over the water, as a person on its bank. */
const BANK: Shot = { depth: 0.4, eye: 1.6, pitch: 21.8, display: VIEW }
const WAVE = { lean: 4, turn: 120 }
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
  const finest = { thinWaterRefractionReads: 64, thinWaterRefractionStride: 1 }
  let [off, count] = [0, 0]
  for (let y = 351; y < 374; y += 2) {
    const at = [520.5 / VIEW[0], y / VIEW[1]],
      [got, fine] = [seen({ ...shot, at }), seen({ ...shot, at, settings: finest })]
    assert.equal(got.pole, 1, `the row ${y} shows the pole`)
    off += Math.hypot(got.got[0]! - fine.got[0]!, got.got[1]! - fine.got[1]!)
    count++
  }
  assert.ok(off / count < 1, `${off / count} pixels away on the mean`)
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
