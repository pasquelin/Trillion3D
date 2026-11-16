import {
  CLOSURE_OUTPUTS,
  type ClosureOutput,
} from '../../../../sdk-core/src/world/material/graph/closures.ts'
import {
  GRAPH_OUTPUTS,
  type GraphOutput,
} from '../../../../sdk-core/src/world/material/graph/outputs.ts'

/** The fields of the structure a blended closure gives (`closureBlend.ts`): the parameters of our
 *  slabs a blend mixes, each by the closure output it is mixed from, read apart from the compiler by
 *  the passes that shade a compiled closure tree. */
const FIELD_NAMES: Partial<Record<ClosureOutput, string>> = {
  baseColor: 'base',
  metallic: 'metal',
  specular: 'spec',
  roughness: 'rough',
  emissive: 'emissive',
  ambientOcclusion: 'ao',
  normal: 'normal',
}

/** The fields a blend mixes: the closure outputs named above, with the type of the outputs' catalogue. */
export const BLEND_FIELDS = CLOSURE_OUTPUTS.filter((output) => output in FIELD_NAMES).map(
  (output) => [FIELD_NAMES[output]!, output, GRAPH_OUTPUTS[output].type] as const,
)

const FIELD_OF = new Map<GraphOutput, string>(
  BLEND_FIELDS.map(([field, output]) => [output, field]),
)

/** The field of the blended structure an output is mixed in, none for an output taken from the first slab. */
export const blendFieldOf = (name: GraphOutput) => FIELD_OF.get(name)
