import { NODE_ALIVE, NODE_WORLD_LAZY } from '../../world/transform/nodeFlags.ts'
import {
  setNodePosition,
  setNodeQuaternion,
  setNodeScale,
} from '../../world/transform/transformTree.ts'
import {
  noteNodeWrite,
  removeTransformNode,
  reparentTransformNode,
  setNodeAutoUpdate,
  setNodeLocalMatrix,
} from './nodeEdits.ts'
import { setNodeWorldLazy } from '../../world/transform/structure.ts'
import { updateNodeWorldMatrix } from '../../world/transform/update.ts'
import { attachSceneNode } from './nodeAttach.ts'
import { copySceneNodeState } from './nodeCopy.ts'
import { refuseSceneRoot, sceneNodeFail, sceneNodeVisibility } from './nodeError.ts'
import type { SceneNodeOptions, SceneState } from './nodeContracts.ts'
import type { SceneRoot } from './root.ts'

/** Rank the last child spliced out stood at: its next sibling stands there now. A hint every parent
 *  shares, checked where it is read. */
let lastRank = 0
/** The parent several children leave together (`leaveTogether`), and the entries of theirs its list
 *  still holds, closed up where the list is next read (`closedList`). */
let leaving: SceneNode | null = null,
  gaps = 0

/** A stable handle into one engine-owned transform hierarchy. */
export class SceneNode {
  /** Children in insertion order, read through `closedList`; `children` hands out a frozen copy, remade after a change. */
  private childNodes: SceneNode[] = []
  private childView: readonly SceneNode[] | null = null
  private parentNode: SceneNode | null = null // Held here: a node map would keep it alive.
  protected readonly state: SceneState
  /** The node's name in the tree. */ readonly id: string
  /** Its slot in the tree. */ readonly index: number
  private visibleState: boolean
  #alive = true

  constructor(state: SceneState, id: string, index: number, visible = true) {
    this.state = state
    this.id = id
    this.index = index
    this.visibleState = visible
  }

  /** False once destroyed: a holder of nodes across a frame reads it first. */ get _alive() {
    return this.#alive
  }
  /** Root that owns this node and its transform storage. */ get root(): SceneRoot {
    return this.state.root as SceneRoot
  }
  /** Whether it is drawn. */ get visible() {
    this.assertAlive()
    return this.visibleState
  }
  set visible(value: boolean) {
    this.assertAlive()
    const visible = sceneNodeVisibility(value, false)
    if (visible !== this.visibleState) noteNodeWrite(this)
    this.visibleState = visible
  }
  /** Parent in the scene, or null while detached. */
  get parent(): SceneNode | null {
    this.assertAlive()
    return this.parentNode
  }
  /** Attached children in insertion order. The returned list cannot be mutated. */
  get children(): readonly SceneNode[] {
    this.assertAlive()
    return (this.childView ??= Object.freeze(this.closedList().slice()))
  }
  // Both matrices are views of the node's slot, reused once the node is gone: never keep one past it.
  /** Read-only by contract, valid while the node lives; setLocalMatrix marks the transform dirty. */
  get localMatrix(): Readonly<Float64Array> {
    this.assertAlive()
    return this.state.tree.localViews[this.index]
  }
  /** Current world matrix, valid while the node lives; updateWorldMatrix after a pose change. */
  get worldMatrix(): Readonly<Float64Array> {
    this.assertAlive()
    const { tree } = this.state
    // A leaf whose world is composed elsewhere (`NODE_WORLD_LAZY`) is refreshed where it is read.
    if (tree.flags[this.index] & NODE_WORLD_LAZY)
      updateNodeWorldMatrix(tree, this.index, true, false)
    return tree.worldViews[this.index]
  }

  /**
   * Its world matrix is composed by something else — the GPU, under its parent — or no longer: a
   * leaf under a parent only. The frame pass then leaves it out and `worldMatrix` refreshes it on
   * every read (`NODE_WORLD_LAZY`). False when it cannot be: a root, or a node with children.
   */
  _setWorldLazy(lazy: boolean) {
    this.assertAlive()
    const { tree } = this.state
    // A leaf taken back keeps the world it was read at: refreshed before the pass takes it again.
    if (!lazy && tree.flags[this.index] & NODE_WORLD_LAZY)
      updateNodeWorldMatrix(tree, this.index, true, false)
    return setNodeWorldLazy(tree, this.index, lazy)
  }

  /** Adds a child. */ add(child: SceneNode) {
    this.assertCompatible(child)
    refuseSceneRoot(this.state, child.index)
    reparentTransformNode(this.state.tree, child.index, this.index)
    child.parentNode?.detachChild(child)
    this.closedList().push(child)
    this.childView = null
    child.parentNode = this
    return this
  }

  /** Removes a child. */ remove(child: SceneNode) {
    this.assertCompatible(child)
    if (child.parent !== this) return this
    reparentTransformNode(this.state.tree, child.index, -1)
    this.detachChild(child)
    return this
  }

  /** Removes every child. */ clear() {
    this.assertAlive()
    for (let i = this.childNodes.length - 1; i >= 0; i--) this.remove(this.childNodes[i])
    return this
  }

  /** Moves it under another parent. */ reparent(parent: SceneNode | null) {
    this.assertAlive()
    refuseSceneRoot(this.state, this.index)
    if (parent) parent.add(this)
    else this.parent?.remove(this)
    return this
  }

  /** Adds a child where it stands: its world matrix is kept. */ attach(child: SceneNode) {
    return attachSceneNode(this, child)
  }

  /** A copy, children too. */ clone(recursive = true, options: SceneNodeOptions = {}) {
    this.assertAlive()
    const clone = this.root.createNode(options)
    clone.copy(this, recursive)
    return clone
  }

  /** Copies values and descendants; recursive ancestor-to-descendant overlap is refused atomically. */
  copy(source: SceneNode, recursive = true) {
    this.assertCompatible(source)
    if (source === this) return this
    copySceneNodeState(this.state, this, source, recursive)
    return this
  }

  /** Sets its position. */ setPosition(x: number, y: number, z: number) {
    this.assertAlive()
    setNodePosition(this.state.tree, this.index, x, y, z)
    return this
  }

  /** Sets its rotation. */ setQuaternion(x: number, y: number, z: number, w: number) {
    this.assertAlive()
    setNodeQuaternion(this.state.tree, this.index, x, y, z, w)
    return this
  }

  /** Sets its size. */ setScale(x: number, y: number, z: number) {
    this.assertAlive()
    setNodeScale(this.state.tree, this.index, x, y, z)
    return this
  }

  /** Sets its local matrix. */ setLocalMatrix(matrix: ArrayLike<number>) {
    this.assertAlive()
    setNodeLocalMatrix(this.state.tree, this.index, matrix)
    return this
  }

  /** Whether its matrix follows its pose. */ setAutoUpdate(auto: boolean) {
    this.assertAlive()
    setNodeAutoUpdate(this.state.tree, this.index, auto)
    return this
  }

  /** Updates its world matrix. */ updateWorldMatrix(updateParents = true, updateChildren = true) {
    this.assertAlive()
    updateNodeWorldMatrix(this.state.tree, this.index, updateParents, updateChildren)
    return this
  }

  /** Permanently invalidates this handle and every descendant. */
  destroy() {
    this.assertAlive()
    refuseSceneRoot(this.state, this.index, 'destroyed')
    this.parent?.detachChild(this)
    this.invalidate()
    removeTransformNode(this.state.tree, this.index)
  }

  protected assertAlive() {
    if (!this.#alive || !(this.state.tree.flags[this.index] & NODE_ALIVE))
      sceneNodeFail('STALE_SCENE_NODE', `Scene node ${this.id} was destroyed`, { id: this.id })
  }
  private assertCompatible(node: SceneNode) {
    this.assertAlive()
    node.assertAlive()
    if (this.state !== node.state)
      sceneNodeFail('SCENE_ROOT_MISMATCH', 'Scene nodes belong to different roots', {
        node: node.id,
        parent: this.id,
      })
  }

  /** Runs `leave`, which takes children off `parent`: their places close in one pass. */
  protected static leaveTogether(parent: SceneNode, leave: () => void) {
    const outer = leaving
    outer?.closedList()
    leaving = parent
    try {
      leave()
    } finally {
      parent.closedList()
      leaving = outer
    }
  }
  /** The list without the gaps of those leaving together: read from the end to the first gap. */
  private closedList() {
    const list = this.childNodes
    if (leaving !== this || !gaps) return list
    let end = list.length
    while (gaps) if (list[--end].parentNode !== this) gaps--
    for (let i = end + 1; i < list.length; i++)
      if (list[i].parentNode === this) list[end++] = list[i]
    list.length = end
    return list
  }
  /** Children leaving in the list's order are found at `lastRank`, in the reverse order from the
   *  end: `clear` detaches in O(1). An absent child (−1 >>> 0) splices none. */
  private detachChild(child: SceneNode) {
    const list = this.childNodes
    if (leaving === this) gaps++
    else {
      if (list[lastRank] !== child) lastRank = list.lastIndexOf(child) >>> 0
      list.splice(lastRank, 1)
    }
    this.childView = child.parentNode = null
  }
  private invalidate() {
    const pending: SceneNode[] = [this]
    while (pending.length) {
      const node = pending.pop()!
      for (const child of node.closedList()) pending.push(child)
      node.childNodes = []
      node.#alive = false
      this.state.ids.delete(node.id)
    }
  }
}
