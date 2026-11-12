// Where each rule is written and why one is left unpublished, read off the same program as the
// pairings (`rule-pairings.ts`): each table a module names as a reading the kit's makers tell
// the rule objects apart by, the reasons a table gives for the rules no schema publishes (its
// `@unpublished` tags), where a published type's member is declared, the options interface
// written beside each table, and the properties of the renamed tables.
import { join } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { unpublishedOf } from './rule-comments.ts'
import {
  bare,
  checker,
  DECLARED,
  entries,
  exposed,
  holderOf,
  namedEntry,
  program,
  rel,
  tables,
  type Reading,
} from './rule-pairings.ts'

/** Whether `node` names a constant of a module's top level (a table), never a parameter nor a
 *  local value. */
function namesConstant(node: ts.Expression): boolean {
  let symbol = checker.getSymbolAtLocation(node)
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  const declaration = symbol?.declarations?.[0]
  return (
    !!declaration &&
    ts.isVariableDeclaration(declaration) &&
    ts.isSourceFile(declaration.parent.parent.parent)
  )
}

/** The properties of renamed tables — objects that are a whole constant's value in the tables'
 *  files, whose every property names a table's entry
 *  (`maxLoadingCells: WORLD_STREAMING_RULES.worldStreamingMaxLoadingCells`) —, each with the entry
 *  it names; never an object of values read from the settings. */
function renamed(): Map<ts.PropertyAssignment, string> {
  const found = new Map<ts.PropertyAssignment, string>()
  const names = (property: ts.ObjectLiteralElementLike) =>
    ts.isPropertyAssignment(property) &&
    ts.isPropertyAccessExpression(bare(property.initializer)) &&
    namesConstant((bare(property.initializer) as ts.PropertyAccessExpression).expression)
      ? namedEntry(property.initializer)
      : null
  for (const file of new Set(tables.map((table) => table.file))) {
    const visit = (node: ts.Node) => {
      if (ts.isObjectLiteralExpression(node) && node.properties.length) {
        const named = node.properties.map(names)
        const table = entries.has(`${file}:${node.properties[0]!.getStart()}`)
        if (named.every(Boolean) && !table && holderOf(node)?.kind === 'constant')
          node.properties.forEach((p, i) => found.set(p as ts.PropertyAssignment, named[i]!))
      }
      ts.forEachChild(node, visit)
    }
    visit(program.getSourceFile(join(REPOSITORY_ROOT, file))!)
  }
  return found
}

export const renames = renamed()

/** Each table a module's top level names, as a reading, by `file#name`: what the rule objects the
 *  kit's makers hold are told apart by. */
export const tableReadings = new Map<string, Reading>()
for (const table of tables) {
  const name = table.name
  const top = table.source.statements.some(
    (statement) =>
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some(
        (one) => ts.isIdentifier(one.name) && one.name.text === name,
      ),
  )
  if (!name || !top) continue
  if (!table.exported) exposed.set(table.file, (exposed.get(table.file) ?? new Set()).add(name))
  tableReadings.set(`${table.file}#${name}`, { kind: 'constant', file: table.file, name })
}

/** The reasons each table gives for the rules no schema of the kit publishes, by `file#name`: its
 *  `@unpublished` tags (`unpublishedOf`), each naming its fields, or all of them. */
export const unpublishedReasons = new Map<string, { fields: string[] | null; reason: string }[]>()
for (const table of tables) {
  const source = table.name ? program.getSourceFile(join(REPOSITORY_ROOT, table.file)) : undefined
  for (const statement of source?.statements ?? []) {
    if (!ts.isVariableStatement(statement)) continue
    const declaration = statement.declarationList.declarations.find(
      (one) => ts.isIdentifier(one.name) && one.name.text === table.name,
    )
    if (!declaration) continue
    const tags = ts
      .getJSDocTags(declaration)
      .filter(({ tagName }) => tagName.text === 'unpublished')
    if (tags.length)
      unpublishedReasons.set(
        `${table.file}#${table.name}`,
        tags.map((tag) => unpublishedOf(ts.getTextOfJSDocComment(tag.comment) ?? '')),
      )
  }
}

/** Where the member `path` of the published type `type` is declared — `budget`, then `bodies` for a
 *  member of a set of named numbers —, as `file:line`; none where no declaration of its own writes
 *  it, as a member a table's entry gives (the mirror, never a source). */
export function declarationOf(type: string, path: readonly string[]): string | null {
  const source = program.getSourceFile(join(REPOSITORY_ROOT, DECLARED[type]!))!
  let named: ts.Node | undefined
  const visit = (node: ts.Node) => {
    const declares =
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    if (declares && node.name?.text === type) named = node.name
    else if (!named) ts.forEachChild(node, visit)
  }
  visit(source)
  let held = named && checker.getTypeAtLocation(named)
  let symbol: ts.Symbol | undefined
  for (const key of path) {
    symbol = held && checker.getPropertyOfType(checker.getNonNullableType(held), key)
    held = symbol && checker.getTypeOfSymbol(symbol)
  }
  const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0]
  if (!declaration) return null
  const file = rel(declaration.getSourceFile().fileName)
  if (entries.has(`${file}:${declaration.getStart()}`)) return null
  const { line } = declaration.getSourceFile().getLineAndCharacterOfPosition(declaration.getStart())
  return `${file}:${line + 1}`
}

/** The options interface written beside each table — the one interface of the table's own file
 *  whose own optional members name every field of the table (`StreamingSourceShape` beside
 *  `STREAMING_SHAPE_RULES`, `SceneHeightFog` beside `HEIGHT_FOG_RULES`) —, by entry, each its
 *  member, where it is declared and its comment on one line: the source of a rule neither a meaning
 *  nor a field the kit publishes describes, and a mirror of the rule's meaning where it has one. */
export const besideTables = new Map<
  string,
  { at: string; description: string; node: ts.PropertySignature; source: ts.SourceFile }
>()
for (const table of tables) {
  const rules = table.entries.flatMap((entry) => (entry.kind === 'rule' ? [entry] : []))
  const source = program.getSourceFile(join(REPOSITORY_ROOT, table.file))
  if (!rules.length || !source || rules.length !== table.entries.length) continue
  const covering = source.statements.filter(
    (one): one is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(one) &&
      rules.every(({ key }) =>
        one.members.some(
          (member) =>
            ts.isPropertySignature(member) &&
            !!member.questionToken &&
            member.name.getText() === key,
        ),
      ),
  )
  if (covering.length !== 1) continue
  for (const member of covering[0]!.members) {
    const entry = rules.find(({ key }) => member.name?.getText() === key)
    const symbol = entry && member.name && checker.getSymbolAtLocation(member.name)
    if (!symbol || !ts.isPropertySignature(member)) continue
    const { line } = source.getLineAndCharacterOfPosition(member.getStart())
    besideTables.set(`${table.file}:${entry.node.getStart(table.source)}`, {
      at: `${table.file}:${line + 1}`,
      node: member,
      source,
      description: ts
        .displayPartsToString(symbol.getDocumentationComment(checker))
        .replace(/\s+/g, ' ')
        .trim(),
    })
  }
}
