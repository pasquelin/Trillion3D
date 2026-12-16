// What an expression is worth, every alternative, as the pass-site scan reads it
// (`../passSites.fixture.ts`): a literal, a template or a `+` chain, a branch or a default, a member
// of an object or array literal (every element when the index is not written out, its spreads
// opened, a property set after it is made), a class's own property (`this.descriptor`). A name and a
// call are followed in `bindings.fixture.ts`, which reads what they lead to here: the two recurse.
import ts from 'typescript'
import { heldValue, joinedPart, MAX_DEPTH, type Tree } from './program.fixture.ts'
import { resolved } from './scope.fixture.ts'
import {
  ABSENT,
  holeText,
  joined,
  loneHole,
  text,
  unknown,
  type Hole,
  type Key,
  type Value,
} from './value.fixture.ts'
import { callValue, identifierValue } from './bindings.fixture.ts'

/** Every element of an array literal (its spreads opened), or every property's value of an object
 *  literal. */
function everyElement(
  tree: Tree,
  node: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression,
  depth: number,
) {
  if (ts.isArrayLiteralExpression(node))
    return node.elements.flatMap((one) =>
      ts.isSpreadElement(one)
        ? member(tree, valueOf(tree, one.expression, depth), '*', depth)
        : valueOf(tree, one, depth),
    )
  return node.properties.flatMap((one) => {
    const held = heldValue(one)
    if (held) return valueOf(tree, held[1], depth)
    return ts.isSpreadAssignment(one)
      ? member(tree, valueOf(tree, one.expression, depth), '*', depth)
      : []
  })
}

/** The variable that holds the object literal `node`: its own, or that of the one call `node` is
 *  handed to alone — a record kept by the function that hands it back (`frameRecord(…)`). */
function holderOf(node: ts.ObjectLiteralExpression) {
  const owner = node.parent
  if (ts.isCallExpression(owner) && owner.arguments.length === 1) return owner.parent
  return owner
}

/** The values given the property `key` of the object literal `node` after it is made, where a
 *  variable holds it (`holderOf`): `held.key = value` (a descriptor kept and relabelled before each
 *  pass). */
function assignedProperty(
  tree: Tree,
  node: ts.ObjectLiteralExpression,
  key: string,
  depth: number,
) {
  const owner = holderOf(node)
  return ts.isVariableDeclaration(owner) ? setOn(tree, owner, key, depth) : []
}

/** The values given the property `key` of the object a name declared by `owner` holds, after it
 *  is made: `held.key = value`. */
function setOn(tree: Tree, owner: ts.Node, key: string, depth: number) {
  return (tree.holders.get(key) ?? []).flatMap((expr) => {
    const set = expr.parent
    const target =
      ts.isBinaryExpression(set) && ts.isPropertyAccessExpression(set.left)
        ? set.left.expression
        : undefined
    return target && ts.isIdentifier(target) && resolved(tree, target) === owner
      ? valueOf(tree, expr, depth)
      : []
  })
}

/** The property `key` of the object the name `expr` was destructured from what a maker returns
 *  (`{ descriptor: HELD } = loadedColourTarget('')`), as `values` say it is made, and each value given
 *  it later through that name (`HELD.label = label`: a descriptor kept and relabelled before each
 *  pass). */
export function heldProperty(
  tree: Tree,
  expr: ts.Expression,
  key: string,
  values: readonly Value[],
): Value[] {
  const decl = ts.isIdentifier(expr) ? resolved(tree, expr) : undefined
  const set = decl && ts.isBindingElement(decl) ? setOn(tree, decl, key, 0) : []
  const made = member(tree, values, key, 0)
  return set.length ? [...made.filter((v) => v.kind !== 'absent'), ...set] : made
}

/** The property `key` of the object literal `node`: the last that gives it, through spreads, and
 *  each value given it later. */
export function propertyOf(
  tree: Tree,
  node: ts.ObjectLiteralExpression,
  key: string,
  depth: number,
): Value[] {
  const made = madeProperty(tree, node, key, depth)
  const assigned = assignedProperty(tree, node, key, depth)
  if (!assigned.length) return made
  return [...made.filter((v) => v.kind !== 'absent'), ...assigned]
}

/** The property `key` of the object literal `node` as it is made. */
function madeProperty(
  tree: Tree,
  node: ts.ObjectLiteralExpression,
  key: string,
  depth: number,
): Value[] {
  let unsure: Value[] | undefined
  for (const one of [...node.properties].reverse()) {
    const held = heldValue(one)
    if (held?.[0] === key) return valueOf(tree, held[1], depth)
    if (!ts.isSpreadAssignment(one)) continue
    const spread = member(tree, valueOf(tree, one.expression, depth), key, depth)
    if (spread.some((v) => v.kind === 'text' || v.kind === 'literal')) return spread
    if (spread.some((v) => v.kind !== 'absent')) unsure ??= spread
  }
  return unsure ?? [ABSENT]
}

/** The member `key` of each of `values`. */
export function member(tree: Tree, values: readonly Value[], key: Key, depth: number): Value[] {
  return values.flatMap((v): Value[] => {
    if (v.kind === 'literal') {
      if (key === '*') return everyElement(tree, v.node, depth + 1)
      if (ts.isArrayLiteralExpression(v.node))
        return typeof key === 'number' && v.node.elements[key]
          ? valueOf(tree, v.node.elements[key]!, depth + 1)
          : [ABSENT]
      return typeof key === 'string' ? propertyOf(tree, v.node, key, depth + 1) : [ABSENT]
    }
    const lone = loneHole(v)
    if (lone?.keys) return [unknown("a member of an object's keys")]
    if (lone) return [holeText({ ...lone, path: [...lone.path, key] })]
    if (v.kind === 'held') return [{ kind: 'held', path: [...v.path, key] }]
    if (v.kind === 'elements')
      return typeof key === 'number' || key === '*' ? [...v.values] : [ABSENT]
    if (v.kind === 'unknown')
      return typeof key === 'string' && key !== '*' ? [{ kind: 'held', path: [key] }] : [v]
    return [ABSENT]
  })
}

/** What `values` give read along the property path `path`. */
export const along = (tree: Tree, values: readonly Value[], path: readonly Key[]) =>
  path.reduce((list, key) => member(tree, list, key, 0), values)

/** The names of the properties of each object of `values`: an object literal's own and those its
 *  spreads give; a parameter's, read at its function's calls (`Hole.keys`). */
export function keysOf(tree: Tree, values: readonly Value[], depth = 0): Value[] {
  return values.flatMap((v): Value[] => {
    const lone = loneHole(v)
    if (lone && !lone.keys) return [holeText({ ...lone, keys: true })]
    if (v.kind !== 'literal' || !ts.isObjectLiteralExpression(v.node) || depth > MAX_DEPTH)
      return [unknown('the keys of an object the scan does not hold')]
    return v.node.properties.flatMap((one) => {
      if (ts.isSpreadAssignment(one))
        return keysOf(tree, valueOf(tree, one.expression, depth + 1), depth + 1)
      const name = one.name
      return name && !ts.isComputedPropertyName(name)
        ? [text(name.getText())]
        : [unknown('a computed key')]
    })
  })
}

/** What the parameter `hole` stands for, given `values` at a call of its function: them read along
 *  its path, or the names of their properties for a walk of its keys. */
export function holeValues(tree: Tree, hole: Hole, values: readonly Value[]) {
  const read = along(tree, values, hole.path)
  return hole.keys ? keysOf(tree, read) : read
}

/** The key an element access writes out: a number, a name, or every one. */
function keyOf(expr: ts.Expression): Key {
  if (ts.isNumericLiteral(expr)) return Number(expr.text)
  return ts.isStringLiteralLike(expr) ? expr.text : '*'
}

/** What the template `expr` is worth. */
function templateValue(tree: Tree, expr: ts.TemplateExpression, depth: number): Value[] {
  let out = [text(expr.head.text)]
  for (const span of expr.templateSpans) {
    out = joined(out, valueOf(tree, span.expression, depth))
    out = joined(out, [text(span.literal.text)])
  }
  return out
}

/** What a binary expression is worth: a concatenation, or either side of a default — of a default
 *  written into a property or an element, its right side alone: that store holds what this write
 *  made there once (`list[at] ??= make(at)`, a value kept instead of made at each frame), never a
 *  label of its own; a name's is every write of it, this one's among them (`bindings.fixture.ts`). */
function binaryValue(tree: Tree, expr: ts.BinaryExpression, depth: number): Value[] {
  const op = expr.operatorToken.kind
  if (op === ts.SyntaxKind.PlusToken)
    return joined(valueOf(tree, expr.left, depth), valueOf(tree, expr.right, depth))
  if (op === ts.SyntaxKind.QuestionQuestionEqualsToken && !ts.isIdentifier(expr.left))
    return valueOf(tree, expr.right, depth)
  const either = [
    ts.SyntaxKind.QuestionQuestionToken,
    ts.SyntaxKind.BarBarToken,
    ts.SyntaxKind.QuestionQuestionEqualsToken,
  ]
  if (either.includes(op))
    return [...valueOf(tree, expr.left, depth), ...valueOf(tree, expr.right, depth)]
  return [unknown(`an operator ${ts.SyntaxKind[op]}`)]
}

/** What `this.name` is worth in its class: each value the class gives its property (its
 *  declaration's, `this.name = value`); an instance's held property where it gives none. */
function ownValue(tree: Tree, access: ts.PropertyAccessExpression, depth: number): Value[] {
  const name = access.name.text
  const owner = ts.findAncestor(access, ts.isClassLike)
  const given: ts.Expression[] = []
  const visit = (node: ts.Node) => {
    const held = heldValue(node)
    const own =
      ts.isPropertyDeclaration(node) ||
      (ts.isBinaryExpression(node) &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.expression.kind === ts.SyntaxKind.ThisKeyword)
    if (held?.[0] === name && own) given.push(held[1])
    ts.forEachChild(node, visit)
  }
  if (owner) visit(owner)
  if (!given.length) return [{ kind: 'held', path: [name] }]
  return given.flatMap((expr) => valueOf(tree, expr, depth))
}

/** Whether `expr` only wraps the expression it holds: parentheses, an assertion, a `satisfies`. */
const isWrapped = (
  expr: ts.Expression,
): expr is
  ts.ParenthesizedExpression | ts.AsExpression | ts.NonNullExpression | ts.SatisfiesExpression =>
  ts.isParenthesizedExpression(expr) ||
  ts.isAsExpression(expr) ||
  ts.isNonNullExpression(expr) ||
  ts.isSatisfiesExpression(expr)

/** Every alternative of what `expr` is worth. */
export function valueOf(tree: Tree, expr: ts.Expression, depth = 0): Value[] {
  if (depth > MAX_DEPTH) return [unknown('a value followed too deep')]
  const next = depth + 1
  if (isWrapped(expr)) return valueOf(tree, expr.expression, next)
  const part = joinedPart(expr)
  if (part) return valueOf(tree, part, next)
  if (ts.isConditionalExpression(expr))
    return [...valueOf(tree, expr.whenTrue, next), ...valueOf(tree, expr.whenFalse, next)]
  if (ts.isBinaryExpression(expr)) return binaryValue(tree, expr, next)
  if (ts.isStringLiteralLike(expr) || ts.isNumericLiteral(expr)) return [text(expr.text)]
  if (ts.isTemplateExpression(expr)) return templateValue(tree, expr, next)
  if (ts.isObjectLiteralExpression(expr) || ts.isArrayLiteralExpression(expr))
    return [{ kind: 'literal', node: expr }]
  if (ts.isIdentifier(expr) && expr.text === 'undefined') return [ABSENT]
  if (ts.isIdentifier(expr)) return identifierValue(tree, expr, next)
  if (ts.isPropertyAccessExpression(expr) && expr.expression.kind === ts.SyntaxKind.ThisKeyword)
    return ownValue(tree, expr, next)
  if (ts.isPropertyAccessExpression(expr))
    return member(tree, valueOf(tree, expr.expression, next), expr.name.text, next)
  if (ts.isElementAccessExpression(expr))
    return member(tree, valueOf(tree, expr.expression, next), keyOf(expr.argumentExpression), next)
  if (ts.isCallExpression(expr)) return callValue(tree, expr, next)
  return [unknown(`a ${ts.SyntaxKind[expr.kind]}`)]
}
