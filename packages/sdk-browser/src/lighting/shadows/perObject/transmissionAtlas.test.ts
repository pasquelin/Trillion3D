import test from 'node:test'
import assert from 'node:assert/strict'
import { packTranslucentShadows, sortByArea, writeShadowTile } from './transmissionAtlas.ts'

test('the atlas packs the largest first, a new atlas where one is full', () => {
  const shadows = sortByArea([
    { resolutionX: 8, resolutionY: 8 },
    { resolutionX: 120, resolutionY: 120 },
    { resolutionX: 120, resolutionY: 120 },
    { resolutionX: 60, resolutionY: 120 },
  ])
  assert.equal(shadows[0]!.resolutionX, 120)
  const { slots, atlases } = packTranslucentShadows(shadows, 256)
  assert.equal(slots.length, 4)
  // Three 128 squares and a 68 x 128 do not fit a 256 atlas twice: 128 + 128 across, two rows of two at most.
  assert.equal(atlases, 1)
  assert.deepEqual(slots[0], { atlas: 0, x: 0, y: 0 })
  const rects = slots.map((s, i) => ({
    s: s!,
    w: shadows[i]!.resolutionX + 8,
    h: shadows[i]!.resolutionY + 8,
  }))
  for (const a of rects)
    for (const b of rects)
      if (a !== b && a.s.atlas === b.s.atlas)
        assert.ok(
          a.s.x + a.w <= b.s.x ||
            b.s.x + b.w <= a.s.x ||
            a.s.y + a.h <= b.s.y ||
            b.s.y + b.h <= a.s.y,
        )
  const two = packTranslucentShadows(
    [
      { resolutionX: 200, resolutionY: 200 },
      { resolutionX: 200, resolutionY: 200 },
    ],
    256,
  )
  assert.equal(two.atlases, 2)
  assert.equal(packTranslucentShadows([{ resolutionX: 300, resolutionY: 10 }], 256).slots[0], null)
})

test('a rectangle in its atlas maps to a half size, a centre and an interior that reaches one border past its far side', () => {
  const out = new Float32Array(8)
  writeShadowTile(out, 0, 4, { resolutionX: 64, resolutionY: 32, border: 4 }, { x: 8, y: 16 }, 256)
  assert.deepEqual(
    [...out.slice(0, 4)],
    [32 / 256, 16 / 256, 12 / 256 + 32 / 256, 20 / 256 + 16 / 256],
  )
  assert.deepEqual([...out.slice(4, 8)], [12 / 256, 20 / 256, 80 / 256, 56 / 256])
})
