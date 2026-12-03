// A mesh that holds its own vertices casts its whole shadow as it first holds, however many pieces it is cut in: the shadow maps' views each
// walk the hierarchy, and the nodes they may open are those of a view for each, or the last nodes walked lose their pieces in every view
// (`viewsNodeBudget`, `dynamicShadowPage.ts`).
//
//   node bench/dawn/proofs.ts tests/gpu/world/dynamic-shadow.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { assertApart, type Apart } from './appendCases.ts'
import type { DynamicShadow } from './dynamicShadowPage.ts'

test('a mesh of many pieces casts its whole shadow as it first holds', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'dynamicShadowPage.ts'),
    'dynamicShadow',
    'run',
  )) as PageProofResult & { shadows: Record<string, DynamicShadow> }
  assertSoundProof(result)
  console.log(JSON.stringify(result.shadows))
  for (const [name, { shadows, rewritten, apart }] of Object.entries(result.shadows)) {
    assert.ok(rewritten, `${name}: the rewrite reached the image`)
    // A sphere's whole shadow in this view, whatever its detail, 2682 to 2685 pixels: a piece lost in both images, some 27, shows.
    for (const shadow of shadows) assert.ok(shadow >= 2670, `${name}: ${shadow} pixels of shadow`)
    assertApart(apart as Apart)
  }
})
