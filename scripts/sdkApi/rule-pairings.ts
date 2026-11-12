// Where the LLM kit pairs each rule entry (`rule-tables.ts`) with its meaning, read off the types:
// a call whose first two parameters are `rules` and `meanings` (`ruleProperties`, the sky's
// `ruled`), a `parts` tuple `[RULES, MEANINGS]`, a meanings table typed by its table's keys
// (`Readonly<Record<keyof typeof RULES, string>>`, partial or not), one rule's schema with its description
// (`ruleSchema(rules.x, '…')`, the compiler's schemas); an entry naming another table's entry
// (`intensity: SKY_LIGHT_RULES.intensity`) pairs as that one, and a renamed table — an object of
// the tables' files whose every property names an entry (`WORLD_STREAMING_SETTINGS`) — mirrors
// the entries it names. Where no meaning pairs a rule, the kit may publish it as a field of one
// of its objects (`object-fields.ts`, `OBJECT_DECLARATIONS`), its rule the one that object's maker
// holds the field to (`objectMakers.ts`): that declaration's comment is the rule's sentence, and
// `declarationOf` says where it is written. What is read at run time is said as a reading
// (`rule-meanings.ts` reads it), each constant its module does not export listed so the reader
// can expose it.
import { join, relative } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT, repositoryFiles } from '../git/repository-files.ts'
import { MATERIAL_PARAMETERS, OBJECT_DECLARATIONS } from './object-fields.ts'
import { unpublishedOf } from './rule-comments.ts'
import { ruleTables } from './rule-tables.ts'

const LLM = /^packages\/sdk-core\/src\/llm\/[^/]+\.ts$/
export const rel = (file: string) => relative(REPOSITORY_ROOT, file)
const bare = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)
    ? bare(node.expression)
    : node

/** A value read at run time: a module's constant (exported for the tool where its module
 *  keeps it), called where it is a function, merged where an object spreads several, or one of
 *  its properties. */
export type Reading =
  | { readonly kind: 'constant'; readonly file: string; readonly name: string }
  | { readonly kind: 'call'; readonly of: Reading }
  | { readonly kind: 'merge'; readonly parts: readonly Reading[] }
  | { readonly kind: 'member'; readonly of: Reading; readonly key: string }

/** What a rule entry mirrors: its rule, `field` of the table `table` reads, and its meaning, `key`
 *  of the object `meaning` reads; `published` where the pairing is a schema the kit publishes, not
 *  a meanings table alone. */
interface Mirror {
  readonly table: Reading
  readonly field: string
  readonly meaning: Reading
  readonly key: string
  readonly published: boolean
}

const tables = ruleTables()
/** A declaration a rule's comment is put on: an entry of a table, or — for the rules of a table
 *  made at run time over the keys of an interface (`GradeWords`) — that interface's member;
 *  `table` the table's constant, none for a member. */
interface Target {
  readonly file: string
  readonly source: ts.SourceFile
  readonly node: ts.Node
  readonly field: string
  readonly table: string | null
}

/** Every target, by its file and place: the tables' entries, and the members pairings reach. */
export const entries = new Map<string, Target>()
for (const table of tables)
  for (const entry of table.entries)
    if (entry.kind === 'rule')
      entries.set(`${table.file}:${entry.node.getStart(table.source)}`, {
        file: table.file,
        source: table.source,
        node: entry.node,
        field: entry.key,
        table: table.name,
      })

/** The target of the property `property` declares, a member of an interface entered as it is met. */
function targetOf(property: ts.Symbol): string | null {
  const declaration = property.declarations?.[0]
  if (!declaration) return null
  const file = rel(declaration.getSourceFile().fileName)
  const key = `${file}:${declaration.getStart()}`
  if (
    !entries.has(key) &&
    ts.isPropertySignature(declaration) &&
    ts.isInterfaceDeclaration(declaration.parent)
  )
    entries.set(key, {
      file,
      source: declaration.getSourceFile(),
      node: declaration,
      field: property.name,
      table: null,
    })
  return entries.has(key) ? key : null
}

/** The declarations of the objects the kit publishes, by their type's name: each of
 *  `OBJECT_DECLARATIONS`, and a material's parameters. */
const DECLARED: Readonly<Record<string, string>> = {
  ...OBJECT_DECLARATIONS,
  [MATERIAL_PARAMETERS.name]: MATERIAL_PARAMETERS.file,
}

const program = ts.createProgram(
  [
    ...new Set([
      ...tables.map((table) => table.file),
      ...(repositoryFiles() ?? []).filter((f) => LLM.test(f)),
      ...Object.values(DECLARED),
    ]),
  ]
    .filter((file) => !/\.(test|fixture)\.ts$/.test(file))
    .map((file) => join(REPOSITORY_ROOT, file)),
  {
    allowImportingTsExtensions: true,
    noEmit: true,
    strictNullChecks: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  },
)
const checker = program.getTypeChecker()
/** The top-level constants read at run time that their module does not export, by module. */
export const exposed = new Map<string, Set<string>>()

/** The constant `node` names, as a reading; none for anything else. */
function constantOf(node: ts.Node): Reading | null {
  let symbol = checker.getSymbolAtLocation(node)
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  const declaration = symbol?.declarations?.[0]
  if (!declaration || !ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name))
    return null
  const statement = declaration.parent.parent
  // A local name of a constant (`const shape = HLOD_SHAPE_RULES`) reads what it names.
  if (!ts.isVariableStatement(statement) || !ts.isSourceFile(statement.parent))
    return declaration.initializer ? readingOf(declaration.initializer) : null
  const file = rel(declaration.getSourceFile().fileName)
  if (!statement.modifiers?.some((one) => one.kind === ts.SyntaxKind.ExportKeyword))
    exposed.set(file, (exposed.get(file) ?? new Set()).add(declaration.name.text))
  return { kind: 'constant', file, name: declaration.name.text }
}

/** `expression` as a reading: a constant, a call of one with no argument, an object spreading
 *  readings; none for anything else. */
function readingOf(expression: ts.Expression): Reading | null {
  const node = bare(expression)
  if (ts.isIdentifier(node)) return constantOf(node)
  if (ts.isCallExpression(node) && !node.arguments.length) {
    const of = readingOf(node.expression)
    return of && { kind: 'call', of }
  }
  if (ts.isObjectLiteralExpression(node) && node.properties.every(ts.isSpreadAssignment)) {
    const parts = node.properties.map((part) => readingOf(part.expression))
    return parts.every(Boolean) ? { kind: 'merge', parts: parts as Reading[] } : null
  }
  return null
}

/** The rule entries the table `rules` holds, with what to mirror on each, from one pairing. */
function pair(
  rules: ts.Expression,
  meanings: ts.Expression,
  into: Map<string, Mirror[]>,
  published = true,
) {
  const found = checker
    .getPropertiesOfType(checker.getTypeAtLocation(rules))
    .flatMap((property) => targetOf(property) ?? [])
  if (!found.length) return
  const table = readingOf(rules),
    meaning = readingOf(meanings)
  if (!table || !meaning)
    throw new Error(
      `${rel(rules.getSourceFile().fileName)}: cannot read ${rules.getText()} and ${meanings.getText()}`,
    )
  for (const key of found) {
    const field = entries.get(key)!.field
    into.set(key, [...(into.get(key) ?? []), { table, field, meaning, key: field, published }])
  }
}

/** The object `node` as a reading: the constant whose value it is — itself, made at once,
 *  returned —, or a property of one at any depth (`{ properties: { x: … } }`). */
function holderOf(node: ts.Node): Reading | null {
  let at = node
  const path: string[] = []
  for (;;) {
    const up = at.parent
    if (ts.isParenthesizedExpression(up) || ts.isAsExpression(up) || ts.isSatisfiesExpression(up))
      at = up
    else if (ts.isArrowFunction(up) && up.body === at) at = up
    else if (ts.isCallExpression(up) && up.expression === at && !up.arguments.length) at = up
    else if (ts.isReturnStatement(up) && up.expression === at)
      at =
        ts.findAncestor(up, (one) => ts.isArrowFunction(one) || ts.isFunctionExpression(one)) ?? up
    else if (
      ts.isPropertyAssignment(up) &&
      up.initializer === at &&
      ts.isObjectLiteralExpression(up.parent)
    ) {
      path.unshift(up.name.getText())
      at = up.parent
    } else break
  }
  if (!ts.isVariableDeclaration(at.parent)) return null
  const root = constantOf(at.parent.name)
  return root && path.reduce<Reading>((of, key) => ({ kind: 'member', of, key }), root)
}

/** The rule entry and its description of one rule's schema (`key: ruleSchema(rules.x, '…')`). */
function pairOne(call: ts.CallExpression, into: Map<string, Mirror[]>) {
  const rule = bare(call.arguments[0]!)
  const entry = namedEntry(rule)
  const property = call.parent
  if (!entry || !ts.isPropertyAccessExpression(rule) || !ts.isPropertyAssignment(property)) return
  const table = readingOf(rule.expression),
    schemas = holderOf(property.parent)
  if (!table || !schemas)
    throw new Error(
      `${rel(call.getSourceFile().fileName)}: cannot read ${call.getText().slice(0, 60)}`,
    )
  const meaning: Reading = { kind: 'member', of: schemas, key: property.name.getText() }
  into.set(entry, [
    ...(into.get(entry) ?? []),
    { table, field: rule.name.text, meaning, key: 'description', published: true },
  ])
}

/** The table a meanings table's type is keyed by — `Record<keyof typeof RULES, string>`, read only
 *  or partial —, where it is written so: a meanings table no schema publishes yet pairs by it. */
export function keyedBy(type: ts.TypeNode | undefined): ts.Identifier | null {
  if (!type || !ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return null
  const [first, second] = type.typeArguments ?? []
  const name = type.typeName.text
  if ((name === 'Readonly' || name === 'Partial') && first && !second) return keyedBy(first)
  if (name !== 'Record' || second?.kind !== ts.SyntaxKind.StringKeyword) return null
  const keys =
    ts.isTypeOperatorNode(first!) && first.operator === ts.SyntaxKind.KeyOfKeyword && first.type
  return keys && ts.isTypeQueryNode(keys) && ts.isIdentifier(keys.exprName) ? keys.exprName : null
}

/** Every pairing of a table with its meanings the LLM kit writes. */
function pairings(): Map<string, Mirror[]> {
  const into = new Map<string, Mirror[]>()
  for (const source of program.getSourceFiles()) {
    if (!LLM.test(rel(source.fileName)) || /\.(test|fixture)\.ts$/.test(source.fileName)) continue
    const visit = (node: ts.Node) => {
      const keys = ts.isVariableDeclaration(node) ? keyedBy(node.type) : null
      if (keys && ts.isIdentifier((node as ts.VariableDeclaration).name))
        pair(keys, (node as ts.VariableDeclaration).name as ts.Identifier, into, false)
      if (ts.isCallExpression(node)) {
        const names = checker.getResolvedSignature(node)?.parameters.map((one) => one.name) ?? []
        if (names[0] === 'rules' && names[1] === 'meanings' && node.arguments.length >= 2)
          pair(node.arguments[0]!, node.arguments[1]!, into)
        if (names[0] === 'rule' && names[1] === 'description' && node.arguments.length >= 2)
          pairOne(node, into)
        const parts = node.arguments[names.indexOf('parts')]
        if (parts && ts.isObjectLiteralExpression(bare(parts)))
          for (const part of (bare(parts) as ts.ObjectLiteralExpression).properties)
            if (ts.isPropertyAssignment(part) && ts.isArrayLiteralExpression(part.initializer))
              pair(part.initializer.elements[0]!, part.initializer.elements[1]!, into)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return into
}

/** The rule entry a property's initializer names (`TABLE.field`), if it names one. */
function namedEntry(initializer: ts.Expression): string | null {
  const symbol = checker.getSymbolAtLocation(bare(initializer))
  const declaration = symbol?.declarations?.[0]
  const key =
    declaration && `${rel(declaration.getSourceFile().fileName)}:${declaration.getStart()}`
  return key && entries.has(key) ? key : null
}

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

export const mirrors = pairings()
export const renames = renamed()
// An entry no pairing reaches that names another table's entry (`intensity: SKY_LIGHT_RULES.intensity`)
// mirrors that one.
for (const [key, { node }] of entries)
  if (!mirrors.has(key) && ts.isPropertyAssignment(node)) {
    const named = namedEntry(node.initializer)
    if (named && mirrors.has(named)) mirrors.set(key, mirrors.get(named)!)
  }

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
