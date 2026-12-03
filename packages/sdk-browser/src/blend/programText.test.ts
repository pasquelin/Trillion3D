// The transparent programs of a session that draws no copy of a model's instances pay nothing for
// them, over every variant: the blend vertex stage lobed and lobeless and the blend module under
// every contract key, 66 texts, read no copy (`assertNoCopyWords`, `BLEND_COPY_DECLARATIONS`): they
// declare the item record exactly as its plain struct, no word past its own (`BLEND_ITEM_WORDS`,
// which the records of such a session are laid out at), and the page record the vertex stage reads
// its item into as its plain one, a copy's words unnamed in its padding (`PAGE_INFO_STRUCT_WGSL`);
// no function of theirs reads a copy's field or its lane (`blendCopyOf`). Each record and door is
// proven named by a program of a session that draws copies (`copyShaders`). The vertex stage binds
// what its copies' twin binds, with the same types.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blendVertexWgsl } from './vertexWgsl.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { blendShader } from './shader.ts'
import type { ContractKey } from '../lighting/deferred/contractCuts.ts'
import { copyShaders } from '../gpu/core/engineShaders.copies.fixture.ts'
import { assertCopyBindings, assertNoCopyWords } from '../gpu/core/copyWords.fixture.ts'
import { BLEND_COPY_DECLARATIONS } from './copyLane.fixture.ts'
import { BLEND_ITEM_WORDS, blendItemWords } from './items.ts'
import { NO_VERTEX_WORDS } from './cloudVertexText.ts'

const CUTS = ['narrow', 'unshadowed', 'rectless', 'sunless', 'localless', 'lobeless'] as const
/** Every contract key: bit `k` of the rank sets `CUTS[k]`. */
const KEYS = Array.from(
  { length: 1 << CUTS.length },
  (_, bits) =>
    Object.fromEntries(CUTS.map((cut, k) => [cut, (bits & (1 << k)) !== 0])) as ContractKey,
)

test('the blend vertex stage, lobed and lobeless, and the module under every key read no copy', () => {
  const plain = {
    vertex: [true, false].map((lobes) => wgslModule(blendVertexWgsl(lobes))),
    module: KEYS.map((key) => blendShader(key)),
  }
  assertNoCopyWords(plain, Object.values(copyShaders()), BLEND_COPY_DECLARATIONS)
  assert.equal(blendItemWords(false), BLEND_ITEM_WORDS, 'its records laid out at their own words')
  assert.ok(blendItemWords(true) > BLEND_ITEM_WORDS, "the copies' records alone grow")
  const copies = { ...NO_VERTEX_WORDS, copies: true }
  assertCopyBindings(
    [true, false].map(
      (lobes) =>
        [
          wgslModule(blendVertexWgsl(lobes)),
          wgslModule(blendVertexWgsl(lobes, undefined, copies)),
        ] as const,
    ),
  )
})

// Retaken when the texture sets a map reads grew to four (the record's two-bit `channels`).
test('a lobed vertex reads a set past the first only where a map of its surface or its lobes names one', () => {
  const text = wgslModule(blendVertexWgsl(true))
  assert.match(
    text,
    /var alt=channelsAlt\(m\.channels\);\s*if\(alt==0u&&m\.lobes!=0u\)\{alt=channelsAlt\(physicalAt\(m\.lobes\)\.channels\);\}\s*if\(alt!=0u&&pageHasUvSet\(page,h,alt\)\)\{uv1=pageUvSet\(/,
  )
})
