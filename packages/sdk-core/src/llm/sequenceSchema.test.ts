import test from 'node:test'
import assert from 'node:assert/strict'
// The sequence and film camera schemas the editor reads say what the runtime does: the same key
// fields, names and defaults a curve compiles with, the same lens fields, defaults and bounds a
// film camera holds.
import { FILM_CAMERA_SCHEMA, SEQUENCE_SCHEMA } from './sequenceSchema.ts'
import { createCurve } from '../world/sequence/kit.fixture.ts'
import { FilmCamera } from '../world/camera/film/kit.fixture.ts'

test('a curve key of the schema is a curve key of the runtime, its defaults the compiled ones', () => {
  const [key] = createCurve({ keys: [{ time: 0, value: 1 }] }).keys
  const fields = SEQUENCE_SCHEMA.curve.properties!.keys.items!.properties!
  assert.deepEqual(Object.keys(fields).sort(), Object.keys(key).sort())
  for (const [name, field] of Object.entries(fields))
    if (field.default !== undefined)
      assert.equal(key[name as keyof typeof key], field.default, name)
  assert.deepEqual(Object.keys(SEQUENCE_SCHEMA.tracks).sort(), [
    'animation',
    'audio',
    'bool',
    'cameraCut',
    'color',
    'enum',
    'event',
    'number',
    'particles',
    'transform',
  ])
})

test('the film camera schema holds every lens field with the camera defaults and bounds', () => {
  const lens = new FilmCamera()
  assert.deepEqual(
    Object.keys(FILM_CAMERA_SCHEMA).sort(),
    [...Object.keys(lens.lens), 'focusMethod'].sort(),
  )
  for (const [field, value] of Object.entries(lens.lens)) {
    const rule = FILM_CAMERA_SCHEMA[field]
    assert.equal(rule.default, value, field)
    assert.throws(() => new FilmCamera({ [field]: rule.minimum! - 1 }), TypeError, field)
    if (rule.maximum !== undefined)
      assert.throws(() => new FilmCamera({ [field]: rule.maximum! + 1 }), TypeError, field)
  }
  assert.equal(FILM_CAMERA_SCHEMA.focusMethod.default, lens.focusMethod)
})
