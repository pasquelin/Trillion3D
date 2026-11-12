import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { graphWearer } from '../../../../sdk-core/src/world/material/material.ts'
import { errorText } from '../../../../sdk-core/src/runtime/errorText.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { log } from '../../diagnostic/events/log.ts'

/**
 * WHAT THE ENGINE SAYS OF A MATERIAL'S GRAPH: a refusal of its program — the whole graph, its
 * material drawn from its parameters, or one output a raster drops (`output`), the rest drawn —, by
 * the material's name, the node refused and the checker's words; and, once another program of the
 * graph compiles, that it compiles again (`reason` null). Said on the console once a page, material,
 * program and words; to a world once a world, material, program and words: to the world whose table
 * copied the graph (`claimGraph`), or, for a graph no world's table copies (a decal's, a volume's, a
 * light's, a post-process material's own), to every world open.
 */
export interface GraphSaid {
  readonly material: string
  /** The words a person reads: the console's line, the notice's message, built once. */
  readonly message: string
  /** The checker's words, as `material.check` gives them; null: the graph compiles again. */
  readonly reason: string | null
  /** The rank of the node refused; null where the refusal names none. */
  readonly node: number | null
  /** The output a raster dropped, the rest of the graph drawn; null: the graph is refused whole. */
  readonly output: string | null
}

/** What was said of each material (or graph no material wears): the program, and the words. */
type Told = WeakMap<object, { program: string; reasons: Set<string> }>

/** A world that hears what is said (`hearGraphs`), and what it was told. */
type Ear = { readonly hear: (said: GraphSaid) => void; readonly told: Told }

/** The worlds open, by the key they hear under (`hearGraphs`). */
const ears = new Map<object, Ear>()
/** The world whose table copied each graph, by its key (`claimGraph`). */
const claims = new WeakMap<MaterialGraph, object>()
/** What the console was told. */
const consoleTold: Told = new WeakMap()
const NO_EARS: readonly Ear[] = []

/** Has the world keyed `world` hear what is said of the graphs its table copies, and of the graphs
 *  no world's table copies, until the function it gives is called. */
export function hearGraphs(world: object, hear: (said: GraphSaid) => void) {
  ears.set(world, { hear, told: new WeakMap() })
  return () => void ears.delete(world)
}

/** Makes `graph`, a copy the table of the world keyed `world` made, said to that world alone. */
export const claimGraph = (graph: MaterialGraph, world: object) => void claims.set(graph, world)

/** The worlds told of `graph`: the one whose table copied it, else every world open. */
function earsOf(graph: MaterialGraph): Iterable<Ear> {
  const world = claims.get(graph)
  if (world === undefined) return ears.values()
  const ear = ears.get(world)
  return ear ? [ear] : NO_EARS
}

/** Notes `words` said of the program `program` of `key` in `told`: false where they were. */
function firstTime(told: Told, key: object, program: string, words: string) {
  let held = told.get(key)
  if (!held || held.program !== program) {
    held = { program, reasons: new Set<string>() }
    told.set(key, held)
  }
  if (held.reasons.has(words)) return false
  held.reasons.add(words)
  return true
}

/** Forgets what `told` holds of `key` once a program other than the one it was told of compiles:
 *  false where it holds nothing, or holds that very program (refused in another pass). */
function forgets(told: Told, key: object, program: string) {
  const held = told.get(key)
  if (!held || held.program === program) return false
  told.delete(key)
  return true
}

/** The name the engine gives the material wearing `graph` (`graphWearer`). */
function wearerName(graph: MaterialGraph) {
  const material = graphWearer(graph)
  if (!material) return '(a graph no material wears)'
  return (material.name as string | undefined) || `(unnamed ${material.kind})`
}

/** The refusal `reason` of `graph`, the node `node` named, as it is said. */
function refusal(graph: MaterialGraph, reason: string, node: number | null, output: string | null) {
  const material = wearerName(graph)
  const at = node === null ? '' : ` at node ${node}`
  const message =
    output === null
      ? `Material "${material}" is drawn from its parameters: its graph was refused${at}: ${reason}`
      : `Material "${material}" is drawn without its ${output} output, refused${at}: ${reason}`
  return { material, message, reason, node, output }
}

/** The node an error names, null where it names none. */
const nodeOf = (error: unknown) =>
  error instanceof EngineError && typeof error.details.node === 'number' ? error.details.node : null

/** Says the refusal `error` of `graph` — of its whole program, or of its `output` alone — on the
 *  console and to the worlds that draw it, each once (`GraphSaid`): the next frame, another pass of
 *  the same program, another copy of the material say nothing more. */
export function sayRefusal(graph: MaterialGraph, error: unknown, output: string | null = null) {
  const key = graphWearer(graph) ?? graph
  const program = graph.signature()
  const reason = errorText(error)
  const words = output === null ? reason : `${output}: ${reason}`
  let said: GraphSaid | undefined
  if (firstTime(consoleTold, key, program, words)) {
    said = refusal(graph, reason, nodeOf(error), output)
    log.warn(said.message)
  }
  for (const ear of earsOf(graph)) {
    if (!firstTime(ear.told, key, program, words)) continue
    said ??= refusal(graph, reason, nodeOf(error), output)
    ear.hear(said)
  }
}

/** Forgets the refusals said of the material wearing `graph` once another program of it compiles,
 *  and tells the worlds told of them that it compiles again: a refusal after is said anew. */
export function sayCompiled(graph: MaterialGraph) {
  const key = graphWearer(graph) ?? graph
  const program = graph.signature()
  forgets(consoleTold, key, program)
  let said: GraphSaid | undefined
  for (const ear of earsOf(graph)) {
    if (!forgets(ear.told, key, program)) continue
    if (!said) {
      const material = wearerName(graph)
      const message = `Material "${material}": its graph compiles again`
      said = { material, message, reason: null, node: null, output: null }
    }
    ear.hear(said)
  }
}
