// The caps of the cut's lists as they stand (`cutListCaps`), which the frame reads at each image, and
// held to a device (`limitedCaps`): one object for a settings object while its caps stand, a new one
// from the first read after one moved, the one read before keeping its values; held to a device, the
// caps themselves where it holds them whole, else one object while its bound stands. Defect this
// test catches: caps made anew at each image (objects and a closure every frame, in the cut's
// `holdLists` and the shadows' casters), or caps kept past a setting or a bound that moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutListCaps, limitedCaps } from './cutListCaps.ts'
import { PAGE_INFO_STRIDE } from '../../../visibility/types.ts'

/** The settings' defaults, rounded to their batches. */
const DEFAULTS = { nodes: 2 * 1048576, candidates: 16 * 1048576, visible: 4 * 1048576 }

test('the caps a settings object names are one object while they stand, a new one once one moved', () => {
  const context: {
    cutMaxNodes?: number
    cutMaxCandidateClusters?: number
    cutMaxVisibleClusters?: number
  } = {}
  const first = cutListCaps(context)
  assert.deepEqual(first, DEFAULTS)
  assert.equal(cutListCaps(context), first, 'nothing moved: the same caps')
  const moves = [
    ['cutMaxNodes', 'nodes', 4096],
    ['cutMaxCandidateClusters', 'candidates', 8192],
    ['cutMaxVisibleClusters', 'visible', 1000],
  ] as const
  for (const [field, list, value] of moves) {
    const before = cutListCaps(context)
    context[field] = value
    const next = cutListCaps(context)
    assert.notEqual(next, before, field)
    assert.equal(next[list], value, field)
    assert.equal(cutListCaps(context), next, `${field}: then held`)
  }
  assert.deepEqual(first, DEFAULTS, 'the caps read first keep their values')
  assert.notEqual(cutListCaps({ ...context }), cutListCaps(context), 'another settings object')
})

test('caps held to a device are themselves where it holds them whole, else one object a bound', () => {
  const caps = cutListCaps({})
  assert.equal(limitedCaps(caps, {}), caps, 'held whole: the caps themselves')
  const narrow = { maxStorageBufferBindingSize: 1000 * PAGE_INFO_STRIDE }
  const limited = limitedCaps(caps, narrow)
  assert.deepEqual(limited, { ...caps, visible: 1000 })
  assert.equal(limitedCaps(caps, narrow), limited, 'the bound stands: the same caps')
  const less = limitedCaps(caps, { maxStorageBufferBindingSize: 500 * PAGE_INFO_STRIDE })
  assert.notEqual(less, limited, 'the bound moved: new caps')
  assert.deepEqual([less.visible, limited.visible], [500, 1000], 'those held before keep theirs')
})
