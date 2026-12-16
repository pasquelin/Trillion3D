// A helper's labels (`../passSites.fixture.ts`): a label that waits on a parameter is read at each
// call of its function, its argument followed along the path the label takes from it — or, where the
// parameter's declared type holds the descriptor deep in an object built at run time, read where the
// objects of its type are given it; where that type is a union of string literals, each of them. A
// call of a method on an object of no type the scan reads is said, never guessed.
import ts from 'typescript'
import { BEGIN_CALLS, isMethod, nameOf, type Tree } from './program.fixture.ts'
import { calledOn, callsOf } from './callers.fixture.ts'
import { declaredType, literalType, memberType, typeOf } from './types.fixture.ts'
import { literalsOf, partsOf } from './literals.fixture.ts'
import { ABSENT, filled, holesOf, isWritten, text, type Key, type Value } from './value.fixture.ts'
import { along, holeValues, valueOf } from './values.fixture.ts'
import { gather, placeOf, type Gathered, type Waiting } from './labels.fixture.ts'

/** The values the objects of the type `type` (as written) are given for the property `key`: by an
 *  object literal declared with it, or set on one declared of it (`gpu.hair = …`). */
function typedHolders(tree: Tree, type: string, key: string): ts.Expression[] {
  const want = new Set(partsOf(tree, type).map((part) => typeOf(tree, part)))
  want.delete(undefined)
  if (!want.size) return []
  return (tree.holders.get(key) ?? []).filter((expr) => {
    const at = expr.parent
    const owner =
      ts.isBinaryExpression(at) && ts.isPropertyAccessExpression(at.left)
        ? declaredType(tree, at.left.expression)
        : ts.isObjectLiteralExpression(at.parent)
          ? literalType(tree, at.parent)
          : undefined
    return owner !== undefined && want.has(typeOf(tree, owner))
  })
}

/** Whether `v` is a text that waits on the parameters of another function than that of `param`
 *  alone: a descriptor its objects are made with by a maker (`depthPass: depthOnlyPass(label)`),
 *  whose label is read at the maker's calls. */
const waitsElsewhere = (v: Value, param: ts.ParameterDeclaration) =>
  v.kind === 'text' && holesOf(v).every((hole) => hole.param.parent !== param.parent)

/** What the parameter `param`, read along `path`, gives where its declared type says: at the first
 *  property of the path the objects of its type are made with (`targets.pass` of `HairImageTargets`),
 *  the values they give, read on along the rest — all labels or a maker's (`waitsElsewhere`), else
 *  none. */
function typedValues(tree: Tree, param: ts.ParameterDeclaration, path: readonly Key[]) {
  let type = param.type?.getText() ?? (param.initializer && declaredType(tree, param.initializer))
  for (let at = 0; at < path.length - 1 && type !== undefined; at++) {
    const key = String(path[at])
    const holders = typedHolders(tree, type, key)
    const values = along(
      tree,
      holders.flatMap((one) => valueOf(tree, one)),
      path.slice(at + 1),
    )
    const given = values.filter((v) => v.kind !== 'absent')
    if (given.length && given.every((v) => isWritten(v) || waitsElsewhere(v, param))) return given
    const parts = partsOf(tree, type).map((part) => memberType(tree, part, key))
    type = parts.find((part) => part !== undefined)
  }
  return undefined
}

/** The text `one` waits in, its parameter given `values`. */
const around = (one: Waiting, values: readonly Value[]) => filled(one.text, one.hole, values)

/** Each call of the method `fn` (by its name `name`) on an object of no type the scan reads: a site
 *  it cannot read. */
function unsureCalls(tree: Tree, fn: ts.SignatureDeclaration, name: string, out: Gathered) {
  for (const call of tree.calls.get(name) ?? [])
    if (calledOn(tree, fn, call) === 'unsure')
      out.unread.push({
        ...placeOf(call),
        why: `a call of ${name} on an object of no type the scan reads`,
      })
}

/** The labels the helper `one` waits on gives at each call of its function: its argument read
 *  along the path, gathered into `out`. */
export function readWaiting(tree: Tree, one: Waiting, out: Gathered) {
  const { param, path } = one.hole
  const fn = param.parent
  const name = nameOf(fn)
  // A function named as a pass is begun is one the encoder's begins reach: each is a site read.
  if (BEGIN_CALLS.has(name ?? '')) return
  // A parameter whose type says every string it may be is each of them, wherever it is called.
  const literals = one.hole.keys ? undefined : literalsOf(tree, param, path)
  if (literals) return gather(tree, param, around(one, literals.map(text)), out)
  const typed = one.hole.keys ? undefined : typedValues(tree, param, path)
  if (typed) return gather(tree, param, around(one, typed), out)
  const calls = callsOf(tree, fn)
  if (!calls.length || param.dotDotDotToken)
    return void out.unread.push({
      ...placeOf(param),
      why: 'a parameter no call of its function reaches',
    })
  if (isMethod(fn)) unsureCalls(tree, fn, name!, out)
  const index = fn.parameters.indexOf(param)
  for (const call of calls) {
    const arg = call.arguments?.[index]
    const given = arg ?? param.initializer
    const values = holeValues(tree, one.hole, given ? valueOf(tree, given) : [ABSENT])
    gather(tree, arg ?? call, around(one, values), out)
  }
}
