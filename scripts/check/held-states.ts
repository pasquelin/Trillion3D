// The module states an expression of an engine source reaches, read through the compiler for
// `check:held` (`check-held.ts`): the module variable an identifier names, through an import too; a
// part of one, read through a property, an element or a table's `get`; a `const` local made of one;
// and the locals of a factory a module's top calls, which live as long as the page.
import ts from 'typescript'

/** The declaration `node` names, through an import too. */
export function declarationOf(checker: ts.TypeChecker, node: ts.Node) {
  const symbol = checker.getSymbolAtLocation(node)
  const named =
    symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  return named?.valueDeclaration
}

/** The module-level variable `node` names, through an import too: its declaration, if a top-level
 *  `let` or `const` of an engine source. */
function moduleVariable(checker: ts.TypeChecker, node: ts.Node) {
  const declaration = declarationOf(checker, node)
  if (!declaration || !ts.isVariableDeclaration(declaration)) return undefined
  const statement = declaration.parent.parent
  if (!ts.isVariableStatement(statement) || !ts.isSourceFile(statement.parent)) return undefined
  return declaration
}

/** The expression `node` is a part of: the identifier under its property and element reads. */
export function rootOf(node: ts.Expression): ts.Expression {
  while (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    node = node.expression
  return node
}

/** The reads of a table's or a list's part. */
const PART_READS = new Set(['get', 'at'])

/** `node` under the casts and parentheses that wrap it. */
export function skipCasts(node: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node)
  )
    node = node.expression
  return node
}

/** The type of `node`'s value past `undefined`, and its name: `Map`, `WeakMap`, a class's. */
export function valueType(checker: ts.TypeChecker, node: ts.Node) {
  const type = checker.getNonNullableType(checker.getTypeAtLocation(node))
  return { type, name: type.getSymbol()?.getName() }
}

/** The module states an identifier names: a module variable, or the module states a factory's
 *  local was made for (`madeStates`). */
export type Owners = (identifier: ts.Identifier) => ts.VariableDeclaration[]

/** The module variable `identifier` names, alone: a module state. */
export const moduleOwners = (checker: ts.TypeChecker, identifier: ts.Identifier) => {
  const module = moduleVariable(checker, identifier)
  return module ? [module] : []
}

/** What a factory called at a module's top keeps in its own scope, by its local: the factory, and
 *  the module states its calls there made — what the closures it returns write in it lives as long
 *  as the page, as a module state does. */
export type Made = Map<
  ts.VariableDeclaration,
  { factory: ts.Node; owners: ts.VariableDeclaration[] }
>

/** The function `callee` names, through an import too, if its body is at hand. */
function factoryOf(checker: ts.TypeChecker, callee: ts.Expression) {
  const declaration = declarationOf(checker, callee)
  if (declaration && ts.isFunctionDeclaration(declaration)) return declaration
  const made = declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
  return made && (ts.isArrowFunction(made) || ts.isFunctionExpression(made)) ? made : undefined
}

/** The locals of each factory a module's top calls (`const reader = contextReader(rules)`). */
export function madeStates(checker: ts.TypeChecker, files: readonly ts.SourceFile[]): Made {
  const made: Made = new Map()
  for (const statement of files.flatMap((file) => file.statements)) {
    if (!ts.isVariableStatement(statement)) continue
    for (const owner of statement.declarationList.declarations) {
      const call = owner.initializer && skipCasts(owner.initializer)
      const factory = call && ts.isCallExpression(call) && factoryOf(checker, call.expression)
      if (!factory || !factory.body || !ts.isBlock(factory.body)) continue
      for (const local of factory.body.statements)
        if (ts.isVariableStatement(local))
          for (const declaration of local.declarationList.declarations) {
            const entry = made.get(declaration) ?? { factory, owners: [] }
            entry.owners.push(owner)
            made.set(declaration, entry)
          }
    }
  }
  return made
}

/** The module variables `node` reaches: the one it names, else what the local `const` it names
 *  was made of — a module variable, a part of one (`const input = inputs.point`), either of two
 *  (`a ? x : y`, `x ?? y`) —, so a write through the local is a write to them. */
export function moduleRoots(
  checker: ts.TypeChecker,
  node: ts.Expression,
  depth = 0,
  owners: Owners = (identifier) => moduleOwners(checker, identifier),
): ts.VariableDeclaration[] {
  if (depth > 4) return []
  node = skipCasts(node)
  if (ts.isConditionalExpression(node))
    return [node.whenTrue, node.whenFalse].flatMap((side) =>
      moduleRoots(checker, side, depth, owners),
    )
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  )
    return [node.left, node.right].flatMap((side) => moduleRoots(checker, side, depth, owners))
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    return moduleRoots(checker, rootOf(node), depth, owners)
  // What a table or a list holds, read from it (`map.get(key)`, `list.at(i)`): a part of it — never
  // of a `WeakMap`, whose values live by their key.
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    PART_READS.has(node.expression.name.text) &&
    valueType(checker, node.expression.expression).name !== 'WeakMap'
  )
    return moduleRoots(checker, node.expression.expression, depth, owners)
  if (!ts.isIdentifier(node)) return []
  const states = owners(node)
  if (states.length) return states
  const local = checker.getSymbolAtLocation(node)?.valueDeclaration
  const aliases =
    local &&
    ts.isVariableDeclaration(local) &&
    local.initializer &&
    ts.isVariableDeclarationList(local.parent) &&
    local.parent.flags & ts.NodeFlags.Const
  return aliases ? moduleRoots(checker, local.initializer!, depth + 1, owners) : []
}
