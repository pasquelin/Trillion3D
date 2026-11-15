// A primitive a join brought to the manifest, the join refused before the catalogue took its records
// (`catalogueRefusal`), leaves the streamer's catalogue as it leaves the manifest (`joinEnded`,
// `forgetPrimitivePages`): admitted as it joined, its pages stayed catalogued for the session, each
// primitive refused so one more. A page another primitive of the manifest is read through, or one
// a record of the catalogue reads still, stays.
import test from 'node:test'
import assert from 'node:assert/strict'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { primitive, session } from './appendSession.fixture.ts'
import { rowSource, surfaceOf } from './classMove.fixture.ts'
import type { Primitive } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { VIS_MAX_PAGE_TRIANGLES } from '../../visibility/visWords.ts'

/** A primitive of mesh `mesh` whose one page, `url`, is wider than a visibility identifier
 *  addresses: the catalogue refuses it (`unaddressedPage`). */
const wide = (mesh: number, url: string) => primitive(mesh, url, 0, VIS_MAX_PAGE_TRIANGLES + 1)

/** The urls `rt`'s streamer is told to forget from now on, in the order told. */
function forgottenOf(rt: WebgpuPagesRuntime) {
  const forgotten: string[] = []
  rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
  return forgotten
}

/** A source of one row of mesh 8 joins `rt`, bringing `brought`: what the join answers. */
const joinOf = (rt: WebgpuPagesRuntime, brought: Primitive) =>
  addWebgpuPlacements(rt, rowSource(surfaceOf(), 1, 8), brought)

// Mutant: the primitive of a refused join leaves the manifest, its pages not the streamer's
// catalogue, red.
test("a primitive a join brought, refused before the catalogue took its records, leaves the streamer's catalogue", async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const forgotten = forgottenOf(rt)
    const refused = await joinOf(rt, wide(8, 'wide'))
    assert.match(refused ?? '', /^a page wider than a visibility identifier addresses \(wide: /)
    assert.deepEqual(forgotten, ['wide'], "out of the streamer's catalogue")
  } finally {
    world.dispose()
  }
})

// Its one page drawn from a geometry page at the address the opened page holds — another page
// there — is refused by the catalogue, which holds that address (`catalogueRefusal`): nothing of
// the opened page goes, from the streamer's catalogue, the cover or the host's bytes. Mutant: every
// page the refused primitive is read through forgotten, whatever else reads it, red.
test("a primitive refused for an address another primitive's page holds forgets nothing of that page", async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const { setup } = rt
    const forgotten = forgottenOf(rt)
    const twin = primitive(8, 'twin')
    const geometry = {
      ...{ url: 'held', sha256: 'x', bytes: 12 },
      ...{ residentBytes: 12, residentOffset: 0, indexCount: 3 },
    }
    Object.assign(twin.pages[0], { geometry })
    assert.equal(await joinOf(rt, twin), 'an address of two pages')
    assert.deepEqual(forgotten, [], "nothing out of the streamer's catalogue")
    const [opened] = rt.layout.selectionRoots[0].pages
    const holders = setup.bootstrapKey.holders[setup.tracking.keyOf(opened)]
    assert.ok(setup.coverUrls.has('held') && holders === 1, 'the opened page covered still')
    assert.ok(setup.sourceBytes.has('held'), 'its bytes held still')
  } finally {
    world.dispose()
  }
})

// A page another primitive of the manifest is read through — a join of it on its way, none of its
// records in the catalogue yet — stays: forgotten, that join's reads of it would find it named by
// no catalogue. Mutant: the manifest not walked for the pages its other primitives are read
// through, red.
test('a primitive refused before the catalogue forgets no page another primitive of the manifest is read through', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const forgotten = forgottenOf(rt)
    rt.context.metadata.primitives.push(primitive(9, 'shared'))
    const refused = await joinOf(rt, wide(8, 'shared'))
    assert.match(refused ?? '', /^a page wider than a visibility identifier addresses \(shared: /)
    assert.deepEqual(forgotten, [], 'the page the other is read through kept')
  } finally {
    world.dispose()
  }
})
