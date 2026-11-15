// The transparent programs of a session that draws no copy of a model's instances pay nothing for
// them, over every variant: the blend vertex stage lobed and lobeless and the blend module under
// every contract key, 66 texts, name no word of a copy (`assertNoCopyWords`): the page record leaves
// a copy's words unnamed in its padding (`PAGE_INFO_STRUCT_WGSL`), and no lane, no word of the item
// record past its 28, no context field of a copy enters them. Each word is proven named by a program
// of a session that draws copies (`copyShaders`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendVertexWgsl } from './vertexWgsl.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { blendShader } from './shader.ts'
import type { ContractKey } from '../lighting/deferred/contractCuts.ts'
import { copyShaders } from '../gpu/core/engineShaders.copies.fixture.ts'
import { assertNoCopyWords } from '../gpu/core/copyWords.fixture.ts'
import { BLEND_COPY_WORDS } from './copyLane.fixture.ts'

const CUTS = ['narrow', 'unshadowed', 'rectless', 'sunless', 'localless', 'lobeless'] as const
/** Every contract key: bit `k` of the rank sets `CUTS[k]`. */
const KEYS = Array.from(
  { length: 1 << CUTS.length },
  (_, bits) =>
    Object.fromEntries(CUTS.map((cut, k) => [cut, (bits & (1 << k)) !== 0])) as ContractKey,
)

test('the blend vertex stage, lobed and lobeless, and the module under every key name no word of a copy', () => {
  const plain = {
    vertex: [true, false].map((lobes) => wgslModule(blendVertexWgsl(lobes))),
    module: KEYS.map((key) => blendShader(key)),
  }
  assertNoCopyWords(plain, Object.values(copyShaders()), BLEND_COPY_WORDS)
})

// Retaken when the texture sets a map reads grew to four (the record's two-bit `channels`).
test('a lobed vertex reads a set past the first only where a map of its surface or its lobes names one', () => {
  const text = wgslModule(blendVertexWgsl(true))
  assert.match(
    text,
    /var alt=channelsAlt\(m\.channels\);\s*if\(alt==0u&&m\.lobes!=0u\)\{alt=channelsAlt\(physicalAt\(m\.lobes\)\.channels\);\}\s*if\(alt!=0u&&pageHasUvSet\(page,h,alt\)\)\{uv1=pageUvSet\(/,
  )
})
