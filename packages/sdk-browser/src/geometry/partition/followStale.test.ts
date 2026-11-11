// A frame's look at its meshes (`staleMeshes`) decides as it did and makes nothing: measured as the
// optimiser compiles it, escape analysis off, on a process of its own (imported first).
import { grown, SAMPLES } from '../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { nodeCasting } from '../../visibility/shader/castingMark.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import { castsMoved, shownMoved, type CellFrame } from './follow.ts'
import type { PlacedMesh } from './rows.ts'

/** The former looks, the reference: each a walk of closures. */
function castsMovedBefore(mesh: PlacedMesh) {
  let moved = false
  mesh.nodes.forEach((node, at) => {
    const casting = nodeCasting(node)
    moved ||= casting !== mesh.casting[at]
    mesh.casting[at] = casting
  })
  return moved
}
const sourceShown = (mesh: PlacedMesh, at: number, row: number) => {
  const source = mesh.sources?.[at][row]
  return !source || rootedUnder(source, null, true)
}
/** `rowDrawn` in a frame told no node it hides, the one frame `shownMoved` is read in. */
const rowDrawnBefore = (frame: CellFrame, mesh: PlacedMesh, at: number, row: number) =>
  !frame.hidden && !mesh.resting?.has(row) && sourceShown(mesh, at, row)
const shownMovedBefore = (frame: CellFrame, mesh: PlacedMesh) =>
  !!mesh.sources?.some((column, at) => {
    const { live } = mesh.links[at].placements!
    return column.some(
      (source, row) => !!source && (live[row] === 1) !== rowDrawnBefore(frame, mesh, at, row),
    )
  })

/** A mesh of `links` host nodes, each with `rows` rows drawn from source meshes (some none, some
 *  under a hidden parent), its live flags, casting marks and resting rows drawn from `random`. */
function meshOf(random: () => number, links: number, rows: number) {
  const hidden = new Object3D()
  hidden.visible = false
  const nodes = Array.from({ length: links }, () => {
    const node = new Object3D()
    node.castShadow = random() < 0.5
    return node
  })
  const sources = nodes.map(() =>
    Array.from({ length: rows }, () => {
      const r = random()
      if (r < 0.2) return null
      const source = new Object3D()
      source.visible = r > 0.3
      if (r > 0.8) hidden.add(source)
      return source
    }),
  )
  return {
    nodes,
    casting: nodes.map(() => (random() < 0.5 ? 1 : 0)),
    links: nodes.map(() => ({
      placements: { live: Uint8Array.from({ length: rows }, () => (random() < 0.5 ? 1 : 0)) },
    })),
    sources,
    resting: new Set(Array.from({ length: rows }, (_, row) => row).filter(() => random() < 0.2)),
  } as unknown as PlacedMesh
}

test('a mesh is stale where the former look found it so, its casting marks written alike', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const a = meshOf(mulberry32(seed), 1 + (seed % 4), seed % 7),
      b = meshOf(mulberry32(seed), 1 + (seed % 4), seed % 7)
    assert.equal(castsMoved(a), castsMovedBefore(b), `casts ${seed}`)
    assert.deepEqual(a.casting, b.casting, `marks ${seed}`)
    for (const hidden of [false, true])
      assert.equal(
        shownMoved({ hidden }, a),
        shownMovedBefore({ hidden }, b),
        `shown ${seed} ${hidden}`,
      )
  }
  // A hole in the sources, which `some` skips.
  const holed = meshOf(mulberry32(9), 3, 4) as { sources: unknown[] }
  delete holed.sources[1]
  assert.equal(shownMoved({}, holed as PlacedMesh), shownMovedBefore({}, holed as PlacedMesh))
})

test('ten thousand looks at a mesh create no object', () => {
  const mesh = meshOf(mulberry32(3), 3, 6),
    frame: CellFrame = {}
  // Every row's flag what the frame draws: the walk goes through every row.
  for (let at = 0; at < 3; at++)
    for (let row = 0; row < 6; row++)
      mesh.links[at].placements!.live[row] = rowDrawnBefore(frame, mesh, at, row) ? 1 : 0
  assert.equal(shownMoved(frame, mesh), false)
  const looks = grown(() => {
    castsMoved(mesh)
    shownMoved(frame, mesh)
  }, [castsMoved, shownMoved])
  assert.ok(looks < SAMPLES, `${looks} bytes over ${SAMPLES} looks`)
})
