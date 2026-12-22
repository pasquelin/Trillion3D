// The narrowest penumbras a sun's disk spreads its shadow by (`penumbraWgsl.ts`), held to the breadth of the exact ones over the edge
// the filtered read already spread.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SIZE, breadth, filteredEdge, litShare, mean, penumbraOf } from './penumbra.fixture.ts'

test('a narrow penumbra is as broad as the exact one: the spread the filtered read gave the edge is taken off, no more', () => {
  const ratios: number[] = []
  for (const radius of [1.5, 2])
    for (const texel of [1 / 3, 1 / 2, 2 / 3]) {
      let broad = 0
      let exact = 0
      for (const turn of [0, 0.3, 0.6, 0.9, 1.2, 1.8, 2.2, 2.7])
        for (const place of [0, 0.25, 0.5, 0.75]) {
          const across = (x: number, y: number) =>
            (x - 16 - place) * Math.cos(turn) + (y - 16) * Math.sin(turn)
          const share = (x: number, y: number) => filteredEdge(across(x, y), texel)
          const distance = (x: number, y: number) =>
            share(x, y) < 1 ? (radius * 20) / SIZE / 0.1 : -1
          broad += breadth(penumbraOf({ share, distance }).row(10, 23))
          exact += breadth(
            Array.from({ length: 14 }, (_, i) => litShare(across(10 + i, 16), radius)),
          )
        }
      ratios.push(broad / exact)
    }
  assert.ok(Math.abs(mean(ratios) - 1) < 0.05, `${ratios}`)
})
