// The HLOD cells wished above HLOD 0 (`hlodWishes.ts`) as the sources stop reaching a grid at all.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createStreamingSource } from '../partition/source.ts'
import { looseGrid } from '../partition/sourceSet.fixture.ts'
import { createWishes } from './hlodWishes.ts'

test('a level forced that a grid above it reaches no more lets its wished cells go', () => {
  const grids = [looseGrid(64, 100, -1), looseGrid(64, 200, 0), looseGrid(256, 400, 1)],
    bounds = Float64Array.of(10, 0, 10, 20, 1, 20)
  const chain = {
    ...{ parent: Int32Array.of(-1), level: Uint8Array.of(1), actorLevel: Uint16Array.of(2) },
    ...{ grid: Uint16Array.of(2), rung: new Uint8Array(1), actor: Uint8Array.of(1) },
    ...{ bounds, content: bounds },
  }
  const streaming = resolveWorldStreaming({}),
    source = createStreamingSource(streaming, { scheme: 'hashSet', hlod: { grids } }),
    wished = new Uint8Array(1),
    told: number[] = []
  const wishes = createWishes(chain, grids, source, undefined, {
    ...{ wished, started: new Uint8Array(1), dormant: new Uint8Array(1) },
    ...{ tell: (cell: number) => void told.push(cell), weighChildren() {} },
  })
  const measure = () => {
    source.set([0, 0, 0], [0, 0, -1])
    wishes.measure([0, 0, 0])
    return wished[0]
  }
  assert.equal(measure(), 1, 'in reach')
  streaming.forcedLevel = 0
  assert.equal(measure(), 0, 'its grid reaches nowhere')
  assert.deepEqual(told, [0, 0], 'told as it enters and as it leaves')
  streaming.forcedLevel = -1
  assert.equal(measure(), 1, 'the distance rule again')
})
