import type { FrozenNodeWire } from '../../../../../sdk-core/src/contracts/graphBakeAbi.ts'
import type { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import {
  closureOutputs,
  walkTree,
  type Operand,
} from '../../../../../sdk-core/src/world/material/graph/closures.ts'
import { flattenCalls } from '../../../../../sdk-core/src/world/material/graph/flatten.ts'
import type {
  GraphNode,
  GraphStore,
  Pin,
} from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import type { NodeKind } from '../../../../../sdk-core/src/world/material/graph/nodeSpecs.ts'
import type { GraphOutput } from '../../../../../sdk-core/src/world/material/graph/outputs.ts'

/** What a node of each kind reads at the value the bake freezes it at (`bakeWgsl.ts`'s
 *  `bakeContext`), where it reads one: the time — at zero —, the camera's position — the world's
 *  origin — or direction — the vertex normal —, the pixel normal — the vertex normal, as Unreal's
 *  export proxy reads `PixelNormalWS` —, the object's position — the world's origin, as a merged
 *  actor has no object of its own. */
const FROZEN: Partial<Record<NodeKind, (node: GraphNode) => string | undefined>> = {
  time: () => 'time',
  panner: (node) => (node.inputs.time ? undefined : 'time'),
  rotator: (node) => (node.inputs.time ? undefined : 'time'),
  cameraPosition: () => 'camera position',
  cameraVector: () => 'camera vector',
  fresnel: () => 'camera vector',
  worldPosition: (node) => (node.props.cameraRelative ? 'camera position' : undefined),
  objectPosition: () => 'object position',
  pixelNormal: () => 'pixel normal',
  noise: (node) => (node.props.relativeToCamera ? 'camera position' : undefined),
}

/** The wires the closure tree of `graph` reads, as its compile reads them (`compileClosures`):
 *  every attribute of each slab the tree reaches and every operand of its operators — a closure
 *  blended from several slabs computes its fields from them all, its mix's share among them. */
function closurePins(graph: GraphStore): Pin[] {
  if (graph.closureRoot === undefined) return []
  const pins: Pin[] = []
  const operand = (value: Operand) => {
    if (typeof value !== 'number') pins.push(value)
  }
  walkTree(graph.closureNodes, graph.closureRoot, (node) => {
    if (node.kind === 'slab') {
      for (const pin of Object.values(node.attributes)) if (pin) pins.push(pin)
    } else if (node.kind === 'horizontal') operand(node.mix)
    else if (node.kind === 'weight') operand(node.weight)
  })
  return pins
}

/**
 * THE NODES OF `graph` ITS BAKE FREEZES: every node the outputs `baked` read — through the
 * functions its calls run, and for a graph of closures through every slab and operand its tree
 * reads (`closurePins`) — that reads the time, the camera or the object (`FROZEN`), by the rank
 * of the node of `graph` it stands for (the call, for a node of a function) and what it reads, each
 * node and reading once, in the order of the ranks. Unreal's bake reads them alike, frozen
 * (`ExportMaterialProxy.h`): the warning the compiler gives names each.
 */
export function frozenNodes(graph: MaterialGraph, baked: readonly GraphOutput[]): FrozenNodeWire[] {
  const { graph: flat, origin } = flattenCalls(graph)
  const outputs = closureOutputs(flat)
  const seen = new Set<number>()
  const stack: Pin[] = [...baked.flatMap((name) => outputs[name] ?? []), ...closurePins(flat)]
  const found = new Map<string, FrozenNodeWire>()
  while (stack.length) {
    const { node: at } = stack.pop()!
    if (seen.has(at)) continue
    seen.add(at)
    const node = flat.nodes[at]
    const kind = FROZEN[node.kind]?.(node)
    if (kind) {
      const frozen = { node: origin[at] ?? at, kind }
      found.set(`${frozen.node} ${kind}`, frozen)
    }
    for (const pin of Object.values(node.inputs)) stack.push(pin)
  }
  return [...found.values()].sort((a, b) => a.node - b.node || a.kind.localeCompare(b.kind))
}
