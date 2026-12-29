// The cells of the translucent light volume an image makes for its water: those about the water where nothing else reads the volume, all of
// them else; and what the volume's programs read there — no cell that was not made, by the filter nor by the history.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import type { TranslucentBounceGrid } from '../../lighting/translucentBounce/layout.ts'
import {
  cellsHeld,
  cellsRead,
  filterGiProgram,
  MARK_GI_PROGRAM,
  integrateGiProgram,
} from '../bounce/kit.fixture.ts'
import { FRONT, over, type Session } from './waterOutOfView.fixture.ts'
import { pond } from './waterSession.fixture.ts'
import { waterRect } from './waterShown.ts'

/** The cells an image of the session, seen on a display wide enough to hold the margin, makes of a grid of one pixel a cell; and where its water lies. */
function cells(session: Session) {
  const [x, y] = [320, 240],
    gpu = Object.create(session.rt.gpu, { targetSize: { value: [x, y] } }) as object,
    rt = Object.create(session.rt, { gpu: { value: gpu } }) as Session['rt'],
    window = new Uint32Array(4)
  cellsRead(window, rt, { x, y, z: 4, shift: 0 } as TranslucentBounceGrid)
  return { window: [...window], whole: [0, 0, x, y], rect: waterRect(new Float64Array(4), rt) }
}

test('the water alone asks the cells within eight of it, in whole workgroups; another reader all of them', async () => {
  await over([pond], FRONT, async (session) => {
    const { window, whole, rect } = cells(session)
    assert.notDeepEqual(window, whole)
    for (const axis of [0, 1]) {
      const [first, end] = [window[axis]!, window[axis + 2]!],
        most = whole[axis + 2]!
      assert.equal(first % 8, 0)
      assert.ok(end % 8 === 0 || end === most)
      assert.ok(first === 0 || (first <= rect[axis]! - 8 && first > rect[axis]! - 16))
      assert.ok(end === most || (end >= rect[axis + 2]! + 8 && end < rect[axis + 2]! + 16))
    }
  })
  await over([pond, MEMBERS.pane], FRONT, async (session) => {
    const { window, whole } = cells(session)
    assert.deepEqual(window, whole, 'a pane reads the volume too')
  })
})

test('a volume is whole only once every cell it makes has its history', () => {
  const past = Uint32Array.of(8, 8, 24, 24)
  assert.ok(cellsHeld({ window: Uint32Array.of(8, 8, 24, 24), past }))
  assert.ok(cellsHeld({ window: Uint32Array.of(16, 8, 24, 16), past }))
  assert.ok(!cellsHeld({ window: Uint32Array.of(0, 8, 24, 24), past }))
  assert.ok(!cellsHeld({ window: Uint32Array.of(8, 8, 24, 32), past }))
})

/** A volume of 32 by 24 cells whose image makes those from (8, 8) to (24, 16). */
const GI = {
  grid: [32, 24, 4, 4],
  window: [8, 8, 24, 16],
  past: [8.5 / 32, 8.5 / 24, 23.5 / 32, 15.5 / 24],
}

test('the filter writes the cells made and averages no other', () => {
  const read: number[][] = [],
    written: number[][] = []
  const run = shaderRun<Record<'filterX' | 'filterY', (at: number[]) => void>>(
    filterGiProgram('rgba16float'),
    ['filterX', 'filterY'],
    {
      gi: { ...GI, trace: [2, 0, 0, 0], spatial: [3, 0.1, 1, 0], temporal: [0, 0, 0, 0] },
      coneIn: {},
      coneOut: {},
      giQuantize: (light: number[]) => light,
      textureLoad: (_: object, at: number[]) => (read.push(at), [1, 1, 1, 1]),
      textureStore: (_: object, at: number[], light: number[]) => {
        written.push(at)
        assert.ok(Math.abs(light[0]! - 1) < 1e-6)
      },
    },
  )
  for (const at of [
    [0, 0, 0],
    [31, 15, 3],
  ]) {
    run.filterX(at)
    run.filterY(at)
  }
  assert.deepEqual(written[0], [16, 16, 0])
  assert.deepEqual(written[2], [47, 31, 3])
  for (const [x, y] of read) assert.ok(x! >= 16 && x! < 48 && y! >= 16 && y! < 32, `${x}, ${y}`)
})

test('the marks are asked at the cells made alone', () => {
  const marked: number[][] = []
  const { markCells } = shaderRun<{ markCells: (id: number[]) => void }>(
    MARK_GI_PROGRAM,
    ['markCells'],
    {
      gi: { ...GI, temporal: [0, 0, 0, 1], jitter: [0, 0, 0, 0] },
      bounce: { counts: [0, 0, 0, 1] },
      giVisible: () => true,
      giCellPoint: (cell: number[]) => cell,
      markPointBiased: (at: number[]) => void marked.push(at),
    },
  )
  markCells([0, 0, 0])
  markCells([15, 7, 3])
  assert.deepEqual(marked, [
    [8, 8, 0],
    [23, 15, 3],
  ])
})

test('a cell takes no history from beyond the cells the image before made', () => {
  let uvw = [0, 0, 0]
  const run = shaderRun<{ giHistory: (cell: number[]) => { ok: boolean } }>(
    integrateGiProgram('rgba16float', 'rgba16float'),
    ['giHistory'],
    {
      gi: { ...GI, previous: { mul: () => [0, 0, 0, 1] }, eyeMoved: [0, 0, 0, 0] },
      ...{ history: {}, historySampler: null },
      giCellOffset: () => [0, 0, 0],
      giVolumeCoord: () => uvw,
      giSampleVolume: () => [
        [1, 1, 1],
        [1, 1, 1],
      ],
    },
  )
  const kept = (x: number, y: number) => (
    (uvw = [x / 32, y / 24, 0.5]),
    run.giHistory([9, 9, 0]).ok
  )
  assert.ok(kept(8.5, 8.5))
  assert.ok(kept(23.4, 15.4))
  assert.ok(!kept(8.4, 12))
  assert.ok(!kept(23.6, 12))
  assert.ok(!kept(12, 15.6))
})
