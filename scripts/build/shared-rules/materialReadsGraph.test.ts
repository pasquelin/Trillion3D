// What a graph changes of what each kind of material reads (`MATERIAL_READS.graph`), the blend its
// rows name (`materialBlend`), the states the probe reads a kind in, and what the API takes that no
// kind draws: named so, taken by its member and by name alike, and kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MATERIAL_READS } from '../../../packages/sdk-core/src/llm/materialReads.ts'
import { materialBlend } from '../../../packages/sdk-core/src/llm/materialBlend.ts'
import type { Material } from '../../../packages/sdk-core/src/world/material/material.ts'
import type { MaterialParameters } from '../../../packages/sdk-core/src/world/material/materialParameters.ts'
import { readField, writeField } from '../../../packages/sdk-core/src/world/fields/fieldWrite.ts'
import { FIELD_KINDS } from '../../../packages/sdk-core/src/world/fields/fieldTables.ts'
import {
  FIELD_OUTPUTS,
  GRAPH_SETTINGS,
} from '../../../packages/sdk-core/src/world/material/graph/fieldOutputs.ts'
import { Geometry } from '../../../packages/sdk-core/src/world/geometry/geometry.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { blendOf, fieldsOf, MATERIAL_MAPS, MATERIAL_PARAMETERS } from './materialReads.ts'
import { KIND_PRIMITIVES, probing, readMaterial, readState, sameRead } from './materialReadProbe.ts'
import { switchesOf } from './materialReadStates.ts'
import { MAKERS } from './objectMakers.ts'
import { holds } from './materialReads.fixture.ts'

const { kinds, graph, notDrawn } = MATERIAL_READS

test('a graph worn replaces the fields that stand for its outputs, wired or not; a setting only a graph reads is said so', () => {
  assert.deepEqual(graph.outputs.baseColor, ['color', 'map'])
  assert.deepEqual(graph.outputs.metallic, ['metalness', 'metalnessMap'])
  assert.deepEqual(graph.settings, GRAPH_SETTINGS)
  const graphOnly = Object.keys(GRAPH_SETTINGS)
  const replaced = ['color', 'map', 'metalness', 'metalnessMap', 'roughness', 'normalMap']
  holds([
    [
      'meshStandard',
      graphOnly.filter((name) => name !== 'opacityMaskClipValue'),
      [],
      '',
      'opaque',
      true,
    ],
    ['meshStandard', [], graphOnly],
    ['meshStandard', ['transparent', 'alphaTest', 'side'], replaced, '', 'opaque', true],
    [
      'meshStandard',
      [],
      ['emissive', 'emissiveIntensity', 'clearcoat', 'sheenColor'],
      '',
      'blend',
      true,
    ],
    ['meshBasic', ['opacityMaskClipValue'], ['color', 'map'], '', 'mask', true],
    ['meshNormal', [], graphOnly, '', 'mask', true],
    ['volume', [], graphOnly],
  ])
  // Every field a link names is one a material takes.
  const taken = new Set([...MATERIAL_PARAMETERS, ...MATERIAL_MAPS])
  const linked = [FIELD_OUTPUTS, GRAPH_SETTINGS].flatMap((t) => Object.keys(t))
  assert.deepEqual(
    linked.filter((name) => !taken.has(name)),
    [],
  )
})

test('a model and a blend listed together name a model and a blend', () => {
  const blends = [
    'opaque',
    'mask',
    'blend',
    'additive',
    'subtractive',
    'multiply',
    'alphaComposite',
    'alphaHoldout',
    'transmissive',
  ]
  for (const [kind, own] of Object.entries(kinds))
    for (const [model, joint] of Object.entries(own.joint ?? {})) {
      assert.ok((FIELD_KINDS.Material.shadingModel as readonly string[]).includes(model), kind)
      for (const blend of Object.keys(joint)) assert.ok(blends.includes(blend), `${kind} ${blend}`)
    }
})

test('the blend a row names is the published rule’s: a sky opaque, a transmission un-blended transmissive', () => {
  const cases: [string, MaterialParameters, string][] = [
    ['meshStandard', {}, 'opaque'],
    ['meshStandard', { sky: true, transparent: true }, 'opaque'],
    ['meshStandard', { sky: true, alphaTest: 0.5 }, 'mask'],
    ['meshStandard', { transmission: 0.5, alphaTest: 0.5 }, 'transmissive'],
    ['meshStandard', { transmission: 0.5, transparent: true }, 'blend'],
    ['meshStandard', { blending: 'additive' }, 'additive'],
    ['meshStandard', { transparent: true, blending: 'multiply' }, 'multiply'],
    ['meshStandard', { blending: 'subtractive', sky: true }, 'opaque'],
    ['meshStandard', { transparent: true, blending: 'alphaComposite' }, 'alphaComposite'],
    ['meshStandard', { blending: 'alphaHoldout' }, 'alphaHoldout'],
    ['meshBasic', { transmission: 0.5 }, 'opaque'],
    ['meshLambert', { alphaTest: 0.5 }, 'mask'],
    ['shadow', {}, 'blend'],
    ['shadow', { sky: true }, 'opaque'],
  ]
  probing((p) => {
    for (const [kind, state, blend] of cases) {
      const fresh = MAKERS.Material.make(kind)
      const m = Object.assign(fresh.object as Material, state)
      const label = `${kind} ${JSON.stringify(state)}`
      assert.equal(materialBlend(kind, m as never), blend, label)
      fresh.release()
      assert.equal(blendOf(readState(kind, state, p)!.reading!), blend, `${label}: the engine`)
    }
  })
  // A kind no surface material is of names no blend.
  for (const kind of ['volume', 'postProcess', 'unknown'])
    assert.throws(() => materialBlend(kind, {}), TypeError, kind)
  for (const kind of Object.keys(kinds))
    if (kinds[kind]!.blends) assert.doesNotThrow(() => materialBlend(kind, {}), kind)
})

test('every value of a switch or a word but its fresh one is a state, a sky’s and a side’s among them', () => {
  probing((p) => {
    for (const kind of Object.keys(kinds)) {
      const { all, gates } = switchesOf(kind, p.texture)
      const fresh = MAKERS.Material.make(kind)
      const held = (states: object[], state: object) => states.some((one) => sameRead(one, state))
      for (const [name, kindOf] of Object.entries(FIELD_KINDS.Material)) {
        const values = kindOf === 'boolean' ? [true, false] : Array.isArray(kindOf) ? kindOf : []
        for (const value of name === 'shadingModel' ? [] : values)
          if ((fresh.object as Material)[name] !== value)
            assert.ok(held(all, { [name]: value }), `${kind}.${name} = ${String(value)}`)
      }
      fresh.release()
      for (const state of [
        { sky: true },
        { side: 'double' },
        { side: 'back' },
        { wireframe: true },
      ])
        assert.ok(held(gates, state), `${kind} ${JSON.stringify(state)}`)
    }
  })
  // A sky reads what an unlit surface reads, its glow among it, whatever its kind.
  holds([['meshBasic', ['emissive', 'emissiveMap', 'emissiveIntensity'], []]])
})

test('the kinds are drawn as the objects made for them draw them', () => {
  const geometry = new Geometry()
  const made = [
    object.points(geometry),
    object.lineSegments(geometry),
    object.sprite(material.sprite()),
  ]
  assert.deepEqual(
    made.map((mesh) => [(mesh.material as Material).kind, mesh.primitive]),
    Object.entries(KIND_PRIMITIVES).filter(([kind]) => kind !== 'lineDashed'),
  )
  for (const mesh of made) mesh.destroy()
})

test('what no kind reads is named not drawn or refused by all, and what is named not drawn no kind reads', () => {
  const read = new Set<string>()
  for (const own of Object.values(kinds))
    for (const name of [...own.parameters, ...own.maps]) read.add(name)
  const all = [...MATERIAL_PARAMETERS, ...MATERIAL_MAPS]
  const unread = all.filter((name) => !read.has(name))
  // A map every kind refuses at the write (`unreadMapRefusal`: a tone ramp) is never taken.
  const refused = probing((p) =>
    MATERIAL_MAPS.filter((name) =>
      Object.keys(kinds).every(
        (kind) => readMaterial(kind, (m) => (m[name] = p.texture), p) === undefined,
      ),
    ),
  )
  assert.deepEqual(refused, ['gradientMap'])
  assert.deepEqual(
    unread,
    all.filter((name) => name in notDrawn || refused.includes(name)),
  )
  assert.deepEqual(
    Object.keys(notDrawn).filter((name) => read.has(name)),
    [],
  )
  assert.ok(unread.includes('iridescence') && notDrawn.iridescence, 'read by no kind until drawn')
})

test('a field a kind does not read is taken by its member and by name alike, and kept', () => {
  probing((p) => {
    const apart: string[] = []
    for (const [kind, own] of Object.entries(kinds))
      for (const [name, values] of fieldsOf(p.texture).slice(0, MATERIAL_PARAMETERS.length))
        if (!own.parameters.includes(name))
          for (const value of values) {
            const typed = readMaterial(kind, (m) => (m[name] = value), p)
            const byName = readMaterial(
              kind,
              (m) => {
                writeField(m, 'Material', name, value)
                assert.deepEqual(readField(m, 'Material', name), value, `${kind}.${name} is kept`)
              },
              p,
            )
            if (!sameRead(typed, byName)) apart.push(`${kind}.${name}`)
          }
    assert.deepEqual(apart, [], 'each is drawn as its member draws it')
  })
})
