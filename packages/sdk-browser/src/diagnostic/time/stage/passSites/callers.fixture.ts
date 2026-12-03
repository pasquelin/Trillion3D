// The calls of a function, as the pass-site scan follows a helper to them
// (`../passSites.fixture.ts`): those whose callee is it, its class's `new` for a constructor, a
// method's on an object declared of its type (the types as written), the calls of the name a
// function leaves its scope as, and a function handed to another at that one's calls of it.
import ts from 'typescript'
import { fits, functionOf, holderOf, isMethod, nameOf, type Tree } from './program.fixture.ts'
import { resolved } from './scope.fixture.ts'
import { declaredType, ownerOf, typeOf } from './types.fixture.ts'

/** Whether the function bound to a constant `fn` leaves its scope as a property of its name
 *  (`{ raster, finish }`): a call of that name through an object of its module may be its. */
function escapes(tree: Tree, fn: ts.SignatureDeclaration): boolean {
  const owner = holderOf(fn)
  if (!ts.isVariableDeclaration(owner) || !ts.isIdentifier(owner.name)) return false
  return (tree.holders.get(owner.name.text) ?? []).some(
    (expr) =>
      ts.isIdentifier(expr) &&
      ts.isShorthandPropertyAssignment(expr.parent) &&
      resolved(tree, expr) === owner,
  )
}

/** Whether `call` is one of the method `fn`: a call of its name that fits it, made on an object
 *  declared of its class (`yes`) — another object's method of that name is not its —, or on one the
 *  scan cannot type (`unsure`). */
export function calledOn(
  tree: Tree,
  fn: ts.SignatureDeclaration,
  call: ts.CallExpression | ts.NewExpression,
) {
  const owner = ownerOf(tree, fn)
  const callee = call.expression
  if (!ts.isPropertyAccessExpression(callee) || !fits(fn, call)) return 'no'
  const type = declaredType(tree, callee.expression)
  if (type === undefined) return 'unsure'
  const own = owner === undefined ? undefined : typeOf(tree, owner)
  if (own === undefined) return 'unsure'
  return typeOf(tree, type) === own ? 'yes' : 'no'
}

/** The functions `call` may reach: its callee's, or each method of its name that fits it. */
function targetsOf(tree: Tree, call: ts.CallExpression | ts.NewExpression) {
  const callee = call.expression
  if (ts.isIdentifier(callee)) return [functionOf(resolved(tree, callee))].filter((fn) => !!fn)
  if (!ts.isPropertyAccessExpression(callee)) return []
  return (tree.methods.get(callee.name.text) ?? []).filter((fn) => fits(fn, call))
}

/** The calls of the parameter `param`, a function its function is handed. */
function callsOfParameter(tree: Tree, param: ts.ParameterDeclaration | undefined) {
  if (!param || !ts.isIdentifier(param.name)) return []
  return (tree.calls.get(param.name.text) ?? []).filter(
    (call) => ts.isIdentifier(call.expression) && resolved(tree, call.expression) === param,
  )
}

/** The calls of the function declared by `own`, named `name`, where it is handed to a function: that
 *  function's calls of the parameter it lands in. */
function handedCalls(tree: Tree, own: ts.Node, name: string) {
  return (tree.handed.get(name) ?? []).flatMap((id) => {
    if (resolved(tree, id) !== own) return []
    const call = id.parent as ts.CallExpression | ts.NewExpression
    const index = call.arguments!.indexOf(id)
    return targetsOf(tree, call).flatMap((target) =>
      callsOfParameter(tree, target.parameters[index]),
    )
  })
}

/** The calls of the function `fn` in the tree: those whose callee is it — its class's `new` for a
 *  constructor, each call of its name through an object that fits it for a method —, where it leaves
 *  its scope as a property the calls of that name, where it is handed to a function the calls of
 *  the parameter it lands in. */
export function callsOf(tree: Tree, fn: ts.SignatureDeclaration) {
  const name = nameOf(fn)
  if (!name) return []
  const named = tree.calls.get(name) ?? []
  if (isMethod(fn)) return named.filter((call) => calledOn(tree, fn, call) === 'yes')
  const own = ts.isFunctionDeclaration(fn) ? fn : holderOf(fn)
  const handed = escapes(tree, fn)
  const direct = named.filter((call) => {
    if (ts.isConstructorDeclaration(fn) !== ts.isNewExpression(call)) return false
    const callee = call.expression
    const near = handed && call.getSourceFile() === fn.getSourceFile()
    if (!ts.isIdentifier(callee)) return near
    const decl = resolved(tree, callee)
    // A function taken out by its name from the object it left in.
    return decl === own || (near && !!decl && ts.isBindingElement(decl))
  })
  return [...direct, ...handedCalls(tree, own, name)]
}
