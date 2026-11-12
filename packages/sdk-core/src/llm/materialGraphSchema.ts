import type { MaterialDomain } from '../contracts/volumeMaterial.ts'
import { NODE_SPECS, type NodeKind, type NodeProp } from '../world/material/graph/nodeSpecs.ts'
import { DOMAIN_OUTPUTS, GRAPH_OUTPUTS, type GraphOutput } from '../world/material/graph/outputs.ts'
import type { ValueType } from '../world/material/graph/valueType.ts'
import { MATERIAL_NODE_DESCRIPTIONS } from './materialNodeDescriptions.ts'

/** A kind of node of a material graph, as the schema lists it. */
export interface MaterialNodeSchema {
  /** The names of its input wires. */
  readonly inputs: readonly string[]
  /** Those of its inputs that must be wired: a graph that leaves one unwired is refused. */
  readonly required: readonly string[]
  /** The properties it starts with, by name; a property `const…` (`constA`) is the constant the
   *  input of that name (`a`) takes where it is not wired. */
  readonly props: Readonly<Record<string, NodeProp>>
  /** Its outputs by rank, each the components it picks: `''` the whole value, else their letters
   *  (`'rgb'`, `'r'`); a constant's follow its width (one output for one number, else the whole
   *  value then each component, and `'rgb'` for four); a vector parameter's are fixed, each read from
   *  its slot of four — `channel` and `componentMask` refuse one past the numbers it holds. */
  readonly outputs: readonly string[]
  /** What it gives: the documentation of the call that adds it (`MaterialGraph`). */
  readonly description: string
}

/** An output of a material graph, as the schema lists it. */
export interface MaterialOutputSchema {
  /** The type its wire is cast to: `'f1'` to `'f4'`, one to four components. */
  readonly type: ValueType
  /** The value it takes where nothing is wired to it, or where the pass does not read it. */
  readonly fallback: readonly number[]
}

/** The material graph as an editor or an agent reads it: its nodes, its outputs and the outputs
 *  each domain reads, from the tables the engine builds and compiles graphs by. */
export interface MaterialGraphSchema {
  /** Every kind of node, by kind: what `addNode` takes and what the call that adds it says. */
  readonly nodes: Readonly<Record<NodeKind, MaterialNodeSchema>>
  /** Every output, by name. */
  readonly outputs: Readonly<Record<GraphOutput, MaterialOutputSchema>>
  /** The outputs each domain reads: a wire to any other is refused. */
  readonly domains: Readonly<Record<MaterialDomain, readonly GraphOutput[]>>
}

/** The schema of the material graph (`MaterialGraphSchema`), built by a call marked pure: a bundle
 *  that never reads it drops it. */
export const MATERIAL_GRAPH_SCHEMA: MaterialGraphSchema = /* @__PURE__ */ (() => ({
  nodes: Object.fromEntries(
    (Object.keys(NODE_SPECS) as NodeKind[]).map((kind) => [
      kind,
      { ...NODE_SPECS[kind], description: MATERIAL_NODE_DESCRIPTIONS[kind] },
    ]),
  ) as Record<NodeKind, MaterialNodeSchema>,
  outputs: GRAPH_OUTPUTS,
  domains: DOMAIN_OUTPUTS,
}))()
