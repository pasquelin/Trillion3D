// A module named as it was before the engine renamed it (`RENAMED.module`), and a part's field of a
// module's word under its old name (`RENAMED.key`: the height fog's views, the sun's distance-field
// cascade), are read under their new names: switched, asked of and set as their twins.
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { RENAMED } from '../../../sdk-core/src/contracts/renamedNames.ts'
import { oldNames } from '../../../sdk-core/src/contracts/renamedNames.fixture.ts'
import { headless, type Headless } from './headlessFamily.ts'

let createWorld: Headless['createWorld']
before(async () => {
  createWorld = (await headless()).createWorld
})

/** A world's modules, named as a page's code may name them. */
type Modules = {
  set(name: string, value: unknown): void
  state(name: string): { parts: Record<string, false | Record<string, unknown>> }
}
const modulesOf = (world: { modules: unknown }) => world.modules as Modules

const OLD_KEY = oldNames(RENAMED.key)
/** The old name of `name` in `RENAMED.key`. */
function oldKey(name: string) {
  const old = OLD_KEY.get(name)
  assert.ok(old, `${name} was renamed`)
  return old
}

test('every module named as it was before the rename is switched and read as its new name', (t) => {
  t.mock.method(console, 'warn', () => {})
  for (const [old, name] of Object.entries(RENAMED.module)) {
    const made = createWorld(),
      twin = createWorld()
    const initial = modulesOf(twin).state(name)
    modulesOf(twin).set(name, false)
    modulesOf(made).set(old, false)
    const off = modulesOf(twin).state(name)
    assert.notDeepEqual(off, initial, `${name}: switched off`)
    assert.deepEqual(modulesOf(made).state(name), off, `${old} as ${name}`)
    assert.deepEqual(modulesOf(made).state(old), off, `${old} read back`)
    for (const world of [made, twin]) world.dispose()
  }
})

test('a module’s word whose part fields are named as before the rename is read under the new names', (t) => {
  t.mock.method(console, 'warn', () => {})
  const fields = { heightFog: 'inCubeCaptures', sun: 'fieldShadowCascade' } as const
  for (const [part, field] of Object.entries(fields)) {
    const made = createWorld(),
      twin = createWorld()
    const partOf = (world: typeof made) => modulesOf(world).state('sky').parts[part]
    const held = partOf(twin)
    const on = !(held && held[field])
    modulesOf(twin).set('sky', { [part]: { [field]: on } })
    modulesOf(made).set('sky', { [part]: { [oldKey(field)]: on } })
    assert.equal((partOf(twin) as Record<string, unknown>)[field], on, `${part}.${field} set`)
    assert.deepEqual(partOf(made), partOf(twin), `${part}.${oldKey(field)} as ${field}`)
    for (const world of [made, twin]) world.dispose()
  }
})
