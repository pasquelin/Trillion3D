// The nodes that leave a scene and come back (#1787, `returns.ts`), by a random walk. They are taken
// out, written, and put back under any parent, itself out or not: a group, a leaf, an instanced mesh,
// or the crate a body of the physics places. Some are given straight to it, never out (#1791). An
// image, a resolve or nothing comes in between. At each turn's end:
//  - every row a session draws, its poses composed by it or not, is the one a world made new draws;
//  - each mesh back is placed over the others;
//  - a node back unwritten, the second time in a row, sends no row;
//  - the links are made again no more often than when each seating did, and once for a new mesh.
// Not drawn here: a first return's rows (`reparented.test.ts`, `contentsBack.test.ts`).
// `RETURNS_WALK_TURNS` plays more turns than the CI's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { createPosePlacer } from '../../physics/kit.fixture.ts'
import { placedAgain } from '../../placement/coplanar/placedAgain.ts'
import { slotsNotedSince } from '../../../../sdk-core/src/world/transform/slotJournal.ts'
import { placedOrder } from '../../placement/coplanar/placedOrder.fixture.ts'
import { box } from './contentsAhead.fixture.ts'
import { contentsLinked } from './contentsLinked.fixture.ts'
import { loadedModel, meshLinks } from './models/models.fixture.ts'
import { ModelInstances } from './models/modelInstances.ts'
import {
  differs,
  picks,
  spawnInto,
  under,
  type Picks,
  drawInto,
  frameInto,
  settleInto,
  heldBySession,
  rowsDrawn,
  rowsOfNew,
} from './returnsWalk.fixture.ts'

const TURNS = Number(process.env.RETURNS_WALK_TURNS ?? 200)
/** The turns a walk plays on one world. */
const LENGTH = 20

/** What a walk moves: groups of leaves, a group in a group, instances, two models and their nodes. */
function cast() {
  const shapes = [1, 2, 3].map((width) => geometry.box(width, 1, 1)),
    coats = [material.meshStandard(), material.meshStandard({ color: 0xff0000 })]
  const groups = [object.group(), object.group(), object.group()],
    leaves = [1, 1, 2, 2, 3].map(box)
  groups[0].add(leaves[0], leaves[1])
  groups[1].add(leaves[2], groups[2])
  groups[2].add(leaves[3])
  const trees = object.instanced(shapes[0], undefined, 4)
  const { loaded, drawn } = loadedModel(meshLinks(2))
  drawn.forEach((mesh, k) => (mesh.name = `part ${k}`))
  const pieces = drawn.map(({ name }) => loaded.getObjectByName(name)!)
  const homes = new Map<Object3D, Object3D>(pieces.map((piece) => [piece, piece.parent!]))
  const copies = new ModelInstances(loadedModel(meshLinks(1)).loaded, 3)
  copies.count = 3
  const nodes = [...leaves, trees, copies, loaded],
    movable = [...groups, ...nodes]
  const model = { pieces, homes, model: loaded }
  return { shapes, coats, groups, nodes, movable, ...model, placed: [trees, copies] }
}

type Cast = ReturnType<typeof cast>
/** The world of `movable`'s tops, and a session that draws it: `frame`, resolved and seated once or
 *  till it settles; `image`, what stands. `check` compares it with a new one. */
async function walked({ groups, nodes, movable }: Cast, composed: boolean) {
  const scene = object.group()
  for (const node of movable) if (!node.parent) scene.add(node)
  const { contents, link } = contentsLinked(scene),
    held = heldBySession(composed)
  scene.traverse((node) => (node._link = link))
  contents.changed(scene)
  const inScene = (list: Object3D[]) => list.filter((node) => under(node, scene))
  // The nodes the scene held as it was last seated and at each image since: what an image alone is
  // asked to draw.
  let seated: Object3D[] = nodes
  const frame = async (settled: boolean) => {
    seated = inScene(nodes)
    await (settled ? settleInto : frameInto)(contents, scene, held)
  }
  await frame(true)
  const leaves = nodes.filter((node) => (node as Mesh).isMesh)
  // The meshes back since the last check, and those of them a row drew as they came back.
  const back = new Set<Object3D>(),
    drawnBack = new Set<Object3D>()
  let from = placedAgain.count
  // The last box is a body where it hangs from the scene: the physics places it by its row.
  const crate = nodes[4],
    placer = createPosePlacer(4, scene)
  let bound = false
  return {
    enter(parent: Object3D, node: Object3D) {
      // A leaf given straight to another parent is placed over the others as one back is.
      const given = node.parent && node.parent !== parent,
        was = inScene(leaves).filter((leaf) => !given || !under(leaf, node))
      if (!under(crate, scene)) bound = false
      parent.add(node)
      for (const leaf of inScene(leaves).filter((one) => !was.includes(one))) {
        back.add(leaf)
        if (contents.seats.has(leaf as Mesh)) drawnBack.add(leaf)
      }
    },
    /** Its body places the crate at height `y`. */
    fall(y: number) {
      if (crate.parent !== scene) return
      if (!bound) placer.bind(0, 0, crate as never)
      bound = true
      placer.begin()
      placer.place(0, [0, y, 0, 0, 0, 0, 1], 0)
      placer.end()
    },
    /** The meshes back are placed over every other, and the coplanar layers told of each drawn. */
    checkOrder() {
      const orders = (of: Object3D[]) => of.map((leaf) => placedOrder(leaf)),
        inside = inScene(leaves)
      const last = orders(inside.filter((leaf) => !back.has(leaf))),
        over = orders(inside.filter((leaf) => back.has(leaf)))
      const told = new Set<number>()
      slotsNotedSince(placedAgain, from, (slot) => void told.add(slot))
      const missed = [...drawnBack].filter((leaf) => !told.has(leaf.index))
      back.clear()
      drawnBack.clear()
      from = placedAgain.count
      if (missed.length) return `${missed.length} mesh back, its layer not told`
      if (last.some((order) => over.some((one) => one < order))) return 'a mesh back under another'
    },
    /** The rows sent as `node`, at rest, leaves and comes back unwritten, its second time: the first
     *  writes what a parent left behind the image. */
    async quiet(node: Object3D) {
      const parent = node.parent!
      let rows = 0
      for (let k = 0; k < 2; k++) {
        parent.remove(node)
        this.enter(parent, node)
        rows = held.counts.rows
        drawInto(contents, scene, held)
        await frameInto(contents, scene, held)
      }
      return held.counts.rows - rows
    },
    spawn: () => spawnInto(contents, scene, held),
    counts: held.counts,
    parents: [scene, ...groups, leaves[0], crate, nodes[5]] as Object3D[],
    frame,
    image() {
      seated = inScene(seated)
      drawInto(contents, scene, held)
    },
    async check(settled: boolean) {
      const looked = settled ? nodes : seated
      const drawn = rowsDrawn(contents, held, nodes, looked)
      return differs(drawn, await rowsOfNew(scene, nodes), !settled)
    },
    dispose: () => (contents.dispose(), contents.cuts.dispose()),
  }
}

/** Writes a random field of a random node of `near`, in the scene or out of it; says what. Its
 *  values are few: a node often comes back where its row, or its former parent, stands. */
function write({ shapes, coats, placed }: Cast, { random, pick }: Picks, near: Object3D[]) {
  const node = pick(near),
    small = () => Math.floor(random() * 2)
  const fields: Record<string, () => void> = {
    pose: () => (node.position.x = small() * 5),
    turn: () => (node.rotation.y = small()),
    show: () => (node.visible = !node.visible || random() < 0.3),
    shadow: () => (node.castShadow = !node.castShadow),
    far: () => (node.maxDrawDistance = small() * 10),
    noSee: () => (node.ownerNoSee = !node.ownerNoSee),
  }
  const instances = placed.find((one) => one === node)
  if (instances) {
    const matrix = new Matrix4().makeTranslation(small() * 3, 0, 0)
    fields.place = () => instances.setMatrixAt(small(), matrix)
    fields.count = () => (instances.count = 2 + small())
  } else if ((node as Mesh).isMesh) {
    fields.shape = () => ((node as Mesh).geometry = pick(shapes))
    fields.coat = () => ((node as Mesh).material = pick(coats))
  }
  const what = pick(['pose', 'pose', ...Object.keys(fields)])
  fields[what]()
  return [what, node] as const
}

/** One trip of a random node: taken out, written, put back or, rarely, left out, or given straight; now and then what is
 *  around it is written too, before or after, a child of it stays behind, or an image is drawn. What
 *  it did, told to `said`. */
async function trip(
  actors: Cast,
  world: Awaited<ReturnType<typeof walked>>,
  by: Picks,
  said: (what: string, node?: Object3D) => void,
) {
  const { random, pick } = by,
    node = pick(random() < 0.1 ? actors.pieces : actors.movable),
    former = node.parent
  const some = async (odds: number, around: Object3D[]) => {
    while (random() < odds) said(...write(actors, by, around))
    const roll = random()
    if (roll > 0.05 && roll < 0.98) return
    said(roll < 0.5 ? 'image' : 'frame')
    if (roll < 0.5) world.image()
    else await world.frame(false)
  }
  const out = (gone: Object3D) => {
    if (gone.parent) said('out', gone)
    gone.parent?.remove(gone)
  }
  const near = [...node.children, ...(former ? [former, ...former.children] : [node])]
  await some(0.2, near)
  // A piece goes back to its own parent: it is given to no other.
  const piece = actors.pieces.includes(node)
  if (piece || random() < 0.7) out(node)
  // A model is written through its nodes too.
  await some(0.5, node === actors.model ? [node, ...actors.pieces] : [node])
  await some(0.1, near)
  const child = actors.movable.find((one) => one.parent === node)
  if (child && random() < 0.2) out(child)
  // A group gains a node while it is out.
  const gained = pick(actors.nodes)
  if (actors.groups.includes(node as never) && random() < 0.3 && !under(node, gained)) {
    if (gained.parent === node || random() < 0.7) out(gained)
    said(`in the group ${actors.groups.indexOf(node as never)}:`, gained)
    world.enter(node, gained)
  }
  // A piece of a model goes back to it alone; now and then another, written too, stays out.
  const other = piece && random() < 0.5 && actors.pieces.find((one) => one !== node)
  if (other) {
    out(other)
    said(...write(actors, by, [other]))
    said(...write(actors, by, [node]))
  }
  const parent = piece
    ? actors.homes.get(node)!
    : pick(former ? [former, former, ...world.parents] : world.parents)
  if ((!piece && random() < 0.05) || under(parent, node)) return out(node)
  // One given to its own parent goes nowhere: it comes back to it.
  if (node.parent === parent) out(node)
  said(`in ${world.parents.indexOf(parent)}:`, node)
  // A group comes back at another pose, its children where they stood; then it moves.
  const recentred = actors.groups.includes(node as never) && random() < 0.3
  if (recentred) {
    const by = node.position.x ? -5 : 5
    said('recentred')
    node.position.x += by
    for (const one of node.children) one.position.x -= by
  }
  world.enter(parent, node)
  if (recentred) {
    world.image()
    node.position.y = 1 - node.position.y
  }
  await some(0.1, near)
}

/** One walk of `LENGTH` turns, each a few trips then an image, resolved or not, compared. */
async function walk(seed: number, composed: boolean) {
  const actors = cast(),
    by = picks(seed),
    world = await walked(actors, composed),
    said: string[] = []
  const tell = (what: string, node?: Object3D) =>
    void said.push(
      node ? `${what} ${[...actors.movable, ...actors.pieces].indexOf(node as never)}` : what,
    )
  for (let turn = 0; turn < LENGTH; turn++) {
    for (let k = 1 + Math.floor(by.random() * 4); k > 0; k--) await trip(actors, world, by, tell)
    if (by.random() < 0.3) {
      world.fall(turn % 3)
      tell('fall')
    }
    const settled = by.random() < 0.3
    if (settled) await world.frame(true)
    else world.image()
    tell(settled ? 'settled |' : 'image |')
    const top = by.pick(actors.movable.filter((node) => node.parent === world.parents[0]))
    const sent = settled && top ? await world.quiet(top) : 0
    assert.equal(
      sent,
      0,
      `rows sent for an unwritten return; seed ${seed}, turn ${turn}: ${said.join(', ')}`,
    )
    const { relinks, due } = world.counts
    assert.ok(relinks <= due, `linked ${relinks} times, ${due} due; seed ${seed}, turn ${turn}`)
    if (settled) assert.deepEqual(await world.spawn(), [1, 1], `seed ${seed}, turn ${turn}`)
    const wrong = world.checkOrder() ?? (await world.check(settled))
    assert.equal(wrong, undefined, `${wrong}; seed ${seed}, turn ${turn}: ${said.join(', ')}`)
  }
  world.dispose()
}

for (const composed of [false, true])
  test(`every row of a random walk is a new world's${composed ? ', its poses composed' : ''}`, async () => {
    for (let k = 0; k * LENGTH < TURNS; k++) await walk(k + 1, composed)
  })
