// A host's index may name a vertex its geometry does not hold: the cut leaves out what names one,
// and the world tells its page by the mesh's name, once a spell of the index naming one — where the
// corners are read, on the static path (`cuts.ts`) and the dynamic one (`dynamic/dynamic.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { pastTheLast } from '../../../../sdk-core/src/world/geometry/corners.fixture.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { heardOn } from '../../diagnostic/world/worldNotices.fixture.ts'
import { createWorldCuts } from './cuts.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

type Cuts = ReturnType<typeof createWorldCuts>

/** A mesh named `name` wearing `g`, read on the dynamic path where `dynamic`. */
function named(name: string, g: Geometry, dynamic = false) {
  const mesh = object.mesh(g, material.meshStandard())
  mesh.name = name
  if (dynamic) g.usage = 'dynamic'
  return mesh
}

/** What one world tells on `geometry-missing-vertices` while `read` reads through its cuts. */
async function told(read: (cuts: Cuts) => Promise<unknown>) {
  const notices = createWorldNotices(),
    cuts = createWorldCuts(notices),
    { heard, stop } = heardOn('geometry-missing-vertices')
  await read(cuts)
  await turns(1)
  stop()
  cuts.dispose()
  notices.close()
  return heard
}

/** The notice of the mesh `name` whose index has `leftOut` corners naming no vertex. */
const notice = (name: string, leftOut = 1) => ({ kind: 'warning', mesh: name, leftOut })

test('a mesh naming a vertex past its positions is told once, by name; a whole one never', async () => {
  const floor = named('floor', pastTheLast()),
    sheet = named('sheet', pastTheLast(), true)
  const heard = await told(async (cuts) => {
    for (const mesh of [floor, sheet]) await cuts.of(mesh)
    await cuts.of(object.mesh(floor.geometry, material.meshStandard({ wireframe: true })))
    await cuts.of(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  })
  assert.deepEqual(heard, [notice('floor'), notice('sheet')])
})

// What a world told is its own: a second world reading the same geometry tells its page too.
test('a second world reading a geometry naming a vertex past its positions tells it too', async () => {
  const floor = named('floor', pastTheLast())
  const heard = [
    ...(await told((cuts) => cuts.of(floor))),
    ...(await told((cuts) => cuts.of(floor))),
  ]
  assert.deepEqual(heard, [notice('floor'), notice('floor')])
})

/** The positions of `count` vertices, none three in a line. */
const places = (count: number) => Float32Array.from({ length: count * 3 }, (_, i) => (i * i) % 11)

/** How a page rewrites an index that still names a missing vertex, at frame `k`: said rewritten,
 *  replaced, or one more position as the index runs one ahead of them. */
const REWRITES: Record<string, (g: Geometry, k: number) => void> = {
  declared: (g) => void (g.index!.needsUpdate = true),
  replaced: (g) => void g.setIndex([0, 1, 2, 2, 1, 4]),
  grown: (g, k) => {
    g.setAttribute('position', new BufferAttribute(places(4 + k), 3))
    g.index!.setX(5, 4 + k)
    g.index!.needsUpdate = true
  },
}

test('an index naming a missing vertex is told once however often the page rewrites it, on either path', async () => {
  const meshes = Object.entries(REWRITES).flatMap(([way, rewrite]) =>
    [false, true].map((dynamic) => ({
      mesh: named(`${way} ${dynamic ? 'dynamic' : 'static'}`, pastTheLast(), dynamic),
      rewrite,
    })),
  )
  const heard = await told(async (cuts) => {
    for (let k = 0; k < 4; k++)
      for (const { mesh, rewrite } of meshes) {
        if (k) rewrite(mesh.geometry, k)
        await cuts.of(mesh)
      }
  })
  assert.deepEqual(
    heard,
    meshes.map(({ mesh }) => notice(mesh.name)),
  )
})

test('an index mended, then naming a missing vertex again, is told again', async () => {
  const meshes = [named('floor', pastTheLast()), named('sheet', pastTheLast(), true)]
  const heard = await told(async (cuts) => {
    for (const last of [4, 3, 4])
      for (const mesh of meshes) {
        mesh.geometry.setIndex([0, 1, 2, 2, 1, last])
        await cuts.of(mesh)
      }
  })
  assert.deepEqual(heard, [notice('floor'), notice('sheet'), notice('floor'), notice('sheet')])
})

// A collider or a soft body reads the whole index: what is told is what the index names wrong, not
// what a draw range draws of it.
test('an index naming missing vertices outside the draw range is told, with how many corners', async () => {
  const ledge = named('ledge', pastTheLast().setIndex([0, 1, 2, 2, 4, 5]).setDrawRange(0, 3))
  assert.deepEqual(await told((cuts) => cuts.of(ledge)), [notice('ledge', 2)])
})

// Mutant: the notice reads the mesh's geometry as it stands at the read's turn, not the geometry read
// — one given the mesh meanwhile, whole, hides what the read left out.
test('the notice is of the geometry read, the one the mesh wore as it asked, whatever it wears at the turn', async () => {
  const floor = named('floor', pastTheLast())
  const heard = await told(async (cuts) => {
    const read = cuts.of(floor)
    floor.geometry = geometry.box(1, 1, 1) // given another before the read's turn
    await read
  })
  assert.deepEqual(heard, [notice('floor')])
})
