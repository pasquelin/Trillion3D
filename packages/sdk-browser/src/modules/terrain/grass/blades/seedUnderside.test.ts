// The blades cleared under the objects over them, in the seeding: a blade whose tip an object comes
// lower than is sown nowhere — neither placed for the image nor, through the same test, for the
// shadows —, a tile the first pass drops for it holds none the second would keep, a high table
// keeps the grass under it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BLADE_TILE, BLADE_UNDERSIDE } from './seedWgsl.ts'
import { bladeCleared, bladeLeaf, bladeLevelSeed, bladeTileShown, ringSlot } from './seed.ts'
import { ground, values, objects, sown, inside } from './seedUnderside.fixture.ts'

test('a blade under a slab is cleared, one under a high table or beside them kept; none without the undersides bound', () => {
  const g = ground(),
    under = objects(g)
  const on = values(g, true)
  assert.ok((on.flags & BLADE_UNDERSIDE) !== 0)
  const all = sown(on, g, under)
  const slab = all.filter(({ s }) => inside(s, 82.05, 93.95)),
    table = all.filter(({ s }) => inside(s, 95.05, 100.95)),
    beside = all.filter(({ s }) => s.root[0] < 81.95 || s.root[2] < 81.95 || s.root[2] > 98.05)
  assert.ok(slab.length > 50 && table.length > 50 && beside.length > 50)
  // The near rings' blades under the slab too, those of their own levels.
  assert.ok(slab.filter(({ k }) => k < 0).length > 50, 'near blades under the slab')
  assert.ok(
    slab.every(({ cleared }) => cleared),
    'under the slab',
  )
  assert.ok(
    table.every(({ cleared }) => !cleared),
    'under the table',
  )
  assert.ok(
    beside.every(({ cleared }) => !cleared),
    'beside them',
  )
  const off = values(g, false)
  assert.ok(sown(off, g, under).every(({ cleared }) => !cleared))
})

test('a tile the first pass drops under an object holds no blade the second would keep', () => {
  const g = ground(),
    under = objects(g),
    uni = values(g, true),
    none = () => false
  let dropped = 0
  assert.ok(uni.fine > 0)
  for (let k = -uni.fine; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!
    for (let j = 0; j < uni.tileSide ** 2; j++) {
      const fx = ox + (j % uni.tileSide) * BLADE_TILE,
        fz = oz + Math.floor(j / uni.tileSide) * BLADE_TILE
      if (
        !bladeTileShown(uni, g, k, fx, fz, none) ||
        bladeTileShown(uni, g, k, fx, fz, none, under)
      )
        continue
      dropped++
      for (let c = 0; c < BLADE_TILE * BLADE_TILE; c++) {
        const x = fx + (c % BLADE_TILE),
          z = fz + Math.floor(c / BLADE_TILE)
        if (!bladeLeaf(uni, x, z, k)) continue
        const s = bladeLevelSeed(uni, g, x, z, k)
        if (s.kept) assert.equal(bladeCleared(uni, under, s), true, `tile ${j} of ring ${k}`)
      }
    }
  }
  assert.ok(dropped > 0, 'the slab drops tiles whole')
})
