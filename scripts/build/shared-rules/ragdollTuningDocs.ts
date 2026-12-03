// The meaning of each value of a ragdoll's tuning and of its staging
// (`../generate-shared-rules.ts`): the documentation of each group of `RAGDOLL_TUNING`
// (`packages/sdk-core/src/physics/ragdoll/ragdollTuning.ts`) and of `RAGDOLL_STAGING`
// (`ragdollStaging.ts` beside it) and of each of their values, printed into the LLM kit
// (`packages/sdk-core/src/llm/ragdollTuningDocs.ts`), so the schema an editor reads its panels
// from (`RAGDOLL_SCHEMA.tuning`, `RAGDOLL_SCHEMA.staging`) says what the tables say. A value
// written under its neighbour's documentation — one sentence for two, as a hip's fold and a
// knee's — takes that one.
import ts from 'typescript'
import { docOf, moduleOf } from './source.ts'
import { header } from './statements.ts'

/** A table documented: the module it is written in and the name of its constant. */
interface Table {
  readonly path: string
  readonly name: string
}
const TUNING: Table = {
  path: 'packages/sdk-core/src/physics/ragdoll/ragdollTuning.ts',
  name: 'RAGDOLL_TUNING',
}
const STAGING: Table = {
  path: 'packages/sdk-core/src/physics/ragdoll/ragdollStaging.ts',
  name: 'RAGDOLL_STAGING',
}

/** The object literal of `table`, through the `as const` and `satisfies` about it. */
function tableOf({ path, name }: Table) {
  for (const statement of moduleOf(path).statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const item of statement.declarationList.declarations) {
      if (item.name.getText() !== name || !item.initializer) continue
      let table: ts.Expression = item.initializer
      while (ts.isAsExpression(table) || ts.isSatisfiesExpression(table)) table = table.expression
      if (ts.isObjectLiteralExpression(table)) return table
    }
  }
  throw new Error(`${path}: no ${name} table`)
}

/** `node`'s documentation, its lines joined into one. */
const docText = (node: ts.Node) => docOf(node).join(' ').replace(/\s+/g, ' ').trim()

/** Each group's documentation and each value's in `table`, by `group` and `group.name`, in its
 *  order, as the lines of an object literal; a value with none of its own takes the one before it
 *  in its group, the first none. */
function docsOf(table: Table) {
  const rows: (readonly [string, string])[] = []
  for (const group of tableOf(table).properties) {
    if (!ts.isPropertyAssignment(group) || !ts.isObjectLiteralExpression(group.initializer))
      continue
    const name = group.name.getText()
    rows.push([name, docText(group)])
    let doc = ''
    for (const value of group.initializer.properties) {
      if (!ts.isPropertyAssignment(value)) continue
      doc = docText(value) || doc
      if (!doc)
        throw new Error(`${table.path}: ${name}.${value.name.getText()} says nothing of itself`)
      rows.push([`${name}.${value.name.getText()}`, doc])
    }
  }
  return rows.map(([key, text]) => `  ${JSON.stringify(key)}: ${JSON.stringify(text)},`).join('\n')
}

/** The module of the meanings, `packages/sdk-core/src/llm/ragdollTuningDocs.ts`. */
export function ragdollTuningDocsTs() {
  return `${header([TUNING.path, STAGING.path], '//')}

/** The documentation of each group of \`RAGDOLL_TUNING\` and of each of its values, by
 *  \`group\` and \`group.name\`: what \`RAGDOLL_SCHEMA.tuning\` publishes as their meaning. */
export const RAGDOLL_TUNING_DOCS: Readonly<Record<string, string>> = {
${docsOf(TUNING)}
}

/** The documentation of each group of \`RAGDOLL_STAGING\` and of each of its values, by
 *  \`group\` and \`group.name\`: what \`RAGDOLL_SCHEMA.staging\` publishes as their meaning. */
export const RAGDOLL_STAGING_DOCS: Readonly<Record<string, string>> = {
${docsOf(STAGING)}
}
`
}
