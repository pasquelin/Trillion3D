// The scene trace's WGSL text assembles into a module that names nothing it does not declare, at
// the bindings its layout entries describe, with the file's words (`rayTracingFile.ts`) and the
// cut's tables (`DAG_READ_TABLES_WGSL`) it reads; the parameters' uniform is laid as WGSL lays it.
import test from 'node:test'
import { declaredBindings } from '../../../gpu/core/wgslLayoutMatch.fixture.ts'
import assert from 'node:assert/strict'
import {
  RAY_TRACING_LEAF_COUNT_SHIFT,
  RAY_TRACING_LEAF_OFFSET_MASK,
  RAY_TRACING_MIN_EXPONENT,
  RAY_TRACING_NODE_BYTES,
  RAY_TRACING_RECORD_BYTES,
  RAY_TRACING_STACK,
  RAY_TRACING_TRIANGLE_BYTES,
  RAY_TRACING_WIDTH,
} from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import { dagReadLayoutEntries, DAG_BINDING } from '../../../geometry/dag/shader/bindings.ts'
import { assertProgramAssembles, topLevelNames } from '../../../gpu/core/wgslNames.fixture.ts'
import { PROBE_FIRST, PROBE_GROUP, SCENE_TRACE_PROBE } from './sceneTraceProbe.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import {
  SCENE_CULL_MOVED,
  SCENE_CULL_UNDRAWN,
  SCENE_TRACE_CELL_DRAWN,
  SCENE_TRACE_PARAMS,
  sceneTraceBindEntries,
  sceneTraceLayoutEntries,
} from './sceneTraceWgsl.ts'

test('the probe assembles: every name declared once, none reserved, the braces paired', () => {
  assertProgramAssembles(SCENE_TRACE_PROBE)
})

test('it declares the trace, its ray and its hit, and the any-hit flag a shadow ray sets', () => {
  for (const name of ['StRay', 'StHit', 'stTrace', 'stBlas', 'stEnter', 'ST_ANY_HIT'])
    assert.ok(topLevelNames(SCENE_TRACE_PROBE).includes(name), name)
  assert.match(
    SCENE_TRACE_PROBE,
    /struct StRay\{origin:vec3f,direction:vec3f,tMin:f32,tMax:f32,flags:u32,\}/,
  )
  assert.match(
    SCENE_TRACE_PROBE,
    /struct StHit\{distance:f32,placement:u32,record:u32,triangle:u32,object:u32,normal:vec3f,bary:vec2f,sides:f32,frontFace:bool,twoSided:bool,hit:bool,\}/,
  )
  assert.match(SCENE_TRACE_PROBE, /const ST_ANY_HIT:u32=1u;/)
})

test('it reads the file as it is laid: the size of a record in words, of a triangle in vec4u', () => {
  const word = (name: string, bytes: number) =>
    assert.match(SCENE_TRACE_PROBE, new RegExp(`const ${name}:u32=${bytes / 4}u;`))
  word('ST_RECORD_WORDS', RAY_TRACING_RECORD_BYTES)
  assert.match(
    SCENE_TRACE_PROBE,
    new RegExp(`const ST_TRIANGLE_VECS:u32=${RAY_TRACING_TRIANGLE_BYTES / 16}u;`),
  )
})

test('it reads a node as five vec4u of the file: the links and metas, then the boxes’ bytes, in place', () => {
  // The corner and the exponents with the mask (words 0 to 3), the links and the metas (4 to 7),
  // the low x and y bytes (8 to 11), the low z and high x (12 to 15), the high y and z (16 to 19).
  assert.equal(RAY_TRACING_NODE_BYTES, 5 * 16)
  assert.match(SCENE_TRACE_PROBE, /stGeometry:array<vec4u>/)
  const constant = (name: string, value: number) =>
    assert.match(SCENE_TRACE_PROBE, new RegExp(`const ${name}:u32=${value}u;`))
  constant('ST_NODE_VECS', 5)
  constant('ST_WIDTH', RAY_TRACING_WIDTH)
  constant('ST_LEAF_COUNT_SHIFT', RAY_TRACING_LEAF_COUNT_SHIFT)
  constant('ST_LEAF_OFFSET_MASK', RAY_TRACING_LEAF_OFFSET_MASK)
})

test('its bindings are those its layout entries describe, beside the cut’s tables at the culling’s', () => {
  // The probe's group beside the cut's tables: the library's bindings, then the probe's own result.
  const declared = declaredBindings(SCENE_TRACE_PROBE).filter(
    ({ group, kind }) => group === PROBE_GROUP && kind === 'buffer',
  )
  const entries = sceneTraceLayoutEntries(PROBE_FIRST)
  assert.equal(entries.length, 3)
  assert.deepEqual(
    declared.slice(0, entries.length).map(({ binding }) => binding),
    entries.map(({ binding }) => binding),
  )
  assert.equal(declared.length, entries.length + 1)
  assert.deepEqual(
    entries.map((entry) => entry.buffer?.type),
    ['uniform', 'read-only-storage', 'read-only-storage'],
  )
  // The cut's four record tables, in group 0 at the bindings the culling reads them at.
  assert.deepEqual(
    dagReadLayoutEntries()
      .map(({ binding }) => binding)
      .sort((a, b) => a - b),
    [DAG_BINDING.nodes, DAG_BINDING.worlds, DAG_BINDING.frames, DAG_BINDING.tree].sort(
      (a, b) => a - b,
    ),
  )
  assert.ok(topLevelNames(SCENE_TRACE_PROBE).includes('treeMember'), 'the tree is declared')
})

test('its bind group entries name the three buffers at the layout entries’ bindings', () => {
  const [params, geometry, table] = [{}, {}, {}] as GPUBuffer[]
  const entries = sceneTraceBindEntries({ params, geometry, table }, PROBE_FIRST)
  assert.deepEqual(
    entries.map(({ binding }) => binding),
    sceneTraceLayoutEntries(PROBE_FIRST).map(({ binding }) => binding),
  )
  assert.deepEqual(
    entries.map(({ resource }) => (resource as GPUBufferBinding).buffer),
    [params, geometry, table],
  )
})

test('the parameters are laid as WGSL lays the struct: sixteen-byte rounded, the culling view after the eye', () => {
  const P = SCENE_TRACE_PARAMS
  assert.equal(P.words % 4, 0)
  assert.deepEqual([P.at.eyeXY, P.at.eyeZ, P.at.cullRadius], [0, 4, 6])
  assert.ok(P.at.placementWord < P.words)
})

test('the parameters end with the culling: the table word of its flags, its mode and switches, the view’s direction', () => {
  const P = SCENE_TRACE_PARAMS
  assert.deepEqual(
    [P.at.cullMode - P.at.cullWord, P.at.cullFlags - P.at.cullMode, P.at.viewDirection % 4],
    [1, 1, 0],
  )
  assert.ok(P.at.viewDirection + 3 <= P.words)
  assert.match(P.wgsl, /cullWord:u32,cullMode:u32,cullFlags:u32,viewDirection:vec3f,/)
})

test('a placement the image’s culling left out, or whose box the ray misses, is passed by before anything of it is read, and no ray culls by distance or angle', () => {
  assert.match(
    SCENE_TRACE_PROBE,
    /fn stPlacementEntry\(w:u32,origin:vec3f,inverse:vec3f,limit:f32\)->f32\{\n if\(w>=stParams\.placements\)\{return 2\.0\*limit\+1\.0;\}\n let at=stParams\.cullWord\+w\*ST_CULL_WORDS;\n let word=stTable\[at\];\n let leftOut=word&ST_CULL_LEFT_OUT;\n if\(leftOut==ST_UNDRAWN\|\|\(leftOut!=0u&&\(stRay\.flags&ST_MEET_CULLED\)==0u\)\|\|/,
  )
  // A box the culling has not written, the table's zeros, says nothing: the ray goes on.
  assert.match(SCENE_TRACE_PROBE, /if\(all\(low==high\)\)\{return stRay\.tMin;\}/)
  // Past any limit: a unit is lost in a path ray's reach of 1e30.
  assert.equal(SCENE_TRACE_PROBE.match(/return 2\.0\*limit\+1\.0;/g)?.length, 2)
  // A tree's member and a small packing's placement alike: nothing of a placement is read before its box is met.
  assert.match(
    SCENE_TRACE_PROBE,
    /if\(w!=NO_INDEX&&stPlacementEntry\(w,origin,inverse,best\.distance\)<=best\.distance\)\{\s*best=stEnter\(w,best\);/,
  )
  assert.match(
    SCENE_TRACE_PROBE,
    /for\(var w=0u;w<stParams\.placements;w\+\+\)\{if\(stPlacementEntry\(w,origin,inverse,best\.distance\)<=best\.distance\)\{best=stEnter\(w,best\);\}\}/,
  )
  const enter = SCENE_TRACE_PROBE.slice(SCENE_TRACE_PROBE.indexOf('fn stEnter'))
  assert.doesNotMatch(enter, /stParams\.cullRadius|culledTanAngleSq/)
})

/** A flag of the trace's rays, as the text declares it. */
const flagOf = (name: string) =>
  Number(SCENE_TRACE_PROBE.match(new RegExp(`const ${name}:u32=(\\d+)u;`))![1])

/** Where a ray from (-5, 0, 0) along +x, asking `flags`, enters placement 0 of the culling's `word`, its box the cube of half side 1 at the
 *  origin, within 100 metres: 4, or past the limit where it is passed by. */
function entryOf(word: number, flags: number) {
  const box = [-1, -1, -1, 1, 1, 1].map(f32Bits)
  return shaderRun<{
    stPlacementEntry(w: number, origin: number[], inverse: number[], limit: number): number
  }>(SCENE_TRACE_PROBE, ['stPlacementEntry'], {
    stParams: { placements: 1, cullWord: 0 },
    stTable: [word, ...box],
    stRay: { flags, tMin: 0 },
  }).stPlacementEntry(0, [-5, 0, 0], [1, 1e8, 1e8], 100)
}

test('a ray that passes the movers by (ST_SKIP_MOVING) is not met by a placement the culling told moved, culled or not; any other ray meets it as before, and a still placement meets every ray', () => {
  const skip = flagOf('ST_SKIP_MOVING'),
    culled = flagOf('ST_MEET_CULLED')
  assert.equal(skip & (skip - 1), 0, 'one bit')
  const passed = 201
  for (const flags of [0, skip]) assert.equal(entryOf(0, flags), 4, `still, flags ${flags}`)
  assert.equal(entryOf(SCENE_CULL_MOVED, 0), 4, 'moved, met by a ray that does not ask')
  assert.equal(entryOf(SCENE_CULL_MOVED, skip), passed, 'moved, passed by')
  assert.equal(
    entryOf(1 | SCENE_CULL_MOVED, culled),
    4,
    'culled and moved, met by a ray that meets the culled',
  )
  assert.equal(entryOf(1 | SCENE_CULL_MOVED, culled | skip), passed)
  assert.equal(entryOf(SCENE_CULL_UNDRAWN | SCENE_CULL_MOVED, culled), passed, 'undrawn')
})

test('an instance’s directory is entered whatever box its carrier has, but one parked, kept from rays, or moved where the ray passes the movers by', () => {
  const skip = flagOf('ST_SKIP_MOVING')
  /** Whether placement 0 of the culling's `word`, its box `half` wide, carries for a ray of `flags`. */
  const carries = (word: number, flags: number, half = 1) =>
    shaderRun<{ stCarries(w: number): boolean }>(SCENE_TRACE_PROBE, ['stCarries'], {
      stParams: { placements: 1, cullWord: 0 },
      stTable: [word, ...[-half, -half, -half, half, half, half].map(f32Bits)],
      stRay: { flags, tMin: 0 },
    }).stCarries(0)
  assert.equal(carries(0, 0), true)
  // Past its own draw distance, or its cell drawn by its placements: the other cells of the instance are met.
  assert.equal(carries(1, 0), true, 'culled')
  assert.equal(carries(SCENE_CULL_UNDRAWN, 0), true, 'its own actor not drawn')
  assert.equal(carries(SCENE_CULL_UNDRAWN, 0, 0), false, 'parked')
  assert.equal(carries(SCENE_CULL_MOVED, 0), true)
  assert.equal(carries(SCENE_CULL_MOVED, skip), false, 'a mover passed by')
})

test('the trace enters the world’s directory past the tree and loads a node in two parts', () => {
  // the actors' placements have no record: a ray enters the directory once an instance, tree or not
  {
    assert.match(
      SCENE_TRACE_PROBE,
      /\n for\(var i=0u;i<stParams\.worlds&&!stDone;i\+\+\)\{\n {2}let w=stTable\[stParams\.worldWord\+i\];\n {2}if\(stCarries\(w\)\)\{best=stEnterRecord\(w,stParams\.worldRecord,stParams\.cellsWord\+i\*stParams\.cells,best\);\}/,
    )
  }
  // the node is loaded in two parts, the head for the box and the rest once the box is met; a triangle is three vec4u
  {
    assert.match(SCENE_TRACE_PROBE, /var nd=stNodeHead\(node\);/)
    assert.match(SCENE_TRACE_PROBE, /nd=stNodeOpen\(nd,node\);/)
    assert.doesNotMatch(SCENE_TRACE_PROBE, /stCorner|nd\.grid\d\[/)
  }
})

test('the trace holds no accumulation of its own: it asks the program’s stAccumulates (default never) after the masks’ any-hit test and before the first hit of an any-hit ray ends it', () => {
  assert.match(SCENE_TRACE_PROBE, /const ST_ACCUMULATE:u32=8192u;/)
  assert.match(
    SCENE_TRACE_PROBE,
    /fn stAccumulates\(placement:u32,record:u32\)->bool\{return false;\}/,
  )
  assert.doesNotMatch(SCENE_TRACE_PROBE, /stVisibility/)
  const triangle = SCENE_TRACE_PROBE.slice(
    SCENE_TRACE_PROBE.indexOf('fn stTriangle'),
    SCENE_TRACE_PROBE.indexOf('fn stBlas'),
  )
  assert.ok(triangle.indexOf('stMaskKeeps') < triangle.indexOf('stAccumulates'))
  assert.ok(triangle.indexOf('stAccumulates') < triangle.indexOf('stDone=true'))
})

test('the parameters end with the two distances a ray that passes near hits by reads, in metres, the culling’s and the switch of the mesh sections’ visibility test', () => {
  const P = SCENE_TRACE_PARAMS
  assert.deepEqual(
    [P.at.skipTwoSidedDistance - P.at.skipBackFaceDistance, P.at.skipBackFaceDistance],
    [1, P.at.cells + 1],
  )
  assert.ok(P.at.skipTwoSidedDistance < P.words)
  assert.match(P.wgsl, /skipBackFaceDistance:f32,skipTwoSidedDistance:f32,/)
  assert.match(P.wgsl, /viewDistanceScale:f32,skipsTranslucentSections:u32,/)
})

test('an instance of the world’s HLOD enters the directory, which enters the actors whose cell the cut draws', () => {
  const constant = (name: string, value: number) =>
    assert.match(SCENE_TRACE_PROBE, new RegExp(`const ${name}:u32=${value}u;`))
  constant('ST_CELL_DRAWN', SCENE_TRACE_CELL_DRAWN)
  constant('ST_OBJECT_MASK', 0x7fffffff)
  // The directory is entered where the words of an instance's cells are named; a placement's own record names none.
  assert.match(SCENE_TRACE_PROBE, /let world=cells!=NO_INDEX;/)
  assert.match(
    SCENE_TRACE_PROBE,
    /stEnterRecord\(w,stTable\[stParams\.placementWord\+w\],NO_INDEX,best\)/,
  )
  assert.match(
    SCENE_TRACE_PROBE,
    /if\(world\)\{hit=stDirectory\(entry\.origin,entry\.direction,best\.distance,inst\);\}/,
  )
  // An actor is entered where its cell's word says the cut draws it, before its record is read; its hit names the cell's object.
  const actor = SCENE_TRACE_PROBE.slice(SCENE_TRACE_PROBE.indexOf('fn stActor'))
  assert.match(
    actor,
    /let cell=stTable\[dir\.cells\+tail\[ST_TAIL_CELL\]\];\n if\(\(cell&ST_CELL_DRAWN\)==0u\)\{return best;\}/,
  )
  assert.ok(actor.indexOf('ST_CELL_DRAWN') < actor.indexOf('ST_RECORD_NODES'))
  assert.match(
    actor,
    /\(flags&ST_TWO_SIDED\)!=0u,\(cell&ST_OBJECT_MASK\)-1u,NO_INDEX,stMasked\(dir\.placement,record,flags\)\);/,
  )
  // An actor's translucent primitive is left out as a placement's is, but for a pane the imprints hold (`stLeavesOut`).
  assert.match(actor, /nodes==0u\|\|stLeavesOut\(dir\.placement,record,flags\)/)
  // An ordinary placement's hit is told by the placement.
  assert.match(
    SCENE_TRACE_PROBE,
    /entry\.mirrored,\(flags&ST_TWO_SIDED\)!=0u,w,cells,!world&&stMasked\(w,record,flags\)\);/,
  )
})

test('the parameters name the directory and where the cells’ words lie', () => {
  const P = SCENE_TRACE_PARAMS
  assert.deepEqual([P.at.cellsWord - P.at.worldRecord, P.at.cells - P.at.cellsWord], [1, 1])
  assert.match(P.wgsl, /worldRecord:u32,cellsWord:u32,cells:u32,/)
})

test('the walk’s stack holds what the compiler lets a walk need, and a node’s least exponent is the compiler’s', () => {
  // The walks, the structures', the posed meshes' and the directory's, are given the stack the compiler bounds the need of every tree by.
  const stacks = SCENE_TRACE_PROBE.match(/var stack:array<u32,(\d+)u?>;/g) ?? []
  assert.equal(stacks.length, 3)
  for (const stack of stacks) assert.ok(stack.includes(`array<u32,${RAY_TRACING_STACK}u>`), stack)
  // The scale of a node is read at no exponent under the file's least, by the constant, never a literal.
  assert.match(
    SCENE_TRACE_PROBE,
    new RegExp(`const ST_MIN_EXPONENT:i32=${RAY_TRACING_MIN_EXPONENT};`),
  )
  assert.equal(SCENE_TRACE_PROBE.match(/,ST_MIN_EXPONENT\)/g)?.length, 3)
  assert.doesNotMatch(SCENE_TRACE_PROBE, /,-126\)/)
})

// A compare a node and a triangle cost a scene of rigid bodies 0.3 ms an image on the GPU: the choice is made once, as a record is entered.
test('the walk of a mesh that does not deform names no pose, in its nodes nor in its triangles', () => {
  for (const name of [
    'stNodeHead',
    'stNodeOpen',
    'stNodeOf',
    'stTriangle',
    'stTriangleAt',
    'stBlas',
  ]) {
    const from = SCENE_TRACE_PROBE.indexOf(`fn ${name}(`)
    assert.ok(from >= 0, name)
    const text = SCENE_TRACE_PROBE.slice(from, SCENE_TRACE_PROBE.indexOf('\n}', from))
    assert.doesNotMatch(text.replace(/\/\*\*.*|\/\/.*/g, ''), /[dD]eform|stPosed|stSpend/, name)
  }
})
