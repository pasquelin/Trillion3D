import { createRecordTexture, type TextureMaker } from '../../../gpu/core/recordTexture.ts'
import type { RecordLayout } from '../../../gpu/core/recordLayout.ts'
import { recordTextureWgsl, type RecordBinding } from '../../../gpu/core/recordTextureWgsl.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { TREE_SPAN, treeNodeCount, type PlacementTree } from '../placement/placementTree.ts'
import { writeRanges } from '../runWrites.ts'
import { mirroredWords, takeMirrored } from '../../cut/adoption/denseKeys.ts'
import { DAG_NODE_FLOATS } from '../types.ts'
import { nodeCornersWgsl } from '../nodeLayout.ts'

/**
 * @internal THE PLACEMENT TREE'S HOME, one whatever the world's size: a record table
 * (`../../../gpu/core/recordTexture.ts`) of `r32uint` words, a record a node of the tree, its index within
 * the tree (`PlacementTree.nodes`) — `Node`, its twenty words laid as a `CullNode`
 * (`../nodeLayout.ts`) —, and beside the nodes the tree's two lists, each one line of words across the
 * records (`TREE_SPAN` a record): `Members`, the order of its members (`PlacementTree.order`), and
 * `Always`, the members drawn whatever the view (`PlacementTree.always`). The tree holds at least a
 * node a group, so the lists fit beside the nodes.
 *
 * Every reader reads it in place — the culling's level loop (`../shader/placementTreeWgsl.ts`), the ray query
 * (`../../../lighting/rays/rayQueryWgsl.ts`) —, the refit reads and writes its boxes in place
 * (`treeRefitWgsl.ts`, the WGSL feature `readonly_and_readwrite_storage_textures`), and the host
 * writes what a packing, a join or an append moved (`createTreeTable`). Copied by none.
 *
 * A row holds 32 nodes, 4864 words; a layer 8192 rows, 2¹⁸ nodes.
 */
export const TREE_TABLE: RecordLayout = {
  label: 'Trillion3D DAG placement tree',
  format: 'r32uint',
  fields: { Node: DAG_NODE_FLOATS, Members: TREE_SPAN, Always: TREE_SPAN },
  rowShift: 5,
  layerShift: 13,
}

/**
 * The tree's table as a program binds it, named `name`: `<name>Word(n,k)`, word `k` of node `n`;
 * `<name>Low(n)` and `<name>High(n)`, the low and high corners of its world box
 * (`nodeCornersWgsl`, `../nodeLayout.ts`); `<name>Member(k)`, member `k` of its order; `<name>AlwaysAt(j)`, the `j`-th member drawn whatever
 * the view — and, bound `read_write`, `<name>SetWord(n,k,v)`.
 */
export function treeTableWgsl(name: string, binding: Omit<RecordBinding, 'name'>) {
  const written = binding.access === 'read_write'
  return wgslBlock(
    `treeTable(${name}, ${binding.group}, ${binding.binding}, ${binding.access})`,
    [recordTextureWgsl(TREE_TABLE, { name, ...binding }), nodeCornersWgsl(name)],
    `fn ${name}Word(n:u32,k:u32)->u32{return ${name}Node(n,k).x;}
fn ${name}Member(k:u32)->u32{return ${name}Members(k/${TREE_SPAN}u,k%${TREE_SPAN}u).x;}
fn ${name}AlwaysAt(j:u32)->u32{return ${name}Always(j/${TREE_SPAN}u,j%${TREE_SPAN}u).x;}
${written ? `fn ${name}SetWord(n:u32,k:u32,v:u32){${name}NodeStore(n,k,vec4u(v,0u,0u,0u));}` : ''}`,
  )
}

/** `tree`'s nodes, order and members drawn whatever the view, written whole to `table`. */
function writeWhole(table: ReturnType<typeof createRecordTexture>, tree: PlacementTree) {
  table.write(
    'Node',
    0,
    treeNodeCount(tree),
    tree.nodes.buffer as ArrayBuffer,
    tree.nodes.byteOffset,
  )
  writeMembers(table, tree, 0, tree.order.length)
  const always = mirroredWords(tree.always)
  table.writeTexels(
    'Always',
    0,
    tree.always.set.count,
    always.buffer as ArrayBuffer,
    always.byteOffset,
  )
}

/** Member slots `[from, to)` of `tree`'s order into `table`. */
function writeMembers(
  table: ReturnType<typeof createRecordTexture>,
  tree: PlacementTree | undefined,
  from: number,
  to: number,
) {
  if (!tree || to <= from) return
  const { order } = tree
  table.writeTexels(
    'Members',
    from,
    to - from,
    order.buffer as ArrayBuffer,
    order.byteOffset + from * 4,
  )
}

/**
 * The table of `tree` on `device` — a node's worth without one, which no program reads —, made by
 * `make` (a cut's admission, `../resources.ts`) and written whole: the nodes as the packing laid them,
 * the order, the members drawn whatever the view; a tree `asleep` in the room
 * (`PackedDag.roomTree`) as it wakes (`writeWhole`). Then the host's writes of what moved.
 */
export function createTreeTable(
  device: GPUDevice,
  tree: PlacementTree | undefined,
  make?: TextureMaker,
  asleep = false,
) {
  // Sampled by the culling and the rays, written by the host and by the refit's storage binding.
  const usage =
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.STORAGE_BINDING
  const table = createRecordTexture(device, TREE_TABLE, treeNodeCount(tree), usage, make)
  const nodeTarget = table.target('Node'),
    alwaysTarget = table.target('Always')
  // The members the list holds as last written: what a ray walks of it (`alwaysWritten`).
  let always = 0
  const whole = () => {
    if (!tree) return
    writeWhole(table, tree)
    always = tree.always.set.count
  }
  if (!asleep) whole()
  return {
    view: table.view,
    bytes: table.bytes,
    texture: table.texture,
    /** Every node, the order and the members drawn whatever the view: a tree woken in place
     *  (`../pack/packWake.ts`). */
    writeWhole: whole,
    /** The nodes `ids` names, increasing, as the tree holds them: a join's (`joinPlacementTree`). A run
     *  of neighbours is one write, and no write covers a node between two: the box the refit gave it
     *  lies on the GPU alone. */
    writeNodes(ids: Int32Array) {
      if (!tree || !ids.length) return
      const source = { data: tree.nodes, sourceBase: 0, targetBase: 0, stride: DAG_NODE_FLOATS }
      for (let from = 0, to = 1; to <= ids.length; to++) {
        if (ids[to] === ids[to - 1] + 1) continue
        writeRanges(nodeTarget, ids.subarray(from, to), to - from, source)
        from = to
      }
    },
    /** Member slots `[from, to)` of the tree's order. */
    writeMembers: (from: number, to: number) => writeMembers(table, tree, from, to),
    /** The places of the list of members drawn whatever the view that moved since the last write
     *  (`takeMirrored`). */
    writeAlways() {
      if (!tree?.always.moves.count) return
      const moved = takeMirrored(tree.always),
        source = { data: mirroredWords(tree.always), sourceBase: 0, targetBase: 0, stride: 1 }
      writeRanges(alwaysTarget, moved, moved.length, source)
      always = tree.always.set.count
    },
    /** The members drawn whatever the view the list holds as last written: what a pass beside the
     *  cut walks of it, the ray query (`../cut/cutReaders.ts`, `CutTables.always`). */
    get alwaysWritten() {
      return always
    },
    destroy: table.destroy,
  }
}
export type TreeTable = ReturnType<typeof createTreeTable>
