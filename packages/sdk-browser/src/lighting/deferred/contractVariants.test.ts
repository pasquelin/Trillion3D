// The lit programs of a pass (`contractVariants.ts`): `pick` asks for the program and lends it once compiled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createLitVariants } from './contractVariants.ts'

test('pick asks for the program and lends it once compiled, asking no other', async () => {
  let builds = 0
  const variants = createLitVariants<{ id: number }>(async () => ({ id: ++builds }), {
    twins: false,
  })
  assert.equal(builds, 0, 'nothing asked')
  assert.equal(variants.pick(false, false, 0), undefined, 'compiling')
  assert.equal(builds, 1)
  await variants.settle()
  assert.equal(variants.pick(false, false, 0)?.id, 1)
  assert.equal(builds, 1, 'lending asks no other')
})

// A pass's lit programs are a table of `2 << CUTS.length` slots, of which a frame asks a handful:
// each slot is made at its first ask (#1677). Made whole, the table cost every build of the
// transparent pass's programs tens of thousands of objects, the collector's work around them.
test('a pass makes the slot of a program at its first ask alone, a read of another making none', async () => {
  const variants = createLitVariants<{ id: number }>(async () => ({ id: 1 }))
  assert.equal(variants.slots, 0, 'none made')
  assert.equal(variants.lent(false, true, 5), undefined, 'a read of one never asked lends none')
  assert.equal(variants.slots, 0, 'and makes none')
  variants.pick(false, false, 0)
  await variants.settle()
  assert.ok(
    variants.slots > 0 && variants.slots <= 2,
    `${variants.slots} slots: the one asked, its twin`,
  )
  assert.equal(variants.pick(false, false, 0)?.id, 1)
})
