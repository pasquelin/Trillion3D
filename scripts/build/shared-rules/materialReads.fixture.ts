// What a material of a kind reads by the published table (`MATERIAL_READS`), said as facts the
// tests of the table hold (`materialReads.test.ts`, `materialReadsGraph.test.ts`).
import assert from 'node:assert/strict'
import { MATERIAL_READS } from '../../../packages/sdk-core/src/llm/materialReads.ts'

const { kinds, graph } = MATERIAL_READS

/** Whether a material of `kind` reads `name`, a field or a map, with the shading model `model`, the
 *  blend `blend` and, where `worn`, a graph: its row, less what the model and the blend leave unread
 *  together (`joint`) or each apart, less what a worn graph leaves unread or, without a graph, the
 *  settings only a graph reads. */
export function reads(kind: string, name: string, model = '', blend = 'opaque', worn = false) {
  const own = kinds[kind]!
  const left = own.joint?.[model]?.[blend] ?? [
    ...(own.shadingModels?.[model] ?? []),
    ...(own.blends?.[blend] ?? []),
  ]
  return (
    (own.parameters.includes(name) || own.maps.includes(name)) &&
    !left.includes(name) &&
    (worn ? !own.graph?.includes(name) : !(name in graph.settings))
  )
}

/** The facts `[kind, reads, leaves, model?, blend?, worn?]` said as `reads` says them. */
export function holds(facts: readonly [string, string[], string[], string?, string?, boolean?][]) {
  for (const [kind, read, unread, model, blend, worn] of facts)
    assertSaid(
      `${kind}(${model ?? ''}, ${blend ?? 'opaque'}${worn ? ', worn' : ''})`,
      [read, unread],
      (name) => reads(kind, name, model, blend, worn),
    )
}

/** That `labelled` reads each name of `read` and leaves each of `unread`, as `reading` says, every
 *  fact said by its label so a failure names the material it fails. */
export function assertSaid(
  labelled: string,
  [read, unread]: readonly [string[], string[]],
  reading: (name: string) => boolean,
) {
  const said = (names: string[]) =>
    names.map((name) => `${labelled} ${reading(name) ? 'reads' : 'leaves'} ${name}`)
  assert.deepEqual(
    said(read),
    read.map((name) => `${labelled} reads ${name}`),
  )
  assert.deepEqual(
    said(unread),
    unread.map((name) => `${labelled} leaves ${name}`),
  )
}
