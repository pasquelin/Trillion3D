// The module a dissect cuts (#1598): the one its pass sets most, or the one whose cuts hold the cut
// a run names (`--dissect-cut`) — a pass of several kernels, each with its own cuts —, refused by
// name where none holds it; the option is a dissect's alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutModule } from './dissect.ts'
import { benchOptions } from '../runs/options.ts'

/** Three kernels of the screen probes, the one set most first, as the listing play sees them. */
const MODULES = [
  { hash: 'trace', cuts: ['slice', 'march'], count: 30 },
  { hash: 'shade', cuts: ['surface'], count: 20 },
  { hash: 'pick', cuts: ['picked', 'slice'], count: 10 },
]

test('a dissect cuts the module set most, or the one set most whose cuts hold the cut named', () => {
  assert.equal(cutModule(MODULES, 'screen probes').hash, 'trace')
  assert.equal(cutModule(MODULES, 'screen probes', 'surface').hash, 'shade')
  assert.equal(cutModule(MODULES, 'screen probes', 'picked').hash, 'pick')
  assert.equal(cutModule(MODULES, 'screen probes', 'slice').hash, 'trace', 'the one set most')
  assert.throws(() => cutModule(MODULES, 'screen probes', 'sky'), {
    message:
      'BENCH_DISSECT_CUT: no shader of "screen probes" holds a cut "sky" (its modules\' cuts: trace slice march; shade surface; pick picked slice)',
  })
})

test('a cut is named for a dissect alone', () => {
  assert.throws(() => benchOptions(['an-open-world-of-every-cost', '--dissect-cut', 'slice']), {
    message: 'usage: --dissect-cut names the cut of a --dissect run',
  })
})
