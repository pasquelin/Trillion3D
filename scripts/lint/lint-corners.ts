// A geometry's index read raw. A host may build an index naming a vertex it does not hold (a cooked
// asset never does): every reader of the corners reads the points, segments or triangles its
// primitive draws through one gate, `drawnGroups` (`packages/sdk-core/src/world/geometry/corners.ts`),
// which leaves out those naming one. AST selectors of `no-restricted-syntax` (`eslint.config.ts`),
// refused in the engine's runtime sources but in the files that read the index as the host built it.
//
// An index is a `BufferAttribute`; its members fall in three lists, which `lint-corners.test.ts`
// holds to the class member for member: those a runtime file touches (`INDEX_MEMBERS`) and the
// metadata (`METADATA_MEMBERS`) read no corner and pass; those that read or write corners
// (`REFUSED_MEMBERS`) are refused on what reads as an index — `….index` and a value named `index`
// (`?.`, `!` and `as` alike), what `getIndex()` gives, a `clone()` of either —, and so is a
// destructuring of one that takes such a member or the rest, `{ index: { array } }` among them. A
// member no index has passes: `….index` also names other things (a partition's `index.cell`, a
// page's `index.buffer`). A syntactic lint does not reach an index under another name
// (`const order = geometry.index; order.array`), a computed member (`index['array']`), a
// destructuring of one outside a declaration or a pattern (`({ array } = g.index)`), nor an index
// handed to a function as a parameter of another name.

/** The members of an index a runtime file may touch: its length, its version and the flag that
 *  bumps it, a copy, and the hook its geometry hears its changes by. */
export const INDEX_MEMBERS = ['count', 'version', 'needsUpdate', 'clone', '_onChange']

/** The members of an index that say what it is and read no corner. */
export const METADATA_MEMBERS = [
  'isBufferAttribute',
  'itemSize',
  'kind',
  'name',
  'normalized',
  'type',
]

/** The members of an index that read or write its corners. */
export const REFUSED_MEMBERS = [
  ...['array', 'at', 'getComponent', 'getX', 'getY', 'getZ', 'getW', 'readInto', 'stored'],
  ...['setComponent', 'setX', 'setY', 'setZ', 'setW', 'setXY', 'setXYZ'],
  ...['addUpdateRange', 'clearUpdateRanges', 'updateRanges', '_load', '_numbers', '_pending'],
]

const REFUSED = `/^(${REFUSED_MEMBERS.join('|')})$/`
/** What reads as an index, at `at` (`object` of a member, `init` of a declaration): `….index` (not
 *  `…[index]`), a value named `index`, a `getIndex()` call; each also under a `!` or an `as`. */
const indexAt = (at: string) =>
  ['', '.expression']
    .flatMap((under) => [
      `[${at}${under}.name='index']`,
      `[${at}${under}.property.name='index'][${at}${under}.computed=false]`,
      `[${at}${under}.callee.property.name='getIndex']`,
    ])
    .join(', ')

const MESSAGE =
  "A geometry's corners are read through `drawnGroups(geometry, reading, range)`, and what it " +
  'leaves out counted by `leftOutGroups`, or through `refusedGroups` where their reader refuses ' +
  'them (`packages/sdk-core/src/world/geometry/corners.ts`): ' +
  'an index may name a vertex it does not hold. A runtime file touches only ' +
  `${[...INDEX_MEMBERS, ...METADATA_MEMBERS].map((name) => `\`${name}\``).join(', ')} of an ` +
  'index; `scripts/lint/lint-corners.ts` names the files that read it as the host built it. A ' +
  'value named `index` that is no geometry’s index is renamed.'

/** The `no-restricted-syntax` entries of a geometry's index read raw: a refused member of an index
 *  or of its `clone()`, and a destructuring that takes one or the rest. */
export const RAW_INDEX = [
  {
    selector: `MemberExpression[property.name=${REFUSED}]:matches(${indexAt('object')})`,
    message: MESSAGE,
  },
  {
    selector: `MemberExpression[property.name=${REFUSED}][object.callee.property.name='clone']:matches(${indexAt('object.callee.object')})`,
    message: MESSAGE,
  },
  {
    selector: `VariableDeclarator:matches(${indexAt('init')}) > ObjectPattern > :matches(Property[key.name=${REFUSED}], RestElement)`,
    message: MESSAGE,
  },
  {
    selector: `Property[key.name='index'][computed=false] > ObjectPattern > :matches(Property[key.name=${REFUSED}], RestElement)`,
    message: MESSAGE,
  },
]

/** The files that read a geometry's index raw, each for its reason. */
export const INDEX_READERS = [
  // The gate: the one place that reads the index and decides which of its corners exist.
  'packages/sdk-core/src/world/geometry/corners.ts',
  // The lossless save: the index written as the host built it, any corner, so the scene loads back
  // the same geometry.
  'packages/sdk-browser/src/session/saved/write.ts',
]
