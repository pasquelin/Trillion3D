// The view probes traced a share an image (`viewProbeAmortizedTracing`) keep a still view's bounced light: on a world lit by one small lamp, the
// far wall's mean light and its grain beside those with every probe traced (`stillShares.fixture.ts`). A probe between its turns gives back the
// light the plain probes gathered, no more, no less: whatever the most a ray adds takes from it (some 13 % here, beside the exact mode's light,
// printed at each run) is the plain probes' own, and a share that gave another light than theirs would be wrong. (#1663)
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/still-shares.gpu.ts
import test from 'node:test'
import { assertStillShares } from './stillShares.fixture.ts'

test('a still view keeps its bounced light and its grain, the probes traced a share an image', () =>
  assertStillShares('amortized', 'off'))
