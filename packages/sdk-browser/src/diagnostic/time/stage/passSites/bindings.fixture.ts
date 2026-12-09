// What a name and a call are worth, as the pass-site scan follows them (`../passSites.fixture.ts`):
// a constant's value, a variable's values (each element of what a `for…of`, a callback or a
// generator walks, each key and value of an `Object.entries` walk), a parameter's (its function then
// a helper), a destructured element's, what a function returns — a helper's text read at its call
// with what the call gives its parameters —, the array a callback makes. What they lead to is read with `values.fixture.ts`,
// which follows each name and call here: the two recurse.
import ts from 'typescript'
import { functionOf, ownExpressions, returnedExpressions, type Tree } from './program.fixture.ts'
import { declarationOf, resolved } from './scope.fixture.ts'
import { calledOn } from './callers.fixture.ts'
import { filled, holesOf, holeText, once, unknown, type Value } from './value.fixture.ts'
import { holeValues, keysOf, member, valueOf } from './values.fixture.ts'
import { appendAll } from '../../../../../../math/src/sequence/lists.ts'

/** The array methods whose callback's first parameter is each element. */
const WALKS = new Set(['forEach', 'map', 'flatMap', 'filter', 'some', 'every', 'find'])

/** The operators that give a variable a value. */
const ASSIGNMENTS = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
])

/** The values the function `fn` returns, read once. */
const returnsOf = (tree: Tree, fn: ts.SignatureDeclaration, depth: number) =>
  once(tree.values, fn, [unknown('a function that returns its own call')], () =>
    returnedBy(tree, fn, depth),
  )

/** What the body of `fn` returns. */
function returnedBy(tree: Tree, fn: ts.SignatureDeclaration, depth: number): Value[] {
  const body = (fn as ts.FunctionLikeDeclaration).body
  if (!body) return [unknown('a function with no body')]
  if (!ts.isBlock(body)) return valueOf(tree, body, depth)
  const out = returnedExpressions(body).flatMap((expr) => valueOf(tree, expr, depth))
  return out.length ? out : [unknown('a function that returns nothing')]
}

/** What the call `call` of `fn` returns: each text `fn` returns with the parameters of `fn` it waits
 *  on given what the call gives them (its argument, else the parameter's default), so a helper
 *  that writes a label of its parameter (`label('colour raster')`) is read at its call alone. */
function returnedAt(
  tree: Tree,
  fn: ts.SignatureDeclaration,
  call: ts.CallExpression,
  depth: number,
) {
  return returnsOf(tree, fn, depth).flatMap((v) => {
    if (v.kind !== 'text') return [v]
    let out: Value[] = [v]
    for (const hole of holesOf(v)) {
      const at = fn.parameters.indexOf(hole.param)
      const given =
        at < 0 || hole.param.dotDotDotToken
          ? undefined
          : (call.arguments[at] ?? hole.param.initializer)
      if (!given) continue
      const values = holeValues(tree, hole, valueOf(tree, given, depth))
      out = out.flatMap((one) => (one.kind === 'text' ? filled(one, hole, values) : [one]))
    }
    return out
  })
}

/** What a call is worth: what its function returns, where the callee is one of the tree's. */
export function callValue(tree: Tree, call: ts.CallExpression, depth: number): Value[] {
  const callee = call.expression
  const inner = ts.isParenthesizedExpression(callee) ? callee.expression : undefined
  const fn = ts.isIdentifier(callee)
    ? functionOf(resolved(tree, callee))
    : inner && (ts.isArrowFunction(inner) || ts.isFunctionExpression(inner))
      ? inner
      : undefined
  if (fn) return returnedAt(tree, fn, call, depth)
  const made = madeElements(tree, call, depth)
  if (made) return [made]
  const methods = ts.isPropertyAccessExpression(callee) ? tree.methods.get(callee.name.text) : []
  const known = (methods ?? [])
    .filter((one) => calledOn(tree, one, call) === 'yes')
    .flatMap((one) =>
      returnedAt(tree, one, call, depth).filter((v) => v.kind === 'text' || v.kind === 'literal'),
    )
  return known.length ? known : [unknown(`the call ${callee.getText()}()`)]
}

/** The array `call` makes with a callback (`Array.from(n, fn)`, `list.map(fn)`): what it returns. */
function madeElements(tree: Tree, call: ts.CallExpression, depth: number): Value | undefined {
  const callee = call.expression
  if (!ts.isPropertyAccessExpression(callee)) return undefined
  const name = callee.name.text
  const from = name === 'from' && callee.expression.getText() === 'Array'
  const callback = from ? call.arguments[1] : name === 'map' ? call.arguments[0] : undefined
  const fn = callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
  return fn ? { kind: 'elements', values: returnsOf(tree, callback, depth) } : undefined
}

/** What the parameter `param` is worth: each element of the array a walk's callback is called
 *  over, else the parameter itself (its function a helper). */
function parameterValue(tree: Tree, param: ts.ParameterDeclaration, depth: number): Value[] {
  const fn = param.parent
  const walk = fn.parent
  const callback =
    ts.isCallExpression(walk) &&
    walk.arguments.includes(fn as ts.Expression) &&
    ts.isPropertyAccessExpression(walk.expression) &&
    WALKS.has(walk.expression.name.text)
  if (!callback) return [holeText({ param, path: [] })]
  if (fn.parameters.indexOf(param) > 0) return [unknown('an index')]
  return member(
    tree,
    valueOf(tree, (walk.expression as ts.PropertyAccessExpression).expression, depth),
    '*',
    depth,
  )
}

/** The values `decl`, a variable, is given after its declaration, in its function. */
function assignedValues(tree: Tree, decl: ts.VariableDeclaration, depth: number): Value[] {
  let scope: ts.Node = decl
  while (!ts.isFunctionLike(scope) && !ts.isSourceFile(scope)) scope = scope.parent
  const out: Value[] = []
  const visit = (node: ts.Node) => {
    const assigned =
      ts.isBinaryExpression(node) &&
      ASSIGNMENTS.has(node.operatorToken.kind) &&
      ts.isIdentifier(node.left) &&
      node.left.text === decl.name.getText()
    if (assigned && declarationOf(node.left as ts.Identifier) === decl)
      appendAll(out, valueOf(tree, (node as ts.BinaryExpression).right, depth))
    ts.forEachChild(node, visit)
  }
  visit(scope)
  return out
}

/** Each element a `for…of` walks over `expr`: what a generator it calls yields, else its elements. */
function walked(tree: Tree, expr: ts.Expression, depth: number): Value[] {
  const callee =
    ts.isCallExpression(expr) && ts.isIdentifier(expr.expression) ? expr.expression : undefined
  const fn = callee && (functionOf(resolved(tree, callee)) as ts.FunctionLikeDeclaration)
  if (!fn?.asteriskToken) return member(tree, valueOf(tree, expr, depth), '*', depth)
  const yielded = fn.body
    ? ownExpressions(fn.body, (node) =>
        ts.isYieldExpression(node) && !node.asteriskToken ? node.expression : undefined,
      )
    : []
  return yielded.flatMap((one) => valueOf(tree, one, depth))
}

/** What the `for…of` that declares `decl` walks, if one does. */
function forOfWalk(decl: ts.Node): ts.Expression | undefined {
  const loop = ts.isVariableDeclaration(decl) ? decl.parent.parent : undefined
  return loop && ts.isForOfStatement(loop) ? loop.expression : undefined
}

/** The object `X` of a `for (const [key, value] of Object.entries(X))` that declares `decl`, if it
 *  is one. */
function objectEntriesOf(decl: ts.Node): ts.Expression | undefined {
  const walk = forOfWalk(decl)
  return walk &&
    ts.isCallExpression(walk) &&
    walk.arguments.length === 1 &&
    walk.expression.getText() === 'Object.entries'
    ? walk.arguments[0]
    : undefined
}

/** The array `X` of a `for (const [at, one] of X.entries())` that declares `decl`, if it is one. */
function entriesOf(decl: ts.Node): ts.Expression | undefined {
  const walk = forOfWalk(decl)
  const entries =
    walk &&
    ts.isCallExpression(walk) &&
    !walk.arguments.length &&
    ts.isPropertyAccessExpression(walk.expression)
  return entries && (walk.expression as ts.PropertyAccessExpression).name.text === 'entries'
    ? (walk.expression as ts.PropertyAccessExpression).expression
    : undefined
}

/** What a variable is worth: each element of what a `for…of` walks; a constant's value; a variable's
 *  first value and those it is given later, those the scan knows where it knows one (a value made
 *  once and kept: `let held = map.get(key); if (!held) map.set(key, (held = { … }))`). */
function variableValue(tree: Tree, decl: ts.VariableDeclaration, depth: number): Value[] {
  const loop = decl.parent.parent
  if (ts.isForOfStatement(loop)) return walked(tree, loop.expression, depth)
  const given = decl.initializer ? valueOf(tree, decl.initializer, depth) : []
  const constant = (decl.parent.flags & ts.NodeFlags.Const) !== 0
  const all = constant ? given : [...given, ...assignedValues(tree, decl, depth)]
  const known = all.filter((v) => v.kind === 'text' || v.kind === 'literal')
  if (!constant && known.length) return known
  return all.length ? all : [unknown('a variable with no value')]
}

/** What the declaration `decl` gives: a variable's value (each element of what a `for…of` walks),
 *  a parameter's, a destructured element's. */
function declarationValue(tree: Tree, decl: ts.Node, depth: number): Value[] {
  if (ts.isVariableDeclaration(decl)) return variableValue(tree, decl, depth)
  if (ts.isParameter(decl)) return parameterValue(tree, decl, depth)
  if (ts.isBindingElement(decl) && !decl.dotDotDotToken) {
    const pattern = decl.parent
    const key = ts.isObjectBindingPattern(pattern)
      ? (decl.propertyName ?? decl.name).getText()
      : pattern.elements.indexOf(decl)
    const entries = entriesOf(pattern.parent)
    if (entries) return key === 1 ? walked(tree, entries, depth) : [unknown('an index')]
    const object = objectEntriesOf(pattern.parent)
    if (object && key === 0) return keysOf(tree, valueOf(tree, object, depth))
    if (object) return member(tree, valueOf(tree, object, depth), '*', depth)
    return member(tree, declarationValue(tree, pattern.parent, depth), key, depth)
  }
  return [unknown(`a ${ts.SyntaxKind[decl.kind]}`)]
}

/** What the identifier `id` is worth, its declaration read once. */
export function identifierValue(tree: Tree, id: ts.Identifier, depth: number): Value[] {
  const decl = resolved(tree, id)
  if (!decl) return [unknown(`${id.text}, declared nowhere the scan reads`)]
  return once(tree.values, decl, [unknown(`${id.text}, defined by itself`)], () =>
    declarationValue(tree, decl, depth + 1),
  )
}
