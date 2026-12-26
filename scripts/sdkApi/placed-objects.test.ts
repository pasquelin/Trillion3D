// The published schema of the objects a page places as nodes — a planar reflection and a cube capture (#1739) —: every number, word and list
// their settings take is a field of it, its default what the session resolves for one that names none, its bounds where the session holds a value
// that passes them, no bound said where it holds none. Mutants, each red: a field, a default or a bound of the schema that is not the resolver's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OBJECT_DEFAULTS_SCHEMA } from '../../packages/sdk-core/src/llm/objectDefaultsSchema.ts'
import { resolveCubeCapture } from '../../packages/sdk-core/src/scene/cubeCapture/contracts.ts'
import { resolvePlanarReflection } from '../../packages/sdk-core/src/scene/planarReflection/contracts.ts'

/** Each published type, how the session resolves its object, and the fields no form draws: its name and place, which its node gives, and the
 *  objects a mirror leaves out. */
const PLACED = {
  PlanarReflectionSettings: resolvePlanarReflection,
  CubeCaptureSettings: resolveCubeCapture,
} as const
const NOT_DRAWN = new Set(['id', 'matrix', 'hidden'])
/** Farther than any bound. */
const FAR = 1e9

for (const [type, resolve] of Object.entries(PLACED) as [
  keyof typeof PLACED,
  (object: { id: string }) => object,
][]) {
  /** `field` as the session resolves it, written `value`. */
  const held = (field: string, value?: unknown) =>
    (resolve({ id: 'one', [field]: value }) as Record<string, unknown>)[field]
  const fields = OBJECT_DEFAULTS_SCHEMA.fields[type]

  test(`${type}: each field with the default the session resolves`, () => {
    const names = Object.keys(resolve({ id: 'one' })).filter((name) => !NOT_DRAWN.has(name))
    assert.deepEqual(Object.keys(fields).sort(), names.sort())
    for (const name of names) {
      const row = OBJECT_DEFAULTS_SCHEMA.defaults.find(
        (one) => one.type === type && one.field === name,
      )
      assert.deepEqual(row?.default, held(name), name)
    }
  })

  test(`${type}: each bound where the session holds a value past it`, () => {
    for (const [name, schema] of Object.entries(fields))
      if (schema.type === 'number') {
        assert.equal(held(name, -FAR), schema.minimum ?? -FAR, `${name} from below`)
        assert.equal(held(name, FAR), schema.maximum ?? FAR, `${name} from above`)
      } else if (schema.enum) {
        for (const word of schema.enum) assert.equal(held(name, word), word)
        assert.throws(() => held(name, 'none of them'), name)
      }
  })
}
