// The cells of the translucent light volume an image makes for its water: those about the water where nothing else reads the volume, all of
// them else; and what the volume's programs read there — no cell that was not made, by the filter nor by the history.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import { TRANSLUCENT_BOUNCE_RULES } from '../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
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

const VALUES = resolveSettings(TRANSLUCENT_BOUNCE_RULES, {})

/** The cells an image of the session, seen on a display wide enough to hold the margin, makes of a grid of `pixels` pixels a cell under the settings `settings`;
 *  and where its water lies. */
function cells(session: Session, settings: Partial<typeof VALUES> = {}, pixels = 1) {
  const size = [320, 240],
    [x, y] = size.map((side) => Math.ceil(side / pixels)) as [number, number],
    gpu = Object.create(session.rt.gpu, { targetSize: { value: size } }) as object,
    rt = Object.create(session.rt, { gpu: { value: gpu } }) as Session['rt'],
    window = new Uint32Array(4)
  cellsRead(window, rt, { ...VALUES, ...settings }, { x, y })
  return { window: [...window], whole: [0, 0, x, y], rect: waterRect(new Float64Array(4), rt, 8) }
}

test('the water alone asks the cells its light is made of: those it reads, those the filter averages about them, two more for the history; another reader all of them', async () => {
  await over([pond], FRONT, async (session) => {
    const { whole, rect } = cells(session)
    const about = (settings: Partial<typeof VALUES>, margin: number) =>
      assert.deepEqual(
        cells(session, settings).window,
        whole.map((most, side) =>
          side < 2 ? Math.max(0, rect[side]! - margin) : Math.min(most, rect[side]! + margin),
        ),
        JSON.stringify(settings),
      )
    about({}, 6)
    about({ translucentBounceSpatialFilterSampleCount: 12 }, 15)
    about({ translucentBounceSpatialFilter: false }, 3)
    about({ translucentBounceTemporalReprojection: false }, 4)
  })
  // A surface reads the cell at its share of the image, whatever the pixels a cell was asked.
  await over([pond], FRONT, async (session) => {
    for (const pixels of [3, 7, 12, 31]) {
      const { window, whole, rect } = cells(
        session,
        { translucentBounceSpatialFilter: false },
        pixels,
      )
      for (const side of [0, 1, 2, 3]) {
        const most = whole[(side % 2) + 2]!,
          at = (rect[side]! / [320, 240][side % 2]!) * most
        if (side < 2) assert.ok(window[side]! <= Math.max(0, at - 3), `${pixels} pixels a cell`)
        else assert.ok(window[side]! >= Math.min(most, at + 3), `${pixels} pixels a cell`)
      }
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
