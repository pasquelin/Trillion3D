/**
 * What a device reads of a WGSL entry point beside its bindings, as the kit's devices read it
 * (`pipelineRules.ts`): the inter-stage variables the vertex stage hands on and the fragment stage
 * takes, and a compute entry point's workgroup size. Read off the text: a value the text computes is
 * not read (`undefined`), and goes unchecked.
 */
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'

/** A pipeline stage as the kit's devices read it: its module's text and its entry point. */
export type StageText = { module?: { code?: string }; entryPoint?: string }

/** The code and entry point of a stage whose text the kit holds, none else. */
export const textOf = (stage: StageText | undefined) =>
  typeof stage?.module?.code === 'string' && stage.entryPoint
    ? { code: stage.module.code, entryPoint: stage.entryPoint }
    : undefined

/** The occurrences of `pattern` (global) in `text`. */
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0

/** The text inside the bracket at `open` (`(` or `{`) up to its match, and the index past the match. */
function balanced(text: string, open: number) {
  const opening = text[open],
    closing = opening === '(' ? ')' : '}'
  let depth = 0
  for (let at = open; at < text.length; at++) {
    if (text[at] === opening) depth++
    else if (text[at] === closing && --depth === 0)
      return { body: text.slice(open + 1, at), past: at + 1 }
  }
  return { body: text.slice(open + 1), past: text.length }
}

/** Entry point `entry` of `code`: its parameters' text, its result's type, and the attributes before
 *  its `fn`; none where the text declares no such function. */
function signature(code: string, entry: string) {
  const found = new RegExp(`\\bfn\\s+${entry}\\s*\\(`).exec(code)
  if (!found) return undefined
  const params = balanced(code, found.index + found[0].length - 1)
  const result = code.slice(params.past, code.indexOf('{', params.past)).trim()
  const returns = /->\s*(?:@\w+(?:\([^)]*\))?\s*)*([\w<>,\s]+)$/.exec(result)
  const start = Math.max(code.lastIndexOf('}', found.index), code.lastIndexOf(';', found.index))
  return {
    params: params.body,
    returns: returns?.[1].trim(),
    head: code.slice(start + 1, found.index),
  }
}

/** The members' text of struct `name` in `code`, none where it declares no such struct. */
function structBody(code: string, name: string) {
  const found = new RegExp(`\\bstruct\\s+${name}\\s*\\{`).exec(code)
  return found ? balanced(code, found.index + found[0].length - 1).body : ''
}

/** The inter-stage variables vertex entry point `entry` hands on: the locations of its result, and one
 *  more for each four clip distances it writes. */
export function vertexOutputs(code: string, entry: string) {
  const returns = signature(code, entry)?.returns
  if (!returns) return 0
  const members = structBody(code, returns)
  const clip = /@builtin\(\s*clip_distances\s*\)\s*\w+\s*:\s*array<\s*f32\s*,\s*(\d+)u?\s*>/.exec(
    members,
  )
  return count(members, /@location\(/g) + (clip ? ceilDiv(Number(clip[1]), 4) : 0)
}

/** The fragment stage's built-in inputs each of which takes the place of an inter-stage variable. */
const COUNTED_BUILTINS =
  /@builtin\(\s*(?:front_facing|sample_index|sample_mask|primitive_index)\s*\)/g

/** The inter-stage variables fragment entry point `entry` takes: the locations of its parameters and of
 *  the structures they are, and the built-ins that count as one (`COUNTED_BUILTINS`). */
export function fragmentInputs(code: string, entry: string) {
  const params = signature(code, entry)?.params
  if (params === undefined) return 0
  const structs = Array.from(params.matchAll(/:\s*(\w+)/g), (m) => structBody(code, m[1]))
  const read = [params, ...structs].join(',')
  return count(read, /@location\(/g) + count(read, COUNTED_BUILTINS)
}

/** The value of a workgroup size's `expression`: a literal, or a constant or override the text sets to
 *  one (`constants` overriding); none where the text computes it. */
function valueOf(code: string, expression: string, constants: Record<string, number>) {
  const literal = /^(\d+)[ui]?$/.exec(expression)
  if (literal) return Number(literal[1])
  if (!/^\w+$/.test(expression)) return undefined
  if (expression in constants) return constants[expression]
  const set = new RegExp(
    `\\b(?:const|override)\\s+${expression}\\s*(?::\\s*\\w+)?\\s*=\\s*(\\d+)[ui]?\\s*;`,
  ).exec(code)
  return set ? Number(set[1]) : undefined
}

/** The workgroup size of compute entry point `entry`, x, y and z (1 where the text names none, none
 *  where it computes one), the pipeline's `constants` setting its overrides; none without one. */
export function workgroupSize(code: string, entry: string, constants: Record<string, number> = {}) {
  const head = signature(code, entry)?.head
  const size = head && /@workgroup_size\(([^)]*)\)/.exec(head)
  if (!size) return undefined
  const args = size[1]
    .split(',')
    .map((arg) => arg.trim())
    .filter(Boolean)
  return [0, 1, 2].map((k) => (k < args.length ? valueOf(code, args[k], constants) : 1))
}
