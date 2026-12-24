// The view probes traced by fewer, guided rays (`viewProbeGuidedRays`), alone and a share an image (`viewProbeAmortizedTracing`), keep a still
// view's bounced light, as `still-shares.gpu.ts` judges it. (#1663)
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/still-shares-guided.gpu.ts
import test from 'node:test'
import { assertStillShares } from './stillShares.fixture.ts'

test('a still view keeps its bounced light and its grain, the probes’ rays guided, alone and traced a share an image', () =>
  assertStillShares('guided', 'reference', 1))
