// A graph the engine refuses is said once, by its material's name, the node and the checker's words
// — on the console and on the world's channel —, never silent and never again at each frame; the
// material is drawn from its parameters; a graph of the material that compiles again clears it, and
// a refusal after is said anew.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { heldMaterialCopy } from '../../../../sdk-core/src/world/material/materialInstance.ts'
import { heardOn } from '../../diagnostic/world/worldNotices.fixture.ts'
import { worldDiagnostic } from '../../session/world/handles.ts'
import { programOf } from './surfaceProgram.ts'
import { isRefusal, takeGraphRefusals } from './kept.ts'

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

test('a refused graph is said once by its material’s name, the node and the words; the material is drawn from its parameters', async (t) => {
  const warned = warnings(t)
  const [refused] = openWorld(t, 'material-graph-refused')
  const { g, node } = masked()
  const terrain = material.meshStandard({ graph: g })
  terrain.name = 'Terrain'
  assert.ok(isRefusal(programOf({ graph: g })), 'drawn from its parameters')
  assert.deepEqual(warned(), [
    `[trillion3d] Material "Terrain" is drawn from its parameters: its graph was refused at node ${node}: ${MASKED}`,
  ])
  // The next frame, another pass, a world's copy of the material: nothing more.
  programOf({ graph: g })
  programOf({ graph: g, transparent: true })
  programOf({ graph: heldMaterialCopy(terrain).graph! })
  assert.equal(warned().length, 1, 'said once')
  await turn()
  assert.deepEqual(refused, [{ kind: 'error', material: 'Terrain', node, reason: MASKED }])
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
