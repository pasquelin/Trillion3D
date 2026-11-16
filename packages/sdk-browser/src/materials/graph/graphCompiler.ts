import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { compileGraph, type CompileOptions, type CompiledGraph } from './compile.ts'

/**
 * THE ONE DOOR TO THE MATERIAL GRAPH'S COMPILER for the passes that compile a graph they draw: a
 * surface's program (`surfaceProgram.ts`), the image's pass (`postProgram.ts`), the light function's
 * atlas (`graphSlot.ts`), the fog's voxels (`voxelGraph.ts`), the heterogeneous volumes
 * (`liveShadingState.ts`) and the decals (`decalProgram.ts`). None of them imports the compiler
 * (`compile.ts`): each compiles through this door, which holds it.
 */
export const compileHeld = (graph: MaterialGraph, options: CompileOptions): CompiledGraph =>
  compileGraph(graph, options)
