// What the probe of the materials' reads (`materialReads.ts`) finds a state of a kind reads: every
// field written, a field read where one of its values changes a word the passes of that state read
// (`materialReadWords.ts`) — never set aside by the output it stands for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { MaterialParameters } from '../../../packages/sdk-core/src/world/material/materialParameters.ts'
import { readsInState } from './materialReads.ts'
import { probing, readState } from './materialReadProbe.ts'

/** The facts `[kind, state, reads, leaves]`, each said as the probe reads the state. */
function probed(facts: readonly [string, MaterialParameters, string[], string[]][]) {
  probing((p) => {
    for (const [kind, state, read, unread] of facts) {
      const found = readsInState(kind, state, p)
      const label = `${kind} ${JSON.stringify(state, (_key, value: unknown) => ((value as { isTexture?: boolean })?.isTexture ? '#texture' : value))}`
      const said = (names: string[]) =>
        names.map((name) => `${label} ${found.has(name) ? 'reads' : 'leaves'} ${name}`)
      assert.deepEqual(
        said(read),
        read.map((name) => `${label} reads ${name}`),
      )
      assert.deepEqual(
        said(unread),
        unread.map((name) => `${label} leaves ${name}`),
      )
    }
  })
}

test('a plain cutout reads its opacity, whatever its kind', () => {
  probed([
    ['meshStandard', { alphaTest: 0.5 }, ['opacity', 'ditherOpacityMask'], ['transparentShadow']],
    ['meshBasic', { alphaTest: 0.5 }, ['opacity'], []],
    ['meshStandard', {}, [], ['opacity', 'ditherOpacityMask']],
  ])
})

test('a layer that holds out reads its coverage alone', () => {
  probed([
    [
      'meshStandard',
      { transparent: true, blending: 'alphaHoldout' },
      ['opacity', 'map', 'vertexColors'],
      ['color', 'metalness', 'emissive', 'roughnessMap', 'ior'],
    ],
  ])
})

test('a blended lit surface reads its cloth and its coat’s normal map', () => {
  const cloth = ['sheenColor', 'sheenRoughness', 'sheenColorMap', 'sheenRoughnessMap']
  probed([
    ['meshStandard', { transparent: true, sheen: 0.5, sheenRoughness: 0.5 }, cloth, []],
    ['meshStandard', { transparent: true, sheenRoughness: 0.5 }, ['sheen'], []],
    ['meshStandard', { transparent: true }, ['clearcoatNormalMap', 'clearcoat'], []],
  ])
})

test('the unlit model reads its glow alone: no lobe, no metal', () => {
  probed([
    [
      'meshStandard',
      { shadingModel: 'unlit' },
      ['emissive'],
      ['clearcoat', 'sheenColor', 'metalness'],
    ],
  ])
})

test('a glow’s intensity is read beside its colour, a masked sky’s among them', () => {
  probed([
    ['meshBasic', { sky: true, alphaTest: 0.5 }, ['emissive', 'emissiveIntensity'], []],
    ['points', { sky: true, alphaTest: 0.5 }, ['emissiveIntensity'], []],
    ['meshBasic', { alphaTest: 0.5 }, [], ['emissive', 'emissiveIntensity']],
  ])
})

test('a thin subsurface’s opacity is read by the subsurface models and a two-sided sheet alone', () => {
  probed([
    ['meshStandard', { shadingModel: 'subsurface' }, ['subsurfaceOpacity'], []],
    ['meshStandard', { side: 'double' }, ['subsurfaceOpacity'], []],
    ['meshStandard', {}, [], ['subsurfaceOpacity']],
    ['meshStandard', { shadingModel: 'hair', side: 'double' }, [], ['subsurfaceOpacity']],
    ['meshStandard', { shadingModel: 'eye' }, ['irisMask'], ['subsurfaceOpacity']],
  ])
})

test('a thin transmission’s colour is read by the opaque sheet and skin, and by every blended lit layer', () => {
  const thin = ['subsurfaceColor', 'subsurfaceMap']
  const blended = { transparent: true, side: 'double' } as const
  probed([
    ['meshStandard', { shadingModel: 'eye', ...blended }, thin, []],
    ['meshStandard', { shadingModel: 'toon', ...blended }, thin, []],
    ['meshStandard', { shadingModel: 'hair', ...blended }, thin, []],
    ['meshStandard', { shadingModel: 'eye', side: 'double' }, [], thin],
    ['meshStandard', { shadingModel: 'hair', side: 'double' }, [], thin],
    ['meshStandard', { side: 'double' }, thin, []],
    ['meshStandard', { shadingModel: 'preintegratedSkin' }, ['subsurfaceColor'], []],
    ['meshStandard', {}, [], thin],
  ])
})

test('a worn graph replaces the fields of its outputs, wired or not; a masked one reads its clip', () => {
  const worn = (mask: boolean) => {
    const graph = material.graph('surface')
    graph.output('emissive', graph.constant(1, 0, 0))
    if (mask) graph.output('opacityMask', graph.constant(0.5))
    return { graph } as MaterialParameters
  }
  const replaced = ['color', 'map', 'metalness', 'roughness', 'normalMap', 'clearcoat', 'opacity']
  probed([
    ['meshStandard', worn(false), ['side', 'transmission'], [...replaced, 'opacityMaskClipValue']],
    ['meshStandard', worn(true), ['opacityMaskClipValue'], replaced],
    ['meshStandard', {}, ['color', 'map', 'metalness'], ['opacityMaskClipValue']],
  ])
})

test('a surface its passes refuse is no state: a transmission held out or added', () => {
  probing((p) => {
    const refused = (state: MaterialParameters) => readState('meshStandard', state, p)?.reading
    assert.equal(
      refused({ transparent: true, blending: 'alphaHoldout', transmission: 0.5 }),
      undefined,
    )
    assert.equal(refused({ blending: 'additive', transmission: 0.5 }), undefined)
    assert.equal(refused({ blending: 'multiply', transmission: 0.5 }), undefined)
    assert.notEqual(refused({ transparent: true, transmission: 0.5 }), undefined)
  })
})
