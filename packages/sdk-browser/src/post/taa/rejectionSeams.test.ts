// The shading rejection at the seams of its tiles (`rejectionNetworkWgsl.ts`): past the tile's
// edge the network reads the edge, never the tile's other side, and how far the rejection a tile
// writes stands from the same rejection run untiled, the flicker measure off and on — on a moving
// field (`movingField`), run in JavaScript from the shipped text (`rejectionField.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { LUMA_TO_CHANNEL } from './colorSpaceWgsl.ts'
import { REJECT_SHADING_OVERSCAN, REJECT_SHADING_STRIDE } from './rejectionNetworkWgsl.ts'
import { TILE } from './rejectionNetwork.fixture.ts'
import {
  type FieldRun,
  flickeredAt,
  measureProgramOf,
  movingField,
  tileBlends,
  tiledBlends,
  untiledMeasures,
} from './rejectionField.fixture.ts'

/** How deep the rejection reads, counted from its text: the hold two 3×3 operators (`minMaxPair`
 *  twice), the measure two (`statisticsAndVariation`, `blurAndMinMax`), its median and its maximum
 *  two; with the flicker measure, its error eight deep (`boxAndPlus`, `annihilateToGuide`'s box,
 *  `blur`, `minMax`, the median and the maximum, `max3x3` twice), then the median and the maximum. */
const REACH = { off: 6, on: 10 }
const PROGRAM = measureProgramOf('rgb10a2unorm')
/** The same through a subgroup of the tile's width: what a device of 32-lane subgroups runs. */
const WAVE_PROGRAM = measureProgramOf('rgb10a2unorm', false, { lanes: TILE, pinned: false })
/** The network's place of a cell as it was: past the tile's edge, the tile's other side. */
const WRAPPED = (x: number, y: number, s: number) =>
  s * TILE * TILE + (y & (TILE - 1)) * TILE + (x & (TILE - 1))

test('a written texel never reads the tile’s other side: a change there leaves every texel whose reach stops short of it as it was', () => {
  // The tile at the field's origin; its far band, the last overscan texels, another field there.
  const far = TILE - REJECT_SHADING_OVERSCAN - REJECT_SHADING_OVERSCAN
  const changed = (x: number, y: number) =>
    x >= far || y >= far ? movingField(x + 101, y + 57) : movingField(x, y)
  const run = (field: typeof movingField, networkAt?: FieldRun['networkAt']) =>
    tileBlends({ program: PROGRAM, field, size: 4 * TILE, flicker: false, networkAt }, [
      -REJECT_SHADING_OVERSCAN,
      -REJECT_SHADING_OVERSCAN,
    ])
  /** The written texels whose reach, in the tile, stops short of the far band. */
  const near = (at: number) => {
    const x = at % TILE,
      y = Math.floor(at / TILE),
      last = TILE - REJECT_SHADING_OVERSCAN - REACH.off
    return x >= REJECT_SHADING_OVERSCAN && y >= REJECT_SHADING_OVERSCAN && x < last && y < last
  }
  const moved = (networkAt?: FieldRun['networkAt']) => {
    const before = run(movingField, networkAt),
      after = run(changed, networkAt)
    return before.filter((blend, at) => near(at) && blend !== after[at]).length
  }
  assert.equal(moved(), 0, 'held at its edge: no texel reads the far band')
  // The test sees the defect it holds off: wrapped, the texels three to five in read the band.
  assert.ok(moved(WRAPPED) > 0, 'wrapped: some texel reads the far band')
})

test('the rejection a tile writes stands from the untiled one only within the chain’s reach of its edge — how many texels and how far, wrapped and held at the edge', (t) => {
  // Two strides a side: one seam inside each way; a margin past the deepest reach.
  const size = 2 * REJECT_SHADING_STRIDE,
    margin = REACH.on + 2
  /** The texels compared: those past the deepest reach from the field's border, where the border's
   *  own rule (the load held in the screen) is the same tiled and untiled. */
  const compared = (at: number) => {
    const x = at % size,
      y = Math.floor(at / size)
    return [x, y].every((v) => v > REACH.on && v < size - 1 - REACH.on)
  }
  const total = Array.from({ length: size * size }, (_, at) => at).filter(compared).length
  for (const flicker of [false, true]) {
    const reach = flicker ? REACH.on : REACH.off
    const run = { program: PROGRAM, field: movingField, size, flicker }
    const { blends: untiled, errors } = untiledMeasures(run, margin)
    // What the flicker measure hands the rejection and what it rejects, over the blocks whose history
    // flickered and the steady ones: told before the claims, so a red run says where it stops.
    if (flicker)
      for (const flickered of [true, false]) {
        const texels = untiled
          .map((_, at) => at)
          .filter(
            (at) => compared(at) && flickeredAt(at % size, Math.floor(at / size)) === flickered,
          )
        const error = texels.map((at) => errors[at]),
          blend = texels.map((at) => untiled[at])
        const largest = (v: number[]) => Math.max(0, maxOf(v.filter(Number.isFinite)))
        const nan = (v: number[]) => v.filter(Number.isNaN).length
        t.diagnostic(
          [
            `flicker on, ${flickered ? 'flickering' : 'steady'} blocks: ${texels.length} texels`,
            `error handed to the rejection ≠ 0 at ${error.filter((e) => e !== 0).length}, NaN at ${nan(error)}`,
            `largest spread ${LUMA_TO_CHANNEL * largest(error)}`,
            `largest energy kept past the widened clamp, over its delta (1 − blend) ${largest(blend.map((b) => 1 - b))}`,
            `rejected (blend < 1) ${blend.filter((b) => b < 1).length}, blend NaN at ${nan(blend)}`,
          ].join('; '),
        )
      }
    // The error the rejection is handed is a number at every texel: a NaN there turns every blend NaN,
    // which no `blend < 1` counts — the measure would seem to reject nothing.
    assert.ok(
      errors.every(Number.isFinite),
      `flicker ${flicker}: error NaN at ${errors.filter(Number.isNaN).length} texels`,
    )
    // The field moves: the measure has something to tell apart.
    assert.ok(
      untiled.some((blend, at) => compared(at) && blend < 1),
      `flicker ${flicker}: some rejection`,
    )
    const most: Record<string, number> = {}
    for (const [name, networkAt] of [
      ['held at the edge', undefined],
      ['wrapped', WRAPPED],
    ] as const) {
      const { blends, inTile } = tiledBlends({ ...run, networkAt })
      let count = 0
      most[name] = 0
      blends.forEach((blend, at) => {
        if (!compared(at)) return
        const off = Math.abs(blend - untiled[at])
        // Past the chain's reach from the tile's edge the tile holds every texel it reads: exact.
        if (inTile[at] >= reach)
          assert.equal(blend, untiled[at], `${name}, texel ${at}, ${inTile[at]} in`)
        if (off > 0) count++
        most[name] = Math.max(most[name], off)
      })
      t.diagnostic(
        `flicker ${flicker ? 'on' : 'off'}, ${name}: ${count} texels of ${total} differ, by ${most[name]} at most`,
      )
      if (name === 'wrapped') assert.ok(count > 0, `flicker ${flicker}: the seams show wrapped`)
    }
    // The edge held cuts a texel's neighbourhood at the seam; wrapped, it took another place's.
    assert.ok(
      most['held at the edge'] <= most.wrapped,
      `flicker ${flicker}: held ${most['held at the edge']}, wrapped ${most.wrapped}`,
    )
  }
})

// The wave network takes a column across from the neighbouring lane by a shuffle and the rows above
// and below its subgroup from workgroup memory, past the tile's edge its own (`rejectionNetworkWgsl.ts`):
// run by the lanes in lockstep, a shuffle meeting the lanes of its row, it gives the workgroup memory's
// rejection at every texel of the tile, the ones only read too.
test('the subgroup network, the one a device of 32-lane subgroups runs, gives the workgroup memory’s rejection bit for bit, its tile’s edge held the same, the flicker measure off and on', () => {
  // An inner tile of the field: every texel it loads is the field's own.
  const origin = [
    REJECT_SHADING_STRIDE - REJECT_SHADING_OVERSCAN,
    REJECT_SHADING_STRIDE - REJECT_SHADING_OVERSCAN,
  ] as const
  for (const flicker of [false, true]) {
    const run = (program: string) =>
      tileBlends({ program, field: movingField, size: 4 * TILE, flicker }, origin)
    const memory = run(PROGRAM)
    assert.ok(memory.every(Number.isFinite), `flicker ${flicker}: every blend a number`)
    assert.ok(
      memory.some((blend) => blend < 1),
      `flicker ${flicker}: the field moves, some rejection`,
    )
    assert.deepEqual(run(WAVE_PROGRAM), memory, `flicker ${flicker}`)
  }
})
