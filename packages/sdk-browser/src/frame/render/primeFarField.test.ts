// The primed draw's far-field set read as the walk of every root reads it — that read is the
// oracle, copied with the resolver it calls in `primeFarField.fixture.ts` — on scenes drawn from
// fixed seeds and on their changes, image after image: a node moved, hidden, shown or flagged, a
// row flagged, a row's source written by its one writer (`seatRowSources`), a page list let go by
// the catalogue (`leaveCatalogue`), roots added, removed, permuted, padded and cut back under a
// word, or reloaded. Each read holds the oracle's set and count, and is the record and the array
// read before exactly where the oracle's is; each root names the node the copied resolver names.
// The scenes hold two tables on one page list, a root of no row inside a table's run and a run that
// ends on its table grown; each sort of case is counted, and none is left unplayed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { seatFarField, seatRowSources } from '../../placement/rows/rows.ts'
import { leaveCatalogue } from '../prepare/catalogueGrowth.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { farFieldOf, type FarField } from './primeFarField.ts'
import {
  nodeOf,
  oracle,
  pagesOf,
  pick,
  rootOf,
  rootsOf,
  sameNodes,
  sceneOf,
  SORTS,
  tally,
  unseen,
  type Scene,
} from './primeFarField.fixture.ts'

type Page = { drawSource?: { node?: Object3D } }

/** The changes an image plays, by name. */
const CHANGES: Record<string, (scene: Scene) => void> = {
  moved: ({ rt, random, nodes }) => {
    pick(random, nodes).position.x += 1
    rt.run.gate.revisions.scene++
  },
  hidden: ({ random, nodes }) => {
    pick(random, nodes).visible = false
  },
  shown: ({ random, nodes }) => {
    pick(random, nodes).visible = true
  },
  flagged: ({ random, nodes }) => {
    const node = pick(random, nodes)
    node.farField = !node.farField
  },
  rowFlagged: ({ random, tables }) => {
    const rows = pick(random, tables)
    seatFarField(rows, Math.floor(random() * rows.capacity), random() < 0.5)
  },
  // A row of a table that holds its sources draws another node, written in place by its writer: a
  // table grown on the same sources reads it too.
  source: (scene) => {
    const rows = pick(scene.random, scene.tables)
    if (!rows.sources) return
    const row = Math.floor(scene.random() * rows.capacity)
    seatRowSources(rows, rows.sources, row, row + 1, nodeOf(scene) as Mesh)
  },
  // The records of a root's page list let go: the node they drew is none from then on.
  left: ({ rt, random, pads, seen }) => {
    const roots = rt.layout.selectionRoots,
      pages = roots.length > 0 ? pick(random, roots).pages : pads
    if (pages === pads || pages.length === 0) return
    if ((pages as unknown as Page[])[0].drawSource?.node) seen.nodeInPlace++
    leaveCatalogue(rt, pages)
  },
  added: (scene) => {
    const roots = scene.rt.layout.selectionRoots,
      more = rootsOf(scene, 1 + Math.floor(scene.random() * 3))
    for (const root of more) roots.push(root)
  },
  removed: ({ rt, random }) => {
    const roots = rt.layout.selectionRoots,
      from = Math.floor(random() * roots.length)
    roots.splice(from, Math.floor(random() * (roots.length - from + 1)))
    rt.layout.ranksEpoch++
  },
  permuted: ({ rt, random, seen }) => {
    const roots = rt.layout.selectionRoots,
      from = Math.floor(random() * roots.length),
      to = from + Math.floor(random() * (roots.length - from + 1))
    let moved = false
    for (let k = to - 1; k > from; k--) {
      const j = from + Math.floor(random() * (k - from + 1)),
        root = roots[k]
      roots[k] = roots[j]
      roots[j] = root
      moved ||= j !== k
    }
    if (moved) seen.permuted++
    rt.layout.ranksEpoch++
  },
  // Roots that never flag pad the tail across a word; padded already, the tail is cut back to the
  // word its pads cross: the count and the words before the cut stand.
  tail: ({ rt, random, pads }) => {
    const roots = rt.layout.selectionRoots
    let from = roots.length
    while (from > 0 && roots[from - 1].pages === pads) from--
    const to = 32 * ceilDiv(from, 32)
    if (to < roots.length) roots.length = to
    else for (let n = 1 + Math.floor(random() * 64); n > 0; n--) roots.push(rootOf(pads))
  },
  reloaded: (scene) => {
    scene.rt.layout.selectionRoots = rootsOf(scene, Math.floor(scene.random() * 30))
    scene.rt.layout.ranksEpoch++
  },
  still: () => {},
}

/** `images` images of `scene`, one to three changes each, each read checked against the oracle. */
function play(scene: Scene, images: number, label: string) {
  const names = Object.keys(CHANGES)
  let last: FarField | undefined, lastOracle: FarField | undefined
  for (let image = 0; image < images; image++) {
    const played: string[] = []
    for (let n = 1 + Math.floor(scene.random() * 3); n > 0; n--) {
      const name = pick(scene.random, names)
      CHANGES[name](scene)
      played.push(name)
    }
    const roots = scene.rt.layout.selectionRoots,
      got = farFieldOf(scene.rt),
      want = oracle(scene.rt),
      at = `${label}, image ${image} (${played.join(', ')})`
    assert.equal(got.count, want.count, `${at}: the count`)
    assert.deepEqual(got.bits, want.bits, `${at}: the bits`)
    assert.equal(got === last, want === lastOracle, `${at}: the record read before`)
    assert.equal(got.bits === last?.bits, want.bits === lastOracle?.bits, `${at}: the array`)
    assert.ok(sameNodes(roots), `${at}: the nodes the roots draw`)
    tally(roots, lastOracle, want, scene.seen)
    last = got
    lastOracle = want
  }
}

test('the far-field set is the walk’s on seeded scenes, change after change', () => {
  const seen = unseen()
  for (let seed = 1; seed <= 12; seed++)
    play(sceneOf(seed, 4 + 6 * seed, seen), 160, `seed ${seed}`)
  for (const sort of SORTS) assert.ok(seen[sort] > 0, `${sort}: played ${seen[sort]} times`)
})

test('a cut of no root, then of one, reads as the walk reads it', () => {
  const scene = sceneOf(99, 0)
  play(scene, 1, 'no root')
  scene.rt.layout.selectionRoots = [rootOf(pagesOf(nodeOf(scene)))]
  scene.rt.layout.ranksEpoch++
  play(scene, 40, 'one root, then its changes')
})
