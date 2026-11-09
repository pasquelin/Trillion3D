// A material of a domain a mesh's surface does not draw is said once a domain, with what draws it,
// and the surface is drawn as the default material: never in silence.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { MATERIAL_DOMAINS } from '../../../../../sdk-core/src/contracts/volumeMaterial.ts'
import { createWorldMaterials } from './materials.ts'
import { DOMAIN_NOT_DRAWN } from './domainNotDrawn.ts'
import { hostSurface } from './surface.ts'
import {
  createWorldNotices,
  noticeDomainNotDrawn,
  worldNoticeListeners,
} from '../../../diagnostic/world/worldNotices.ts'

test('every domain but the surface names what draws it', () => {
  assert.deepEqual(
    Object.keys(DOMAIN_NOT_DRAWN).sort(),
    MATERIAL_DOMAINS.filter((domain) => domain !== 'surface').sort(),
  )
})

test('a post-process material on a mesh is said once, and drawn as the default material', () => {
  const said: [string, string][] = []
  const table = createWorldMaterials(
    undefined,
    (domain, reason) => void said.push([domain, reason]),
  )
  const tint = material.postProcess({ emissive: 0xff0000 })
  table.entryOf(tint)
  table.entryOf(material.postProcess({ emissive: 0x00ff00 }))
  assert.deepEqual(said, [['postProcess', DOMAIN_NOT_DRAWN.postProcess]], 'once a domain')
  table.entryOf(material.lightFunction())
  table.entryOf(material.meshStandard())
  assert.deepEqual(
    said.map(([domain]) => domain),
    ['postProcess', 'lightFunction'],
    'a surface says nothing',
  )
  // The surface the mesh draws is the default material's, white and unlit, not the material's red
  // glow.
  const drawn = hostSurface(tint),
    fallback = hostSurface(material.meshBasic())
  assert.deepEqual(drawn.emissive, fallback.emissive)
  assert.deepEqual(drawn.baseColor, fallback.baseColor)
  assert.equal(drawn.family, fallback.family)
})

test('the world says it on its channel, as a warning', async () => {
  const heard: { phase: string; context: Record<string, unknown> }[] = []
  const stop = worldNoticeListeners.subscribe((notice) => void heard.push(notice))
  const notices = createWorldNotices()
  noticeDomainNotDrawn(notices, 'volume', DOMAIN_NOT_DRAWN.volume)
  await new Promise((resolve) => setTimeout(resolve, 10))
  stop()
  notices.close()
  const notice = heard.find((n) => n.phase === 'material-domain-not-drawn')
  assert.ok(notice, 'said on material-domain-not-drawn')
  assert.equal(notice.context.kind, 'warning')
  assert.equal(notice.context.domain, 'volume')
})
