// The sentence of each node of a material graph (`../generate-shared-rules.ts`): the documentation
// of the call of `MaterialGraph` that adds it, printed into the LLM kit's table of the nodes
// (`packages/sdk-core/src/llm/materialGraphSchema.ts`), so the schema says what the call says.
import ts from 'typescript'
import { NODE_SPECS } from '../../../packages/sdk-core/src/world/material/graph/nodeSpecs.ts'
import { docOf, moduleOf } from './source.ts'
import { header } from './statements.ts'

/** The modules of the calls that add the nodes, each a class `MaterialGraph` extends, and the
 *  material function's, whose inputs only it adds. */
const CALLS = [
  'packages/sdk-core/src/world/material/graph/wired.ts',
  'packages/sdk-core/src/world/material/graph/math.ts',
  'packages/sdk-core/src/world/material/graph/inputs.ts',
  'packages/sdk-core/src/world/material/graph/calls.ts',
  'packages/sdk-core/src/world/material/graph/functions.ts',
]

/** The documentation of each method of the classes of `path`, by name, its lines joined. */
function methodDocs(path: string) {
  const docs = new Map<string, string>()
  for (const statement of moduleOf(path).statements)
    if (ts.isClassDeclaration(statement))
      for (const member of statement.members)
        if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name))
          docs.set(member.name.text, docOf(member).join(' '))
  return docs
}

/** The module of the sentences, one for each kind of `NODE_SPECS`, in its order. */
export function materialNodeDescriptionsTs() {
  const docs = new Map(CALLS.flatMap((path) => [...methodDocs(path)]))
  const rows = Object.keys(NODE_SPECS).map((kind) => {
    const doc = docs.get(kind)
    if (!doc) throw new Error(`no documented call adds the material graph node '${kind}'`)
    return `  ${kind}: ${JSON.stringify(doc)},`
  })
  return `${header(CALLS, '//')}
import type { NodeKind } from '../world/material/graph/nodeSpecs.ts'

/** The sentence of the call that adds each kind of node to a material graph (\`MaterialGraph\`). */
export const MATERIAL_NODE_DESCRIPTIONS: Readonly<Record<NodeKind, string>> = {
${rows.join('\n')}
}
`
}
