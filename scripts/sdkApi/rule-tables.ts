// The engine's rule tables as their sources write them: every `rulesOf({ … })`
// (`packages/sdk-core/src/contracts/settingRules.ts`) with its entries in the written order — a rule
// under its key (`key: builder('key', …)`, `key: TABLE.key`, `[NAME]: builder(NAME, …)`) or a spread
// of another table —, so a gate holds each table to the order it is written in
// (`rule-tables.test.ts`) and a tool writes each entry's comment from its meaning
// (`rule-meanings.ts`).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT, repositoryFiles } from '../git/repository-files.ts'

/** An entry of a table as written: a rule under its key — `field` the field its builder is given,
 *  `null` where it is another table's entry —, or a spread of another table, by its name. */
export type RuleEntry =
  | {
      readonly kind: 'rule'
      readonly key: string
      readonly field: string | null
      readonly node: ts.ObjectLiteralElementLike
    }
  | { readonly kind: 'spread'; readonly name: string; readonly node: ts.SpreadAssignment }

/** A `rulesOf` call as written: its file, line, the constant that holds it and whether that is
 *  exported, what it takes — an object, a table already made (`rulesOf(TABLE)`) or, refused, a
 *  list —, the object and its entries. */
export interface RuleTable {
  readonly file: string
  readonly source: ts.SourceFile
  readonly line: number
  readonly name: string | null
  readonly exported: boolean
  readonly takes: 'object' | 'table' | 'list'
  readonly object: ts.ObjectLiteralExpression | null
  readonly entries: readonly RuleEntry[]
}

/** An engine source a table may be written in: the packages' code, not a test nor a fixture. */
const isEngineSource = (file: string) =>
  /^packages\/[^/]+\/src\/.*\.ts$/.test(file) && !/\.(test|fixture)\.ts$/.test(file)

/** `expression` without the parentheses and the type assertions around it. */
function bare(expression: ts.Expression): ts.Expression {
  let node = expression
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  )
    node = node.expression
  return node
}

/** The field a constant names, by its name: a string (`const VOXELIZE_EXTRA = 'shapePreservation'`)
 *  or a rule's (`const STENCIL_RULE = integerSetting('customDepthStencilValue', …)`), read in
 *  `sources` and in the modules they import: what a computed key or a builder's first argument
 *  stands for. */
function constantFields(sources: readonly ts.SourceFile[]): Map<string, string> {
  const found = new Map<string, string>()
  const read = new Set(sources.map((source) => source.fileName))
  const all = [...sources]
  for (const source of sources)
    for (const statement of source.statements) {
      const specifier = ts.isImportDeclaration(statement) && statement.moduleSpecifier
      if (!specifier || !ts.isStringLiteral(specifier) || !specifier.text.startsWith('.')) continue
      const file = normalize(join(dirname(source.fileName), specifier.text))
      if (read.has(file) || !existsSync(join(REPOSITORY_ROOT, file))) continue
      read.add(file)
      const text = readFileSync(join(REPOSITORY_ROOT, file), 'utf8')
      all.push(ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true))
    }
  for (const source of all)
    for (const statement of source.statements)
      if (ts.isVariableStatement(statement))
        for (const declaration of statement.declarationList.declarations) {
          const value = declaration.initializer && bare(declaration.initializer)
          if (!ts.isIdentifier(declaration.name) || !value) continue
          const field = ts.isStringLiteralLike(value) ? value.text : fieldOf(value, new Map())
          if (field !== null) found.set(declaration.name.text, field)
        }
  return found
}

/** The field a rule's initializer gives its builder: its first argument, a string or a constant;
 *  inside a rule widened in place (`{ ...builder('x', …), takes }`); none for another table's
 *  entry (`TABLE.x`). */
function fieldOf(initializer: ts.Expression, strings: ReadonlyMap<string, string>): string | null {
  let value = bare(initializer)
  if (ts.isObjectLiteralExpression(value)) {
    const spread = value.properties.find(ts.isSpreadAssignment)
    if (spread) value = bare(spread.expression)
  }
  if (ts.isIdentifier(value)) return strings.get(value.text) ?? null
  if (!ts.isCallExpression(value) || !value.arguments.length) return null
  const first = bare(value.arguments[0]!)
  if (ts.isStringLiteralLike(first)) return first.text
  return ts.isIdentifier(first) ? (strings.get(first.text) ?? null) : null
}

/** The key an entry is written under, a computed key read through the constant it names
 *  (`[NAME]`, `[RULE.field]`). */
function keyOf(name: ts.PropertyName, strings: ReadonlyMap<string, string>): string {
  if (ts.isComputedPropertyName(name)) {
    let value = bare(name.expression)
    if (ts.isStringLiteralLike(value)) return value.text
    if (ts.isPropertyAccessExpression(value) && value.name.text === 'field')
      value = value.expression
    return (ts.isIdentifier(value) && strings.get(value.text)) || `[${name.expression.getText()}]`
  }
  return ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)
    ? name.text
    : name.getText()
}

/** The constant `call` is the whole value of — itself, or what a function made at once or an
 *  arrow returns —, and whether it is exported; none for a table inside another value. */
function ownerOf(call: ts.Node): { name: string | null; exported: boolean } {
  let at: ts.Node = call
  for (;;) {
    const up = at.parent
    if (ts.isParenthesizedExpression(up) || ts.isAsExpression(up) || ts.isSatisfiesExpression(up))
      at = up
    else if (ts.isArrowFunction(up) && up.body === at) at = up
    else if (ts.isCallExpression(up) && up.expression === at && !up.arguments.length) at = up
    else break
  }
  const declaration = at.parent
  if (!ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name))
    return { name: null, exported: false }
  const statement = declaration.parent.parent
  const exported =
    ts.isVariableStatement(statement) &&
    !!statement.modifiers?.some((one) => one.kind === ts.SyntaxKind.ExportKeyword)
  return { name: declaration.name.text, exported }
}

/** The tables `source` writes. */
function tablesIn(source: ts.SourceFile, file: string, strings: ReadonlyMap<string, string>) {
  const tables: RuleTable[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'rulesOf'
    ) {
      const argument = node.arguments[0] && bare(node.arguments[0])
      const object = argument && ts.isObjectLiteralExpression(argument) ? argument : null
      const entries: RuleEntry[] = (object?.properties ?? []).map((property) => {
        if (ts.isSpreadAssignment(property)) {
          const spread = bare(property.expression)
          const callee = ts.isCallExpression(spread) ? spread.expression : spread
          return { kind: 'spread', name: callee.getText(source), node: property }
        }
        const key = property.name ? keyOf(property.name, strings) : property.getText(source)
        const field = ts.isPropertyAssignment(property)
          ? fieldOf(property.initializer, strings)
          : null
        return { kind: 'rule', key, field, node: property }
      })
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
      const takes = object
        ? 'object'
        : argument && ts.isArrayLiteralExpression(argument)
          ? 'list'
          : 'table'
      tables.push({ file, source, line, ...ownerOf(node), takes, object, entries })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return tables
}

/** Every table the engine's sources write, or those of the sources given (`file` and its text). */
export function ruleTables(
  given?: readonly { readonly file: string; readonly text: string }[],
): RuleTable[] {
  const texts =
    given ??
    (repositoryFiles() ?? []).filter(isEngineSource).flatMap((file) => {
      const text = readFileSync(join(REPOSITORY_ROOT, file), 'utf8')
      return text.includes('rulesOf') ? [{ file, text }] : []
    })
  const sources = texts.map(({ file, text }) =>
    ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true),
  )
  const strings = constantFields(sources)
  return sources.flatMap((source, i) => tablesIn(source, texts[i]!.file, strings))
}

/** The table a spread in `from` names: the one its file writes under that name, else the one
 *  constant of that name the tables have. */
function spreadTable(tables: readonly RuleTable[], from: RuleTable, name: string) {
  const named = tables.filter((table) => table.name === name)
  return (
    named.find((table) => table.file === from.file) ?? (named.length === 1 ? named[0] : undefined)
  )
}

/** The keys `table` holds, in the order it writes them: its own, and each spread table's in its
 *  place. A spread no table answers is `...NAME?`. */
export function writtenKeys(
  tables: readonly RuleTable[],
  table: RuleTable,
  seen = new Set<RuleTable>(),
): string[] {
  return table.entries.flatMap((entry) => {
    if (entry.kind === 'rule') return [entry.key]
    const inner = spreadTable(tables, table, entry.name)
    return inner && !seen.has(inner)
      ? writtenKeys(tables, inner, new Set([...seen, table]))
      : [`...${entry.name}?`]
  })
}

/** What keeps `tables` from holding their fields in the written order, one line each: a list
 *  passed to `rulesOf`, a spread no table answers, a key written twice once the spreads are in
 *  place (JavaScript keeps the first place), a whole-number key (JavaScript puts it first), a key
 *  that is not its rule's field. */
export function tableProblems(tables: readonly RuleTable[]): string[] {
  const problems: string[] = []
  for (const table of tables) {
    const where = `${table.file}:${table.line}`
    if (table.takes === 'list') problems.push(`${where}: rulesOf takes a list`)
    if (table.takes !== 'object') continue
    const seen = new Set<string>()
    for (const key of writtenKeys(tables, table)) {
      if (key.startsWith('...')) problems.push(`${where}: ${key} names no table`)
      else if (seen.has(key)) problems.push(`${where}: ${key} is written twice`)
      if (/^\d+$/.test(key)) problems.push(`${where}: ${key} is a whole number`)
      seen.add(key)
    }
    for (const entry of table.entries)
      if (entry.kind === 'rule' && entry.field !== null && entry.field !== entry.key)
        problems.push(`${where}: ${entry.key} holds the rule of ${entry.field}`)
  }
  return problems
}
