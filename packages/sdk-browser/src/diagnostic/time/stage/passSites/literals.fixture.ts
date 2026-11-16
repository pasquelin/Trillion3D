// The strings a parameter the pass-site scan reads (`../passSites.fixture.ts`) may be, where the
// types as written say them all, no type check: a union of string literals, an alias of one
// followed, read along a property path through the parts of an intersection (a named one opened).
import ts from 'typescript'
import { MAX_DEPTH, type Tree } from './program.fixture.ts'
import { bare, memberType, namedType } from './types.fixture.ts'

/** The strings a value of the type `type` (as written) may be, where it says them all: a union of
 *  string literals (`'sh' | 'adhoc' | 'uniform'`), an alias of one followed; none for another type. */
function literalsIn(tree: Tree, type: string, depth = 0): string[] | undefined {
  const one = bare(type)
  const named = namedType(one)
  const alias = named && tree.types.get(named)?.find(ts.isTypeAliasDeclaration)
  if (alias)
    return depth < MAX_DEPTH ? literalsIn(tree, alias.type.getText(), depth + 1) : undefined
  const parts = one.split('|').map((part) => /^\s*(['"])([^'"]*)\1\s*$/.exec(part)?.[2])
  return parts.every((part) => part !== undefined) ? (parts as string[]) : undefined
}

/** The strings the parameter `param`, read along `path`, may be, where the types as written say
 *  them all (`mode: HairEnvironmentMode`, `view.environment.mode`); none otherwise. */
export function literalsOf(
  tree: Tree,
  param: ts.ParameterDeclaration,
  path: readonly (string | number)[],
): string[] | undefined {
  let type = param.type?.getText()
  for (const key of path) {
    if (type === undefined) return undefined
    const parts = partsOf(tree, type).map((part) => memberType(tree, part, String(key)))
    type = parts.find((part) => part !== undefined)
  }
  return type === undefined ? undefined : literalsIn(tree, type)
}

/** The parts of the intersection `type` (as written), a named one's opened, itself where it is none. */
export function partsOf(tree: Tree, type: string, depth = 0): string[] {
  return bare(type)
    .split('&')
    .map((part) => part.trim())
    .flatMap((part) => {
      const alias = tree.types.get(namedType(part) ?? '')?.find(ts.isTypeAliasDeclaration)
      const opened = alias && ts.isIntersectionTypeNode(alias.type) && depth < MAX_DEPTH
      return opened ? partsOf(tree, alias.type.getText(), depth + 1) : [part]
    })
}
