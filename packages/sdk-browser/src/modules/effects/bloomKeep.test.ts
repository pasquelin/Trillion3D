// A chain whose blooms drop to fewer gives back what the blooms past its count held (`keepBlooms`):
// their sets of passes disposed, and their blends — which name the glow and the dirt mask views of
// those sets — dropped with them, the glow left to the composition by one of them too. Red where the
// resize kept the blends whole: their records named the views of disposed sets for as long as the
// chain held fewer blooms.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FusedBlend } from './webgpuKinds.ts'
import { keepBlooms } from './webgpuBloom.ts'

type State = Parameters<typeof keepBlooms>[0]

/** A bloom's set of passes: whether it was disposed. */
const bloomSet = () => ({
  disposed: false,
  dispose() {
    this.disposed = true
  },
})

/** A blend over a glow and a mask of its own. */
const blendOf = (name: string): FusedBlend =>
  ({
    glow: { name: `${name} glow` },
    keeps: false,
    keep: [1, 1, 1],
    mask: { name: `${name} mask` },
    factor: [0, 0, 0],
  }) as unknown as FusedBlend

test('a chain of three blooms become one keeps no blend, nor glow, of the two given back', () => {
  const sets = [bloomSet(), bloomSet(), bloomSet()]
  const blends = ['first', 'second', 'third'].map(blendOf)
  let looks = 3
  const s = {
    sets: [...sets],
    blends: [...blends],
    blend: blends[2],
    composite: { keep: (count: number) => void (looks = count) },
  } as unknown as State
  keepBlooms(s, 1, () => {
    throw new Error('no set made')
  })
  assert.deepEqual(
    sets.map((set) => set.disposed),
    [false, true, true],
    'the two sets past the count disposed',
  )
  assert.equal(s.sets.length, 1)
  assert.deepEqual(s.blends, [blends[0]], 'the first bloom’s blend alone')
  assert.equal(s.blend, undefined, 'the glow the third left to the composition let go')
  assert.equal(looks, 1, 'one composite’s look')
})

test('a chain that grows makes a set a bloom more and keeps every blend and the glow left to the composition', () => {
  const blends = ['first'].map(blendOf)
  const s = {
    sets: [bloomSet()],
    blends: [...blends],
    blend: blends[0],
    composite: { keep: () => {} },
  } as unknown as State
  let made = 0
  keepBlooms(s, 3, () => {
    made++
    return bloomSet() as unknown as ReturnType<Parameters<typeof keepBlooms>[2]>
  })
  assert.deepEqual([made, s.sets.length, s.blends.length], [2, 3, 1])
  assert.equal(s.blend, blends[0])
})
