import type { GraphMaterial } from '../../../../../sdk-core/src/contracts/graphBakeAbi.ts'
import type { MaterialsOption } from '../../../../../sdk-core/src/contracts/materialOptions.ts'
import { isRecord } from '../../../../../sdk-core/src/contracts/nameMatch.ts'
import { bakeGraph } from './bakeProgram.ts'

/** Whether `value` is a graph as a job names it (`GraphMaterial`), not yet translated. */
const isGraphMaterial = (value: unknown): value is GraphMaterial =>
  isRecord(value) && 'graph' in value

/**
 * A job's options with each material graph translated for the compiler (`bakeGraph`): the one step
 * both hosts take before they write a compile's options — `prepare` and `prepareMany` on a
 * machine, `prepareInBrowser` in a page, and the repository's own cooks (`compileFullCache`) —, so
 * the native and the WebAssembly compilers read the same translation and write the same folder. A
 * node list and a ragdoll's fit bake nothing: their hosts translate no graph and hand none
 * (`compilerRun.ts`'s `listArguments`). Options naming no graph are returned as they are; anything
 * else the options hold is left to their contract (`resolveMaterials`).
 */
export function withBakedGraphs<O extends { materials?: MaterialsOption | null } | undefined>(
  options: O,
): O {
  const materials = options?.materials
  if (!isRecord(materials)) return options
  const named = Object.entries(materials)
  if (!named.some(([, settings]) => isRecord(settings) && isGraphMaterial(settings.graph)))
    return options
  const baked = named.map(([name, settings]) =>
    isRecord(settings) && isGraphMaterial(settings.graph)
      ? [name, { ...settings, graph: bakeGraph(settings.graph) }]
      : [name, settings],
  )
  return { ...options, materials: Object.fromEntries(baked) as unknown as MaterialsOption }
}
