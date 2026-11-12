// The material graph a job's `materials` names (`GraphMaterial`), as types alone: a Node script
// makes one with the browser module's `material.graph` (`trillion3d/module`, which runs in Node)
// or reads one's saved form (`GraphData`), and `prepare` translates either for the compiler; what
// it is translated to stands with the other wire forms (`wireForms.mts`).
export type { MaterialGraph } from '../../sdk-core/src/world/material/graph/api.ts'
export type {
  CollectionValue,
  ParameterCollection,
} from '../../sdk-core/src/world/material/graph/collections.ts'
export type {
  FunctionData,
  FunctionInputOptions,
  FunctionInputType,
  FunctionOutput,
  MaterialFunction,
} from '../../sdk-core/src/world/material/graph/functions.ts'
export type {
  GraphData,
  GraphNode,
  ParameterValue,
} from '../../sdk-core/src/world/material/graph/graph.ts'
export type {
  MipMode,
  NoiseOptions,
  PannerOptions,
  RotatorOptions,
  TextureSampleOptions,
  VectorNoiseOptions,
} from '../../sdk-core/src/world/material/graph/inputs.ts'
export type {
  NodeKind,
  NodeProp,
  VectorNoiseFunction,
} from '../../sdk-core/src/world/material/graph/nodeSpecs.ts'
