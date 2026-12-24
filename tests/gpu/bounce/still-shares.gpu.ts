// The view probes traced a share an image (`viewProbeAmortizedTracing`) keep a still view's bounced light: on a world lit by one small lamp, the
// far wall's mean light against the exact mode's, and its grain against that with every probe traced (`stillShares.fixture.ts`). (#1663)
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/still-shares.gpu.ts
import test from 'node:test'
import { assertStillShares } from './stillShares.fixture.ts'

test('a still view keeps its bounced light and its grain, the probes traced a share an image', () =>
  assertStillShares('amortized'))
