// The defaults the emitter's schema publishes (`PARTICLE_EMITTER_SCHEMA`) are those a pool's words
// take for a field left out (`paramWords.ts`): a spec given every default writes the words of one
// given none, the spawn's own fields and each module's, each shape's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PARTICLE_EMITTER_SCHEMA } from '../../../../../sdk-core/src/llm/particleEmitterSchema.ts'
import type { JsonSchemaProperty } from '../../../../../sdk-core/src/llm/types.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { writeParams } from './paramWords.ts'
import { PARAMS } from './stepLayout.ts'

const fields = PARTICLE_EMITTER_SCHEMA.properties

/** The default of each field of `properties` that has one. */
const defaultsOf = (properties: Record<string, JsonSchemaProperty>) =>
  Object.fromEntries(
    Object.entries(properties).flatMap(([name, { default: value }]) =>
      value === undefined ? [] : [[name, value]],
    ),
  )

/** The words `spec`'s pool writes for its modules. */
const wordsOf = (spec: object) =>
  writeParams(
    new Float32Array(new ArrayBuffer(PARAMS.words * 4)),
    new ParticleEmitter({ capacity: 8, ...spec } as ParticleEmitterSpec).pool.spawn,
    1,
  )

test('the schema’s defaults are the words a field left out writes', () => {
  assert.deepEqual(wordsOf(defaultsOf(fields)), wordsOf({}), 'the spawn’s own')
  for (const module of ['wind', 'curlNoise', 'attractor', 'vortex', 'killVolume', 'collision']) {
    const given = defaultsOf(fields[module].properties!)
    assert.deepEqual(wordsOf({ [module]: given }), wordsOf({ [module]: {} }), module)
  }
  const shape = defaultsOf(fields.shape.properties!)
  for (const kind of ['point', 'box', 'sphere', 'cylinder', 'disc'])
    assert.deepEqual(wordsOf({ shape: { ...shape, kind } }), wordsOf({ shape: { kind } }), kind)
  const kill = defaultsOf(fields.killVolume.properties!)
  assert.deepEqual(
    wordsOf({ killVolume: { ...kill, kind: 'sphere' } }),
    wordsOf({ killVolume: { kind: 'sphere' } }),
  )
})
