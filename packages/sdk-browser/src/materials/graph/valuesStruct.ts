/**
 * THE STRUCTURE OF A GRAPH PROGRAM'S VALUES, named by its suffix (`CompiledGraph.suffix`): every
 * program a material graph compiles to declares one (`programBlock`, `valuesBlock`), which no other
 * text of the engine does — what tells a shader module that holds a material's program, whose
 * pipelines go with it (`../../gpu/core/pipelineCache.ts`).
 */
export const valuesStruct = (suffix = '') => `MgValues${suffix}`

/** What a module's text holds where it declares the values of a graph program. */
export const GRAPH_VALUES_DECL = `struct ${valuesStruct()}`
