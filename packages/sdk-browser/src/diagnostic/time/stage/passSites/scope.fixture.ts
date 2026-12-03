// The declaration a name stands for, as the pass-site scan follows it (`../passSites.fixture.ts`):
// in its scope — a function's parameters, a loop's variables, a block's statements, the names a
// destructuring binds among them — and across the tree's modules, an import followed through the
// re-exports to the module that declares it.
import { posix } from 'node:path'
import ts from 'typescript'
import { MAX_DEPTH, type Tree } from './program.fixture.ts'

/** The node of `name` a binding name declares, `owner` for the name itself. */
function bound(name: ts.BindingName, text: string, owner: ts.Node): ts.Node | undefined {
  if (ts.isIdentifier(name)) return name.text === text ? owner : undefined
  for (const element of name.elements) {
    const found = ts.isBindingElement(element) && bound(element.name, text, element)
    if (found) return found
  }
  return undefined
}

/** The declaration of `name` among `statements`: a variable, a function, a class, an import. */
function declaredAmong(statements: readonly ts.Statement[], name: string): ts.Node | undefined {
  for (const statement of statements) {
    if (ts.isVariableStatement(statement))
      for (const one of statement.declarationList.declarations) {
        const found = bound(one.name, name, one)
        if (found) return found
      }
    const named = ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)
    if (named && statement.name?.text === name) return statement
    const imported = ts.isImportDeclaration(statement) && statement.importClause?.namedBindings
    if (imported && ts.isNamedImports(imported))
      for (const one of imported.elements) if (one.name.text === name) return one
  }
  return undefined
}

/** The declaration of `name` the scope `scope` holds itself. */
function declaredIn(scope: ts.Node, name: string): ts.Node | undefined {
  if (ts.isFunctionLike(scope))
    for (const param of scope.parameters) {
      const found = bound(param.name, name, param)
      if (found) return found
    }
  const loop = ts.isForOfStatement(scope) || ts.isForInStatement(scope) || ts.isForStatement(scope)
  const list = loop ? scope.initializer : undefined
  if (list && ts.isVariableDeclarationList(list))
    for (const one of list.declarations) {
      const found = bound(one.name, name, one)
      if (found) return found
    }
  const block =
    ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isModuleBlock(scope) || ts.isCaseClause(scope)
  return block ? declaredAmong(scope.statements, name) : undefined
}

/** The declaration the identifier `id` stands for, in its scope. */
export function declarationOf(id: ts.Identifier): ts.Node | undefined {
  for (let at: ts.Node | undefined = id.parent; at; at = at.parent) {
    const found = declaredIn(at, id.text)
    if (found) return found
  }
  return undefined
}

/** The path from the tree's root of the module `specifier` names in the source at `path`. */
const modulePath = (path: string, specifier: ts.Expression) =>
  posix.join(posix.dirname(path), (specifier as ts.StringLiteral).text)

/** The declaration `name` exported by the source at `path`, through its re-exports. */
function exported(tree: Tree, path: string, name: string, depth: number): ts.Node | undefined {
  const source = tree.sources.get(path)
  if (!source || depth > MAX_DEPTH) return undefined
  const own = declaredAmong(
    source.statements.filter((one) => !ts.isImportDeclaration(one)),
    name,
  )
  if (own) return own
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier) continue
    const from = modulePath(path, statement.moduleSpecifier)
    const clause = statement.exportClause
    const one =
      clause && ts.isNamedExports(clause) ? clause.elements.find((e) => e.name.text === name) : null
    if (one === undefined) continue
    const found = exported(tree, from, one ? (one.propertyName ?? one.name).text : name, depth + 1)
    if (found) return found
  }
  return undefined
}

/** What the import `specifier` brings: the declaration in its module, followed in the tree. */
function importedDeclaration(tree: Tree, specifier: ts.ImportSpecifier): ts.Node | undefined {
  const from = specifier.parent.parent.parent.moduleSpecifier
  const path = modulePath(specifier.getSourceFile().fileName, from)
  return exported(tree, path, (specifier.propertyName ?? specifier.name).text, 0)
}

/** The declaration `id` stands for, an import followed to its module. */
export function resolved(tree: Tree, id: ts.Identifier): ts.Node | undefined {
  const decl = declarationOf(id)
  return decl && ts.isImportSpecifier(decl) ? importedDeclaration(tree, decl) : decl
}
