// The places the engine's sources give a GPU pass its label, read as text: TypeScript's parser, no
// type check, so the whole tree reads in a few seconds. A pass takes its label from the descriptor
// of `beginComputePass` or `beginRenderPass`, from a render pass descriptor wherever it is made (its
// attachments beside its label), or from an encoder's (`createCommandEncoder`: the work outside the
// images is timed under it). What a label is written with is followed to its text: a constant of its
// scope or imported from another module, a template, a branch, a property or an element of an object
// or array literal (every element when the index is not written out, a property set after it is
// made too), a column of the rows a loop, a callback or a generator walks (each key and value of an
// `Object.entries` walk), the value a function returns — a helper's text read at its call with what
// the call gives its parameters (`label('colour raster')`) —, a class's own property
// (`this.descriptor`). A parameter makes its function a helper, read again at each of its calls — a
// label of several parameters read so one after the other —: a constructor at each `new`, a
// function handed to another at that one's calls of it, a method at each call of its name on an
// object declared of its type (the types as written: annotations, `ReturnType<typeof f>`, members of
// the tree's interfaces and aliases, a callback's by the type arguments its call writes); a parameter
// typed a number is a span of the label, one typed a union of string literals each of them. A
// descriptor a typed parameter holds deep in an object built at run time is read where the objects
// of its type are given it. What cannot be read is said, never dropped: `PassSites.unread` names
// each place, a method call on an object of no type the scan reads among them.
//
// The readings live in `passSites/`: the program parsed and indexed (`program`), a name's
// declaration (`scope`), the types as written (`types`) and the strings a union of them says
// (`literals`), what an expression is worth (`value`,
// `values`, `bindings`), a function's calls (`callers`), the labels a site gives (`labels`), and a
// helper's read at its calls (`helpers`).
import ts from 'typescript'
import { readTree, type Tree } from './passSites/program.fixture.ts'
import { heldProperty, propertyOf, valueOf } from './passSites/values.fixture.ts'
import {
  gather,
  type Gathered,
  type Place,
  type UnreadSite,
  type WrittenLabel,
} from './passSites/labels.fixture.ts'
import { readWaiting } from './passSites/helpers.fixture.ts'

/** Every label the passes are given, and every pass site the scan could not read. */
export interface PassSites {
  readonly labels: readonly WrittenLabel[]
  readonly unread: readonly UnreadSite[]
}

/** The label the pass site `node` gives, gathered into `out`: the `label` of what an encoder's begin
 *  is given or a typed pass descriptor holds (and each label set on it through the name it is held
 *  by), a render pass descriptor's own. */
function readSite(tree: Tree, node: ts.Node, out: Gathered) {
  if (ts.isObjectLiteralExpression(node))
    return gather(tree, node, propertyOf(tree, node, 'label', 0), out)
  const descriptor = ts.isCallExpression(node)
    ? node.arguments[0]!
    : (node as ts.VariableDeclaration).initializer!
  gather(tree, node, heldProperty(tree, descriptor, 'label', valueOf(tree, descriptor)), out)
}

/** The first of each place and text in `list`. */
function distinct<T extends Place>(list: readonly T[], key: (one: T) => string) {
  const seen = new Set<string>()
  return list.filter((one) => {
    const id = `${one.file}:${one.line}:${key(one)}`
    return !seen.has(id) && !!seen.add(id)
  })
}

/**
 * Every label the sources under `root` (its `.ts` files, no test nor fixture) give a pass, as each
 * writes it, and every pass site whose label cannot be read. A helper's label is read at each of its
 * calls, a helper of a helper too, each once.
 */
export function passSitesOf(root: URL): PassSites {
  const tree = readTree(root)
  const out: Gathered = { labels: [], unread: [], waiting: [], seen: new Set() }
  for (const site of tree.sites) readSite(tree, site, out)
  for (let at = 0; at < out.waiting.length; at++) readWaiting(tree, out.waiting[at]!, out)
  return {
    labels: distinct(out.labels, (one) => one.text),
    unread: distinct(out.unread, (one) => one.why),
  }
}
