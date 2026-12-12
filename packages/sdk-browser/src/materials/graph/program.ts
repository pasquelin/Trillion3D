import { wgslBlock, type WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import type { MaterialDomain } from '../../../../sdk-core/src/contracts/volumeMaterial.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import {
  GRAPH_OUTPUTS,
  isThinTranslucentGraph,
  isWaterGraph,
  outputActive,
  type GraphOutput,
  type GraphReading,
} from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import type { Pin } from '../../../../sdk-core/src/world/material/graph/graph.ts'
import {
  graphError,
  type ValueType,
} from '../../../../sdk-core/src/world/material/graph/valueType.ts'
import { Slots } from './layout.ts'
import { guarded, type GraphCheck } from './graphCheck.ts'
import { blendStruct } from './closureBlend.ts'
import { valuesStruct } from './valuesStruct.ts'
import { sampleRequest } from './nodesTexture.ts'
import { State, type Derivatives, type SampleRead, type StateOutput } from './state.ts'
import { noUses, type Uses } from './uses.ts'
import {
  dependencies,
  fallbackOf,
  operandKey,
  outputText,
  type BlockParts,
  type CompiledOutput,
} from './programText.ts'
import { translateNode } from './translate.ts'
import { forceCast } from './value.ts'

/** The name of the function that asks the tiles a graph's textures take. */
export const askFunction = (suffix = '') => `mgAsk${suffix}`

/** What one compilation is given: the graph, its domain, the slots of its values and how a texture
 *  read finds its footprint. The names of the declarations come after (`outputText`). */
export interface Compilation {
  readonly graph: MaterialGraph
  /** The wires the graph reads its outputs from (`closureOutputs`), merged once for the compile. */
  readonly outputs: Partial<Record<GraphOutput, Pin>>
  readonly domain: MaterialDomain
  readonly slots: Slots
  readonly derivatives: Derivatives
  /** Whether the pass fills the context's `vertexColor`; a graph that reads it is refused otherwise. */
  readonly vertexColor?: boolean
  /** The check the compile runs for (`CompileOptions.check`). */
  readonly check?: GraphCheck
}

/** The lines of the function of one output: what the graph needs, then the value cast to the output's type. `pin` and `slab` name the
 *  wire of an attribute of a slab of the closure tree, the graph's own output `name` where not given. */
export function compileOutput(
  c: Compilation,
  name: GraphOutput,
  pin: Pin | undefined = c.outputs[name],
  slab?: number,
): CompiledOutput {
  if (!pin) throw graphError(`the ${name} output is not wired`)
  return guardedFunction(
    c,
    name,
    pin,
    GRAPH_OUTPUTS[name].type,
    name,
    { slab },
    fallbackOf(name).code,
  )
}

/** The function `name` compiles `pin` to, cast to `type` and told apart by `key` (`compiledBody`); where the check refuses
 *  it, one that reads nothing and returns `fallback`. */
function guardedFunction(
  c: Compilation,
  name: StateOutput,
  pin: Pin,
  type: ValueType,
  target: string,
  key: Pick<CompiledOutput, 'slab' | 'operand'>,
  fallback: string,
): CompiledOutput {
  return guarded(
    c.check,
    name,
    pin.node,
    () => ({ name, ...key, ...compiledBody(c, name, pin, type, target) }),
    () => ({ ...unread(), name, ...key, body: `return ${fallback};` }),
  )
}

/** The body of the function `output` compiles `pin` to, cast to `type`, with what it uses and
 *  samples; a texture wired to it, which no function returns, refused as wired to `target`. */
function compiledBody(
  c: Compilation,
  output: StateOutput,
  pin: Pin,
  type: ValueType,
  target: string,
) {
  const state = new State({ ...c, output, translate: translateNode })
  const value = forceCast(state.value(pin), type)
  if (value.type === 'texture' || value.type === 'sparseVolume')
    throw graphError(`a texture cannot be wired to ${target}`)
  const body = [...state.e.lines, `return ${value.code};`].join('\n ')
  return { body, uses: usesKept(state.uses, body), samples: state.samples }
}

/** A function that reads nothing: what an output a check refused compiles to. */
const unread = () => ({ uses: noUses(), samples: [] })

/** What a function of `body` uses of the reads its compile met (`uses`): the clocks only where its
 *  code still reads them — a clock's term a product by zero dropped (`arithmetic`, a node's read of
 *  the clock written into the code where it stays, `nodesInput.ts`) changes nothing it returns, so an
 *  offset of it moves no vertex with the clock (`offsetClocksOf`) and a colour of it asks no image. */
const usesKept = (uses: Uses, body: string): Uses => ({
  ...uses,
  time: uses.time && /\.time\b/.test(body),
  realTime: uses.realTime && /\.realTime\b/.test(body),
})

/** The function of the scalar `pin` a closure operator reads, cast to one component. */
export const compileOperand = (c: Compilation, pin: Pin): CompiledOutput =>
  guardedFunction(
    c,
    'closureOperand',
    pin,
    'f1',
    'a closure operator',
    { operand: operandKey(pin) },
    '0.0',
  )

/**
 * The lines of the function that asks the tile each texture read of the graph takes (`mgAsk`): for
 * the read `p.sel` names, the very texel it reads — its coordinate and footprint evaluated again from
 * the graph —, as the request of a map is made (`colorRequestIndex`), or zero past the last read.
 */
export function compileAsk(c: Compilation, reads: readonly SampleRead[]) {
  const branches = reads.map((read, at) => {
    const state = new State({ ...c, output: read.output, translate: translateNode })
    const request = sampleRequest(state, read.node)
    return `if(p.sel==${at}u){\n  ${[...state.e.lines, `return ${request};`].join('\n  ')}\n }`
  })
  return `${branches.join('\n ')}\n return 0u;`
}

/** The function that asks the tiles, from the lines of `compileAsk`, its declaration named with `suffix`. */
export const askText = (body: string, suffix: string) =>
  `fn ${askFunction(suffix)}(ctx:MgContext,g:${valuesStruct(suffix)},p:RequestPick,missing:bool)->u32{\n ${body}\n}`

/** Whether `name` is compiled for `domain` under `reading`: wired and read. The `shadingModel` output is read only where the material
 *  says its model comes from the graph (`modelFromGraph`, "From Material Expression"). */
export const isCompiled = (
  graph: MaterialGraph,
  domain: MaterialDomain,
  name: GraphOutput,
  reading: GraphReading,
  modelFromGraph = true,
  outputs: Partial<Record<GraphOutput, Pin>> = graph.outputs,
) =>
  !!outputs[name] &&
  (modelFromGraph || name !== 'shadingModel') &&
  outputActive(domain, name, {
    ...reading,
    models: modelFromGraph && !!outputs.shadingModel,
    water: isWaterGraph(outputs),
    thin: isThinTranslucentGraph(outputs),
  })

/** The block that declares the values a graph reads, the functions of its outputs and, when it reads
 *  a texture, the helper that reads a level of the atlas, on the atlas read `sample`
 *  (`colorSample`); in a program that finds footprints by neighbours, their contexts. */
export function programBlock(parts: BlockParts): WgslDecl {
  const { hash, suffix, slots, functions, ask } = parts
  const blends = functions.some((f) => f.name === 'closureBlend')
  const text = `struct ${valuesStruct(suffix)}{v:array<vec4f,${Math.max(slots.vectors.length, 1)}>,t:array<vec4u,${slots.textureRows}>,}${blends ? `\n${blendStruct(suffix)}` : ''}
${functions.map((f) => outputText(f, suffix)).join('\n')}${ask ? `\n${askText(ask.body, suffix)}` : ''}`
  const instance = functions.some((f) => f.uses.instance)
  return wgslBlock(`materialGraph(${hash}${suffix})`, dependencies({ ...parts, instance }), text)
}
