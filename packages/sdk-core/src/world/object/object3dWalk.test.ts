// A node's walk visits as it did and makes no iterator (`traverse`, `traverseVisible`): measured as
// the optimiser compiles it, escape analysis off, on a process of its own (imported first).
import {
  grown,
  SAMPLES,
} from '../../../../sdk-browser/src/frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { Object3D } from './object3d.ts'

/** The former walks, the reference: each list of children read by its iterator. */
function traverseBefore(node: Object3D, fn: (node: Object3D) => void) {
  fn(node)
  for (const child of node.children) traverseBefore(child, fn)
}
function traverseVisibleBefore(node: Object3D, fn: (node: Object3D) => void) {
  if (!node.visible) return
  fn(node)
  for (const child of node.children) traverseVisibleBefore(child, fn)
}

/** A tree of `count` nodes, each under one drawn before it, some hidden, named by their order. */
function treeOf(count: number, seed: number) {
  const random = mulberry32(seed),
    nodes = [new Object3D()]
  for (let i = 1; i < count; i++) {
    const node = new Object3D()
    node.name = `${i}`
    node.visible = random() > 0.2
    nodes[Math.floor(random() * i)].add(node)
    nodes.push(node)
  }
  return nodes[0]
}

/** The names of `list`, one a node in a tree of `treeOf`: compared, not the nodes, whose graph a
 *  failed deep comparison would print whole. */
const names = (list: Object3D[]) => list.map((node) => node.name)

test('a walk visits the nodes the former walk visited, in its order, a tree changed on the way too', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const tree = treeOf(1 + seed * 7, seed),
      before: Object3D[] = [],
      now: Object3D[] = []
    traverseBefore(tree, (node) => before.push(node))
    tree.traverse((node) => now.push(node))
    assert.deepEqual(names(now), names(before), `traverse ${seed}`)
    before.length = now.length = 0
    traverseVisibleBefore(tree, (node) => before.push(node))
    tree.traverseVisible((node) => now.push(node))
    assert.deepEqual(names(now), names(before), `traverseVisible ${seed}`)
    // Each visit adds a node under the one visited and takes its first child off: both walks read
    // the children as they stand once the node is visited.
    const changing = (seen: Object3D[]) => (node: Object3D) => {
      seen.push(node)
      if (seen.length > 40) return
      if (node.children.length) node.remove(node.children[0])
      node.add(new Object3D())
    }
    const a = treeOf(1 + seed * 7, seed),
      b = treeOf(1 + seed * 7, seed),
      seenBefore: Object3D[] = [],
      seenNow: Object3D[] = []
    traverseBefore(a, changing(seenBefore))
    b.traverse(changing(seenNow))
    const shape = (list: Object3D[]) => list.map((node) => `${node.name}/${node.children.length}`)
    assert.deepEqual(shape(seenNow), shape(seenBefore), `changed on the way ${seed}`)
  }
})

test('ten thousand walks of a tree of thirty nodes create no object', () => {
  const tree = treeOf(30, 3)
  let visited = 0
  const visit = (node: Object3D) => void (visited += node.visible ? 1 : 0)
  const walks = grown(() => tree.traverse(visit), [Object3D.prototype.traverse])
  assert.ok(walks < SAMPLES, `traverse: ${walks} bytes over ${SAMPLES} walks`)
  const visible = grown(() => tree.traverseVisible(visit), [Object3D.prototype.traverseVisible])
  assert.ok(visible < SAMPLES, `traverseVisible: ${visible} bytes over ${SAMPLES} walks`)
  assert.ok(visited > 0)
})
