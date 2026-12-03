// A graph the engine refuses is said by its material's name, the node and the checker's words — on
// the console once a page, on the channel of the world that draws it once a world —, never silent
// and never again at each frame; the material is drawn from its parameters, or without the one output
// a raster dropped; a graph of the material that compiles again clears it, and a refusal after is
// said anew.
import './compilerHeld.fixture.ts'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { heldMaterialCopy } from '../../../../sdk-core/src/world/material/materialInstance.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { heardOn } from '../../diagnostic/world/worldNotices.fixture.ts'
import type { WorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { createWorldContents } from '../../session/world/contents.ts'
import { worldDiagnostic } from '../../session/world/handles.ts'
import { isProgram, programOf } from './surfaceProgram.ts'
import { maskOf } from './maskProgram.ts'
import { isRefusal, takeGraphRefusals } from './kept.ts'
import { hearGraphs, sayRefusal, type GraphSaid } from './graphSaid.ts'

const turn = () => new Promise((wake) => setTimeout(wake, 10))

const MASKED = 'Material graph: Not enough components in float3 for component mask ba'
const UNLIKE = 'Material graph: arithmetic between float2 and float3 is undefined'

/** A graph that masks the fourth number of a parameter of three, wired by rank as an editor wires
 *  it: its compile refuses it at the mask (`node`). `spare` adds a node nothing reads: another
 *  program, refused in the same words. */
function masked(spare = false) {
  const g = material.graph('surface')
  const tint = g.vectorParameter('tint', [1, 0.5, 0.25])
  const ba = g.addNode('componentMask', { b: true, a: true }, { input: tint })
  g.output('emissive', g.appendVector(ba, g.constant(0)))
  if (spare) g.constant(7)
  return { g, node: ba.node }
}

/** A graph whose two vectors have no width in common. */
function unlike() {
  const g = material.graph('surface')
  g.output('baseColor', g.add(g.constant(1, 2), g.constant(1, 2, 3)))
  return g
}

/** A graph whose cutout reads the world position, which no raster evaluates: its cutout alone is
 *  dropped. */
function cutout() {
  const g = material.graph('surface')
  g.output('opacityMask', g.componentMask(g.worldPosition(), 'r'))
  return g
}

/** `graph` worn by a material named `name`, and the copy of it a world's table would make. */
function named(name: string, graph: ReturnType<typeof material.graph>, transparent = false) {
  const worn = material.meshStandard({ graph, transparent })
  worn.name = name
  return { worn, copy: () => heldMaterialCopy(worn).graph! }
}

/** The console's warnings from now on, read as they are asked. */
function warnings(t: TestContext) {
  const warn = t.mock.method(console, 'warn', () => {})
  return () => warn.mock.calls.map((call) => String(call.arguments[0]))
}

/** A world open for the test, whose channel a page hears: what it says under `phase`. */
function openWorld(t: TestContext, ...phases: string[]) {
  const diagnostic = worldDiagnostic(() => null)
  const heard = phases.map((phase) => heardOn(phase))
  t.after(() => {
    diagnostic.close()
    for (const { stop } of heard) stop()
    takeGraphRefusals()
  })
  return heard.map(({ heard }) => heard)
}

/** The copy of `worn`'s graph that the contents of the world whose notices are `notices` draw:
 *  what its session compiles. */
async function drawnIn(notices: WorldNotices, worn: Material) {
  const scene = object.group()
  const contents = createWorldContents(scene, notices)
  const mesh = object.mesh(geometry.box(1, 1, 1), worn)
  scene.add(mesh)
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  return contents.seats.get(mesh)!.batch.entry.material.graph!
}

test('a refused graph is said once by its material’s name, the node and the words; the material is drawn from its parameters', async (t) => {
  const warned = warnings(t)
  const [refused] = openWorld(t, 'material-graph-refused')
  const { g, node } = masked()
  const { copy } = named('Terrain', g)
  const first = copy()
  assert.ok(isRefusal(programOf({ graph: first })), 'drawn from its parameters')
  assert.deepEqual(warned(), [
    `[trillion3d] Material "Terrain" is drawn from its parameters: its graph was refused at node ${node}: ${MASKED}`,
  ])
  // The next frame, another pass, another copy of the material: nothing more.
  programOf({ graph: first })
  programOf({ graph: first, transparent: true })
  programOf({ graph: copy() })
  assert.equal(warned().length, 1, 'said once')
  await turn()
  assert.deepEqual(refused, [
    { kind: 'error', material: 'Terrain', node, reason: MASKED, output: null },
  ])
})

test('a graph that compiles again clears its refusal, and a refusal after is said anew', async (t) => {
  const warned = warnings(t)
  const [refused, compiled] = openWorld(t, 'material-graph-refused', 'material-graph-compiled')
  const rock = material.meshStandard({ graph: masked().g })
  rock.name = 'Rock'
  programOf({ graph: rock.graph! })
  rock.graph = masked(true).g
  programOf({ graph: rock.graph })
  const fixed = material.graph('surface')
  fixed.output('emissive', fixed.vectorParameter('tint', [1, 0.5, 0.25]))
  rock.graph = fixed
  assert.ok(!isRefusal(programOf({ graph: fixed })), 'it compiles')
  rock.graph = unlike()
  assert.ok(isRefusal(programOf({ graph: rock.graph })))
  rock.graph = masked().g
  programOf({ graph: rock.graph })
  assert.equal(warned().length, 4, 'refused, in another program, for other words, anew')
  assert.match(warned()[2], /^\[trillion3d\] Material "Rock" .* at node 2: .*float2 and float3/)
  await turn()
  assert.deepEqual(
    refused.map(({ reason }) => reason),
    [MASKED, MASKED, UNLIKE, MASKED],
  )
  assert.deepEqual(compiled, [{ kind: 'info', material: 'Rock' }])
})

test('a graph refused in its transparent pass and compiled in its opaque pass says one refusal, and never that it compiles', async (t) => {
  const warned = warnings(t)
  const [refused, compiled] = openWorld(t, 'material-graph-refused', 'material-graph-compiled')
  const g = material.graph('surface')
  g.output('emissive', g.constant(1, 0, 0))
  g.output('opacity', g.add(g.constant(1, 2), g.constant(1, 2, 3)))
  const { copy } = named('Glass', g, true)
  assert.ok(isRefusal(programOf({ graph: copy(), transparent: true })))
  assert.ok(!isRefusal(programOf({ graph: copy() })), 'the opaque pass reads no opacity')
  programOf({ graph: copy(), transparent: true })
  assert.equal(warned().length, 1, 'one refusal, kept')
  await turn()
  assert.equal(refused.length, 1)
  assert.deepEqual(compiled, [], 'the same program compiled in another pass is no correction')
})

test('a raster output refused alone names the output dropped: the rest of the graph is drawn', async (t) => {
  const warned = warnings(t)
  const [refused] = openWorld(t, 'material-graph-refused')
  const program = programOf({ graph: named('Leaf', cutout()).copy() })
  assert.ok(isProgram(program), 'its program compiles')
  assert.equal(maskOf(program), undefined, 'its cutout dropped')
  assert.match(
    warned()[0],
    /^\[trillion3d\] Material "Leaf" is drawn without its opacityMask output, refused.*world position/,
  )
  await turn()
  assert.equal(refused[0]?.output, 'opacityMask')
})

test('a refusal is said by the world whose table copied the material, once; a world opened after says it too', async (t) => {
  const warned = warnings(t)
  const { heard, stop } = heardOn('material-graph-refused')
  const drawing = worldDiagnostic(() => null)
  const aside = worldDiagnostic(() => null)
  t.after(() => {
    stop()
    aside.close()
    takeGraphRefusals()
  })
  const { worn } = named('Stone', masked().g)
  assert.ok(isRefusal(programOf({ graph: await drawnIn(drawing.notices, worn) })))
  await turn()
  assert.equal(heard.length, 1, 'the world that draws it, not every world open')
  drawing.close()
  const later = worldDiagnostic(() => null)
  t.after(() => later.close())
  assert.ok(isRefusal(programOf({ graph: await drawnIn(later.notices, worn) })))
  await turn()
  assert.deepEqual(
    heard.map(({ material }) => material),
    ['Stone', 'Stone'],
    'a world opened after says it on its own channel',
  )
  assert.equal(warned().length, 1, 'the console once a page')
})

test('a raster output dropped is said by each world that draws the material, and by a world opened after', async (t) => {
  const warned = warnings(t)
  const { heard, stop } = heardOn('material-graph-refused')
  const first = worldDiagnostic(() => null)
  const second = worldDiagnostic(() => null)
  t.after(() => {
    stop()
    second.close()
    takeGraphRefusals()
  })
  const { worn } = named('Leaf', cutout())
  const drop = async (notices: WorldNotices) => {
    const program = programOf({ graph: await drawnIn(notices, worn) })
    assert.ok(isProgram(program))
    assert.equal(maskOf(program), undefined, 'its cutout dropped')
  }
  await drop(first.notices)
  await drop(second.notices)
  await turn()
  assert.deepEqual(
    heard.map(({ output }) => output),
    ['opacityMask', 'opacityMask'],
    'one notice from each world that draws it',
  )
  first.close()
  const later = worldDiagnostic(() => null)
  t.after(() => later.close())
  await drop(later.notices)
  await turn()
  assert.equal(heard.length, 3, 'a world opened after says it on its own channel')
  assert.equal(warned().length, 1, 'the console once a page')
})

test('an ear let go, and a world closed, hear nothing more', (t) => {
  warnings(t)
  const heard: GraphSaid[] = []
  hearGraphs({}, (said) => void heard.push(said))()
  const world = worldDiagnostic(() => null)
  let told = 0
  world.notices.say = () => void told++
  world.close()
  sayRefusal(material.graph('surface'), new Error('said to every world open'))
  assert.deepEqual(heard, [], 'the ear let go')
  assert.equal(told, 0, 'the world closed')
})

test('a graph two materials wear is said, for each copy, as the material the copy is of', (t) => {
  const warned = warnings(t)
  const shared = masked().g
  const moss = named('Moss', shared)
  named('Lichen', shared)
  programOf({ graph: moss.copy() })
  assert.match(warned()[0], /^\[trillion3d\] Material "Moss" is drawn/)
  takeGraphRefusals()
})

test('a material with no name is named by its kind; a world closed says nothing', async (t) => {
  const warned = warnings(t)
  const closed = worldDiagnostic(() => null)
  closed.close()
  const { heard, stop } = heardOn('material-graph-refused')
  t.after(stop)
  const g = unlike()
  material.meshBasic({ graph: g })
  programOf({ graph: g })
  assert.match(warned()[0], /^\[trillion3d\] Material "\(unnamed meshBasic\)" is drawn/)
  await turn()
  assert.deepEqual(heard, [], 'no world open: nothing on the channel')
  takeGraphRefusals()
})

test('a frame that takes no refusal makes nothing: the same empty list each time', () => {
  takeGraphRefusals()
  assert.equal(takeGraphRefusals(), takeGraphRefusals())
})
