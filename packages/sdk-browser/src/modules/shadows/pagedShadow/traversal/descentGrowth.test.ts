// The shadow views' descent grows the bounds of a placement by the reach of its offsets only in the
// maps that allow them (`pagedShadowDescentGrowth`), and carries the grown box with its sphere.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import {
  MOBILITY_OFFSET_ALWAYS,
  MOBILITY_OFFSET_INVALIDATES,
} from '../../../../lighting/shadows/mobilityBits.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'

const DESCENT = pagedShadowDescentWgsl(SUNS_LAYOUT)
const C = wgslConstants(DESCENT)

// Where the offsets' reach grows a placement's bounds: the maps that allow its offset — it may
// invalidate its shadows, and it is evaluated whatever the distance says, or the map's level is not
// past the distance its object stops at — grow them by the mark's whole reach; the others by the
// deformation's alone, which the placement's section of the buffer carries (`pagedShadowBareReach`).
test('a map grows the bounds of a placement by its offsets’ reach only where it allows them', () => {
  /** The placement's words, and the mark's whole reach of 0.75, 0.25 of it the deformation's. */
  const growth = (word: number, disableSq: number, threshold: number, deform = 0.25) => {
    const { pagedShadowDescentGrowth } = shaderRun<{
      pagedShadowDescentGrowth(...a: unknown[]): number
    }>(DESCENT, ['pagedShadowDescentGrowth'], {
      ...C,
      deformReach: 0.75,
      pagedShadowRootWords: () => ({ word, viewBits: 0, disableSq, deformReach: deform }),
    })
    return pagedShadowDescentGrowth(7, threshold)
  }
  const word = MOBILITY_OFFSET_INVALIDATES
  assert.equal(growth(word, 0, 99), 0.75, 'an object that stops at no distance')
  assert.equal(growth(word, 4, 1), 0.75, 'a level within the distance')
  assert.equal(growth(word, 4, 4), 0.75, 'a level at the distance')
  assert.equal(growth(word, 4, 9), 0.25, 'a level past the distance: the deformation’s alone')
  assert.equal(growth(word | MOBILITY_OFFSET_ALWAYS, 4, 9), 0.75, 'evaluated whatever the distance')
  assert.equal(growth(0, 0, 0), 0.25, 'an offset that may not invalidate: no map grows it')
  assert.equal(growth(0, 0, 0, 0), 0, 'a placement with neither')
  assert.equal(growth(word, 4, 9, 1), 0.75, 'a reach never beyond the mark’s')
})

// The box of a node is grown by the reach the map allows, and carries its sphere (`boxSight` reads it).
test('the box of a node is grown by the map’s growth and carries its sphere', () => {
  const sphere: unknown[][] = []
  const { pagedShadowDescentBoxOf } = shaderRun<{
    pagedShadowDescentBoxOf(...a: unknown[]): unknown
  }>(DESCENT, ['pagedShadowDescentBoxOf'], {
    ...C,
    casterSphere: (...a: unknown[]) => sphere.push(a.slice(0, 4)),
    pagedShadowDescentBox: () => ({ box: true }),
  })
  const lo = [0, 0, 0],
    hi = [1, 1, 1]
  assert.deepEqual(pagedShadowDescentBoxOf({ wpoThreshold: 5 }, 7, lo, hi, 0.5), { box: true })
  assert.deepEqual(sphere, [[7, lo, hi, 0.5]], 'grown by the growth it is given')
})
