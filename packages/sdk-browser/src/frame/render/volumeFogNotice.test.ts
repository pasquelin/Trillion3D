// The volume objects no fog shows are said once while it lasts, with what is missing; a scene
// without them, or whose fog builds a volume, says nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ResolvedHeightFog } from '../../../../sdk-core/src/scene/core/fogHeight.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { VOLUME_UNSEEN, noticeVolumesUnseen, volumeUnseenReason } from './volumeFogNotice.ts'

test('what is missing: the height fog, its volume, or the run that builds it', () => {
  const fog = (volumetric: boolean) =>
    ({ volumetric: volumetric ? { farEnd: 1 } : undefined }) as ResolvedHeightFog
  assert.equal(volumeUnseenReason(undefined, false), VOLUME_UNSEEN.noFog)
  assert.equal(volumeUnseenReason(fog(false), false), VOLUME_UNSEEN.noVolume)
  assert.equal(volumeUnseenReason(fog(true), false), VOLUME_UNSEEN.turnedOff)
  assert.equal(volumeUnseenReason(fog(true), true), undefined)
})

test('a scene of volume objects and no fog says it once, again only once they came back', () => {
  const said: { phase: string; details: Record<string, unknown> }[] = []
  const rt = {
    context: { sceneVolumes: { count: 2 } },
    lights: { store: { environment: undefined } },
    diag: {
      engineDiagnostic: (phase: string, _message: string, details: Record<string, unknown>) =>
        void said.push({ phase, details }),
    },
  } as unknown as WebgpuPagesRuntime
  noticeVolumesUnseen(rt)
  noticeVolumesUnseen(rt)
  assert.deepEqual(said, [
    {
      phase: 'volume-without-volumetric-fog',
      details: { kind: 'warning', objects: 2, reason: VOLUME_UNSEEN.noFog },
    },
  ])
  ;(rt.context.sceneVolumes as { count: number }).count = 0
  noticeVolumesUnseen(rt)
  assert.equal(said.length, 1, 'no object, nothing said')
  ;(rt.context.sceneVolumes as { count: number }).count = 1
  noticeVolumesUnseen(rt)
  assert.equal(said.length, 2, 'said again once they came back')
})
