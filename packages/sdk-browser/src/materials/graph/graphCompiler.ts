import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { CompileOptions, CompiledGraph } from './compile.ts'
import { families } from '../../session/host/families.ts'
import { track, trackSwapped } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/**
 * THE ONE DOOR TO THE MATERIAL GRAPH'S COMPILER for the passes that compile a graph they draw: a
 * surface's program (`surfaceProgram.ts`), the image's pass (`postProgram.ts`), the light function's
 * atlas (`graphSlot.ts`), the fog's voxels (`voxelGraph.ts`), the heterogeneous volumes
 * (`liveShadingState.ts`) and the decals (`decalProgram.ts`). None of them imports the compiler
 * (`compile.ts`): it is the code of the `materialGraph` family (`graphCode.ts`,
 * `../../session/host/families.ts`), which a page whose scene holds no graph never downloads.
 *
 * Every compile runs inside `compileKept` (`kept.ts`), which keeps what a compile threw as the graph's
 * refusal for its shape: no compile is reached before the family arrived. The surfaces wait for it
 * where they are first read — the preparation (`graphsArriving`, `../../frame/prepare/preparePages.ts`),
 * an object joining (`../../placement/append/classGate.ts`) — and a graph written in place holds the
 * record its rows wear until it arrived (`../table/materialTable.ts`); the other domains draw without
 * their graph while it is on its way (`compilerAbsent`), its round followed as a pass slot's code is
 * (`askGraphCompiler`). A family refused within its pause is reached: the graph is refused, naming the
 * family, and drawn as one with no graph is, said once.
 */
export function compileHeld(graph: MaterialGraph, options: CompileOptions): CompiledGraph {
  const code = families.materialGraph.held()
  if (!code) throw new Error('the material graph family did not load: its graph is not compiled')
  return code.compileGraph(graph, options)
}

/** Whether a compile has been asked while the compiler was absent (`compilerAbsent`): what
 *  `askGraphCompiler` follows. */
let asked = false

/**
 * Whether the compiler is on its way: not arrived, and not refused within the pause before its next
 * round (`resting`: a graph is then compiled, refused by `compileHeld`). Starts its round where it
 * is: what asks draws without its graph meanwhile, never reaching a compile, and its view is drawn
 * again once it arrived (`askGraphCompiler`).
 */
export function compilerAbsent() {
  const family = families.materialGraph
  if (family.held() || family.resting()) return false
  asked = true
  family.get()
  return true
}

/** What settles once the compiler arrived or its round was refused — never rejected —, started
 *  now, where one of `graphs` is a graph and it is on its way (`compilerAbsent`); none otherwise: a
 *  scene that holds no graph asks nothing. */
export function graphsArriving(graphs: Iterable<MaterialGraph | undefined>) {
  for (const graph of graphs)
    if (graph) return compilerAbsent() ? families.materialGraph.settled() : undefined
  return undefined
}

/** The runtimes told of the compiler's arrival: one telling each, whatever asks it after. */
const awaiting = new WeakSet<WebgpuPagesRuntime>()

/** What tells a runtime the compiler arrived: its resources move, so a view at rest draws again,
 *  its graphs taken in. Captures nothing: the family holds the runtime weakly. */
const tellLanded = (rt: WebgpuPagesRuntime) => rt.run.gate.resourcesChanged(CAUSE.programLanded)

/**
 * At each frame's entry: the compiler's round, once a pass asked it (`compilerAbsent`), followed as a
 * pass slot's code is (`../../frame/slots/run.ts`, `askPassSlots`): at the preparation, tracked as a
 * compile the frames wait for, so the first image is drawn with every graph; after it, as a program
 * swapped in, which a page's read waits for, and its arrival moves the view's resources, so the frame
 * after it draws the graphs.
 */
export function askGraphCompiler(rt: WebgpuPagesRuntime, device: GPUDevice, preparing: boolean) {
  const family = families.materialGraph
  if (!asked || family.arrived || family.resting()) return
  family.get()
  if (preparing) track(device, family.settled(), true, 'material graph compiler')
  else trackSwapped(device, family.settled(), 'material graph compiler')
  if (awaiting.has(rt)) return
  awaiting.add(rt)
  family.waitArrival(rt, tellLanded)
}
