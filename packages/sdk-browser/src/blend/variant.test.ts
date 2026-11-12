// `sameVariant`, the one definition of two blend variants being the same, which "the programs follow the world", "a build was refused for it"
// and the feedback set aside compare: every field of the variant, an absent sorting switch off, the water's cut left out where asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sameVariant, type BlendVariant } from './variant.ts'

/** The eight variants, each field on or off by a bit of the index: the cut the first, the object shadow the second, the sorting the third. */
const VARIANTS: readonly BlendVariant[] = Array.from({ length: 8 }, (_, index) => ({
  exclusion: (index & 1) !== 0,
  objectShadow: (index & 2) !== 0,
  oit: (index & 4) !== 0,
}))

test('of the eight variants, each is the same as itself alone: every field is compared', () => {
  for (const [i, a] of VARIANTS.entries())
    for (const [j, b] of VARIANTS.entries())
      assert.equal(sameVariant(a, b), i === j, `${JSON.stringify(a)} and ${JSON.stringify(b)}`)
})

test('the water’s cut left out, two variants differing by it alone are the same, and no others', () => {
  for (const [i, a] of VARIANTS.entries())
    for (const [j, b] of VARIANTS.entries())
      assert.equal(
        sameVariant(a, b, false),
        (i | 1) === (j | 1),
        `${JSON.stringify(a)} and ${JSON.stringify(b)}`,
      )
})

test('a variant without the sorting switch is the one with it off', () => {
  const made = { exclusion: false, objectShadow: true }
  assert.equal(sameVariant(made, { ...made, oit: false }), true)
  assert.equal(sameVariant({ ...made, oit: false }, made), true)
  assert.equal(sameVariant(made, { ...made, oit: true }), false)
})
