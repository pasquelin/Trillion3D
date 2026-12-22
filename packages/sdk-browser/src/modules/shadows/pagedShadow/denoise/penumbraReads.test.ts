// What a pixel reads and walks to gather the suns' penumbra (`penumbraWgsl.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../../../math/src/sequence/lists.ts'
import { penumbraOf } from './penumbra.fixture.ts'
import { SIZE, MIDDLE, away, drawn } from './penumbraCells.fixture.ts'
import { BANDS } from './penumbraTiles.fixture.ts'

// The taps read a hundred texels a pixel; the group reads those about its tile once for its 64 pixels.
test('a pixel by an edge reads some twenty texels, the reduction of the tiles about it counted', () => {
  for (const radius of [1.5, 3, 6, 12, 24, 30]) {
    const share = (x: number) => drawn(x + 0.5 - MIDDLE)
    const distance = (x: number) => (share(x) < 1 ? away(radius) : -1)
    const reads = penumbraOf({ size: SIZE, share, distance }).readsAPixel()
    assert.ok(reads < 20, `${radius} pixels: ${reads}`)
  }
})

// Each pixel walked the whole square of cells of every band twice: up to 890 turns in a tile four bands reach.
test('a pixel walks the cells of its own ellipses alone, in a tile every band reaches too', () => {
  // Bars of shadow four pixels wide, their occluders farther from a pair of rows to the next.
  const reaches = [3, 6, 12, 28]
  const share = (x: number) => (x % 8 < 4 ? 0 : 1)
  const distance = (x: number, y: number) => (share(x) < 1 ? away(reaches[(y >> 1) % 4]!) : -1)
  const mixed = penumbraOf({ size: SIZE, share, distance })
  assert.equal(BANDS.pnFlagBands(mixed.flags[6 * 12 + 6]!, 0), 15)
  const turns = (at: (x: number, y: number) => number) =>
    [0, 1, 2, 3, 4, 5, 6, 7].map((k) => at(MIDDLE + k, MIDDLE + ((3 * k) % 8)))
  assert.ok(maxOf(turns(mixed.turnsAt)) < 320, `${turns(mixed.turnsAt)}`)
  for (const radius of [3, 6, 12, 28]) {
    const shade = (x: number) => drawn(x + 0.5 - MIDDLE)
    const one = penumbraOf({
      ...{ size: SIZE, share: shade },
      distance: (x) => (shade(x) < 1 ? away(radius) : -1),
    })
    const each = turns(one.turnsAt)
    assert.ok(maxOf(each) < 160, `${radius} pixels: ${each}`)
  }
})
