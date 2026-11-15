import { posix } from 'node:path'
import ts from 'typescript'

/** One value import of a module: the names it reads, or `'*'` for the whole module (a namespace,
 *  side-effect or dynamic import). Type-only imports are left out: they run no code. */
interface ValueImport {
  specifier: string
  names: readonly string[] | '*'
}

/** What a module imports and exports, read from its syntax alone. */
export interface ImportFacts {
  imports: ValueImport[]
  /** `export { name as alias } from`, and `export * as alias from` with `name` `'*'`. */
  reExports: { specifier: string; name: string; alias: string }[]
  /** `export * from`. */
  stars: string[]
  /** The names the module declares and exports itself. */
  locals: Set<string>
}

const hasModifier = (node: ts.Node, modifier: ts.SyntaxKind): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some(({ kind }) => kind === modifier)

function declaredNames(node: ts.Statement): string[] {
  if (ts.isVariableStatement(node))
    return node.declarationList.declarations.flatMap(({ name }) =>
      ts.isIdentifier(name) ? [name.text] : [],
    )
  if (hasModifier(node, ts.SyntaxKind.DefaultKeyword)) return ['default']
  const named = node as ts.Statement & { name?: ts.Node }
  return named.name && ts.isIdentifier(named.name) ? [named.name.text] : []
}

function importNames(clause: ts.ImportClause): readonly string[] | '*' | undefined {
  if (clause.isTypeOnly) return undefined
  const bindings = clause.namedBindings
  if (bindings && ts.isNamespaceImport(bindings)) return '*'
  const names = (bindings?.elements ?? [])
    .filter((element) => !element.isTypeOnly)
    .map((element) => (element.propertyName ?? element.name).text)
  if (clause.name) names.push('default')
  return names.length ? names : undefined
}

/** The value imports and the exports of `content`, parsed without a type checker. */
export function importFacts(file: string, content: string): ImportFacts {
  const facts: ImportFacts = { imports: [], reExports: [], stars: [], locals: new Set() }
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, false)
  // Only a file that writes `import(` can hold a dynamic import: the others skip the walk.
  const dynamic = content.includes('import(')
  const visit = (node: ts.Node): void => {
    const reference = referenceOf(node)
    const specifier = reference?.[0] === 'import()' ? literalText(reference[1]) : null
    if (specifier !== null) facts.imports.push({ specifier, names: '*' })
    ts.forEachChild(node, visit)
  }
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const names = statement.importClause ? importNames(statement.importClause) : '*'
      if (names) facts.imports.push({ specifier: statement.moduleSpecifier.text, names })
    } else if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue
      const from = statement.moduleSpecifier
      const clause = statement.exportClause
      if (!from || !ts.isStringLiteral(from)) {
        if (clause && ts.isNamedExports(clause))
          for (const element of clause.elements)
            if (!element.isTypeOnly) facts.locals.add(element.name.text)
      } else if (!clause) facts.stars.push(from.text)
      else if (ts.isNamespaceExport(clause))
        facts.reExports.push({ specifier: from.text, name: '*', alias: clause.name.text })
      else
        for (const element of clause.elements)
          if (!element.isTypeOnly)
            facts.reExports.push({
              specifier: from.text,
              name: (element.propertyName ?? element.name).text,
              alias: element.name.text,
            })
    } else if (ts.isExportAssignment(statement)) facts.locals.add('default')
    else if (hasModifier(statement, ts.SyntaxKind.ExportKeyword))
      for (const name of declaredNames(statement)) facts.locals.add(name)
    if (dynamic) visit(statement)
  }
  return facts
}

/** How a file names a module: an import or a re-export, type-only ones included, an
 *  `import("…")` type or a reference path, which compile against it as surely as a value does
 *  (`static`); `import x = require(…)`; or what loads a file as the program runs — an `import()`
 *  call, a file beside it by `new URL(…, import.meta.url)`, `import.meta.resolve(…)`. */
type ReferenceForm = 'static' | 'require()' | 'import()' | 'new URL()' | 'import.meta.resolve()'

/** A module a file names (`ReferenceForm`), at the line (from 1) it is named on: by its literal,
 *  or `null` where it is no plain string a reader resolves ahead of time — `import(name)`, and
 *  `import.meta.resolve(…)` whatever it is given. */
interface ModuleReference {
  specifier: string | null
  form: ReferenceForm
  line: number
}

const literalText = (node: ts.Node | undefined): string | null =>
  node && ts.isStringLiteralLike(node) ? node.text : null

/** Whether `node` is `import.meta.<name>`. */
const isImportMeta = (node: ts.Node | undefined, name: string) =>
  !!node &&
  ts.isPropertyAccessExpression(node) &&
  ts.isMetaProperty(node.expression) &&
  node.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
  node.name.text === name

/** The form of the reference `node` writes and the node that names its module, if it writes one. */
function referenceOf(node: ts.Node): readonly [ReferenceForm, ts.Node | undefined] | undefined {
  if (
    (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
    node.moduleSpecifier &&
    ts.isStringLiteral(node.moduleSpecifier)
  )
    return ['static', node.moduleSpecifier]
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
    return ['import()', node.arguments[0]]
  if (ts.isCallExpression(node) && isImportMeta(node.expression, 'resolve'))
    return ['import.meta.resolve()', undefined]
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
    return ['require()', node.moduleReference.expression]
  if (ts.isImportTypeNode(node))
    return ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)
      ? ['static', node.argument.literal]
      : undefined
  if (
    ts.isNewExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'URL' &&
    isImportMeta(node.arguments?.[1], 'url')
  )
    return ['new URL()', node.arguments?.[0]]
  return undefined
}

/** Every module `content` names (`ModuleReference`), in the order written, its reference paths
 *  last: the one reading of a file's module graph the gates share (`check-math-layering.ts`,
 *  `check-module-borders.ts`). */
export function moduleReferences(file: string, content: string): ModuleReference[] {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, false)
  const lineAt = (position: number) => source.getLineAndCharacterOfPosition(position).line + 1
  const references: ModuleReference[] = []
  // A reference below the statements writes `import(` or `import.meta`, or stands in an ambient
  // module: a file with none of them names its modules in its statements, which alone are read.
  const nested = /\bimport\s*(?:\(|\.\s*meta)|\bdeclare\s+module\b/.test(content)
  const visit = (node: ts.Node): void => {
    const reference = referenceOf(node)
    if (reference) {
      const [form, named] = reference
      const specifier = literalText(named)
      const at = specifier === null ? node : named!
      references.push({ specifier, form, line: lineAt(at.getStart(source)) })
    }
    if (nested) ts.forEachChild(node, visit)
  }
  for (const node of nested ? [source] : source.statements) visit(node)
  for (const { fileName, pos } of source.referencedFiles)
    references.push({ specifier: fileName, form: 'static', line: lineAt(pos) })
  return references
}

/** The files `specifier` may name from `importer`; the package name is the public facade. */
export function candidates(importer: string, specifier: string): string[] {
  if (specifier === 'trillion3d')
    return ['packages/sdk/index.ts', 'packages/sdk/browser.ts', 'packages/sdk/node.mts']
  if (specifier === 'trillion3d/llm') return ['packages/sdk/llm.ts']
  if (!specifier.startsWith('.')) return []
  const target = posix.normalize(posix.join(posix.dirname(importer), specifier))
  const stem = target.replace(/\.m?ts$/, '')
  return [target, `${stem}.ts`, `${stem}.mts`, `${stem}/index.ts`]
}
