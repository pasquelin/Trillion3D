// A scene saved before the engine renamed its names — its materials' kinds, fields and values, its
// nodes' switches, its lights' shadow numbers and light pattern — reads back as its twin saved
// under the new names (`RENAMED`, `RENAMED_VALUES`): the same scene, saved again the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RENAMED, RENAMED_VALUES } from '../../../../sdk-core/src/contracts/renamedNames.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { sceneWithLoads } from './savedScene.fixture.ts'

/** The old name of each new one of `table`. */
const oldNames = (table: Readonly<Record<string, string>>) =>
  new Map(Object.entries(table).map(([old, name]) => [name, old]))
const OLD_KEY = oldNames(RENAMED.key)
const OLD_DOMAIN = oldNames(RENAMED.materialDomain)
const OLD_VALUE = new Map(
  Object.entries(RENAMED_VALUES).map(([field, values]) => [field, oldNames(values)]),
)

/** `saved`, a saved scene's JSON, as the engine wrote it before the rename: each key and value under
 *  its old name — a page's own `userData` as it is —, the names changed counted in `changed`. */
function savedBefore(saved: unknown, changed: string[], key = ''): unknown {
  if (Array.isArray(saved)) return saved.map((item) => savedBefore(item, changed))
  if (saved && typeof saved === 'object') {
    if (key === 'userData') return saved
    return Object.fromEntries(
      Object.entries(saved).map(([name, value]) => {
        const old = OLD_KEY.get(name)
        if (old) changed.push(old)
        return [old ?? name, savedBefore(value, changed, name)]
      }),
    )
  }
  if (typeof saved !== 'string') return saved
  const old =
    key === 'kind' || key === 'domain' ? OLD_DOMAIN.get(saved) : OLD_VALUE.get(key)?.get(saved)
  if (old) changed.push(old)
  return old ?? saved
}

test('a scene saved under the names before the rename reads back as its twin saved under the new ones', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const scene = sceneWithLoads([])
  const glass = object.mesh(
    geometry.box(1, 1, 1),
    material.meshStandard({ transparent: true, opacity: 0.5, litFrom: 'volumeSurface' }),
  )
  glass.lightGroups = { channel0: false, channel1: true, channel2: false }
  glass.renderMarkedDepth = true
  glass.markedDepthStencilValue = 3
  const sun = light.directional({
    fieldShadowCascade: false,
    fieldShadowDistance: 50,
    fieldShadowTraceDistance: 20,
    lightPattern: material.lightPattern(),
    lightPatternFadeDistance: 500,
    lightPatternDisabledBrightness: 0.25,
  })
  sun.lightGroups = { channel0: true, channel1: false, channel2: true }
  scene.add(glass, sun)
  const saved = JSON.parse(JSON.stringify(scene.toJSON())) as object
  const changed: string[] = []
  const before = savedBefore(saved, changed) as typeof saved
  const olds = [
    ...[
      'litFrom',
      'lightGroups',
      'renderMarkedDepth',
      'markedDepthStencilValue',
      'fieldShadowCascade',
      'fieldShadowDistance',
      'fieldShadowTraceDistance',
      'lightPattern',
      'lightPatternFadeDistance',
      'lightPatternDisabledBrightness',
    ].map((name) => OLD_KEY.get(name)),
    OLD_VALUE.get('litFrom')?.get('volumeSurface'),
    OLD_DOMAIN.get('lightPattern'),
  ]
  for (const old of olds) assert.ok(old && changed.includes(old), `the scene saved before holds ${old}`)
  const again = sceneWithLoads([])
  await again.fromJSON(before)
  assert.deepEqual(JSON.parse(JSON.stringify(again.toJSON())), saved)
})
