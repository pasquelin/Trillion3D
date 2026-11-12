// The collector, for the proofs that a value is let go of and that a run makes nothing: one helper,
// whatever the package. Among the maths, whose tests import nothing outside the package
// (`check:cycles`): every package's proofs read it here (`heapGrowth.fixture.ts`,
// `sdk-core/src/runtime/collect.fixture.ts`).
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

/** The collector, called on demand: `--expose-gc` set at run time, then read in a new context. */
export function gcOf() {
  setFlagsFromString('--expose-gc')
  try {
    return runInNewContext('gc') as () => void
  } catch (cause) {
    throw new Error('no collector: this Node exposes no `gc` at run time', { cause })
  }
}
