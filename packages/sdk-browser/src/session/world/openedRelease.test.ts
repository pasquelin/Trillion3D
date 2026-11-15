// A world's own releases (`worldParts.ts`: `worldEffectsOf`, the particles' `release`,
// `worldGuidesOf`) told that a session opened (`WorldModules.opened`, which `openedIn` calls): a
// module switched off while no session was open gives back, once one is, what that session holds of
// it through its engine, and asks its next image only where it held some; a world that says
// nothing gives back nothing. The session is a stand-in (`standInWorld`), absent until it opens.
import test from 'node:test'
import assert from 'node:assert/strict'
import { standInWorld } from './standInSession.fixture.ts'

/** Each module that holds something in a session, and what its engine release is told. */
const MODULES = [
  ['effects', 'effects 4'],
  ['particles', 'particles'],
  ['guides', 'guides'],
] as const

for (const [name, said] of MODULES)
  test(`the ${name} switched off while no session is open: the session opened gives them back`, (t) => {
    const { world, told, opened } = standInWorld(t, { open: false })
    t.after(() => world.dispose())
    world.modules.set(name, false)
    assert.deepEqual([told.said, told.frames], [[], 0], 'no session: nothing given back')
    opened()
    assert.deepEqual([told.said, told.frames], [[said], 1], 'given back, and an image asked')
    told.held = false
    opened()
    assert.deepEqual([told.said, told.frames], [[said, said], 1], 'none held: no image asked')
  })

test('a world that says nothing of its modules: the session opened is given nothing back', (t) => {
  const { world, told, opened } = standInWorld(t, { open: false })
  t.after(() => world.dispose())
  opened()
  assert.deepEqual([told.said, told.frames], [[], 0])
})
