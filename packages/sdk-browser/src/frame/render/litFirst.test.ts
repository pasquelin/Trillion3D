// Under a view of a lighting term, the image the view keeps for the next image's stages is the one
// beauty would have kept: the lit surfaces, never the view's term, which the reflections' screen
// stage read as the world's light (black on a mirror under `reflections` wherever it answered), and
// which the screen probes' screen traces were turned off for under `indirect-diffuse`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { drawLit, litFirstOf } from './litFirst.ts'
import type { LitImage } from '../../lighting/reflections/litImage.ts'
import {
  BOUNCE_LIGHT_VIEW,
  INDIRECT_DIFFUSE_LIGHT_VIEW,
  lightViewCode,
} from '../../visibility/shader/shadeMode.ts'

const HDR = { label: 'hdr' } as unknown as GPUTextureView
const KEPT = { label: 'kept' } as unknown as GPUTextureView
const ENCODER = {} as GPUCommandEncoder
const SIZE = [4, 4]

/** A lighting that records its draws, each as its target and the term it draws, and the hold. */
function recorded() {
  const done: string[] = []
  let term = 0
  const deferred = {
    showLightView: (_: GPUCommandEncoder, code: number) => void (term = code),
    light: (_: GPUCommandEncoder, hdr: GPUTextureView) => {
      done.push(`${(hdr as unknown as { label: string }).label} ${term}`)
      return 1
    },
  }
  return { done, deferred, hold: () => void done.push('held') }
}

const keptImage = () => ({ image: { view: KEPT }, written: false }) as unknown as LitImage

test('beauty draws its lit image once into the HDR target, asking nothing of a kept image', () => {
  let asked = false
  const kept = () => {
    asked = true
    return keptImage()
  }
  assert.equal(litFirstOf(0, kept), undefined)
  assert.ok(!asked, 'one comparison')
  const { done, deferred, hold } = recorded()
  assert.equal(drawLit(deferred, ENCODER, HDR, SIZE, 0, undefined, hold), 1)
  assert.deepEqual(done, ['hdr 0'])
})

test('under each view of a lighting term the kept image is lit as beauty, held, then the view drawn', () => {
  const views = [
    lightViewCode('reflections'),
    lightViewCode('shadows'),
    lightViewCode('lighting'),
    BOUNCE_LIGHT_VIEW,
    INDIRECT_DIFFUSE_LIGHT_VIEW,
  ]
  assert.deepEqual(views, [1, 2, 3, 4, 5])
  for (const view of views) {
    const first = litFirstOf(view, keptImage)!
    const { done, deferred, hold } = recorded()
    assert.equal(drawLit(deferred, ENCODER, HDR, SIZE, view, first, hold), 2)
    // Beauty's draw (the term 0, as with no view) into the kept image, held, adopted as it stands;
    // the view's term into the HDR target the image goes on from.
    assert.deepEqual(done, ['kept 0', 'held', `hdr ${view}`])
    assert.ok(first.written)
  }
  // A view that keeps no image draws its term alone, as before.
  const { done, deferred, hold } = recorded()
  drawLit(
    deferred,
    ENCODER,
    HDR,
    SIZE,
    1,
    litFirstOf(1, () => undefined),
    hold,
  )
  assert.deepEqual(done, ['hdr 1'])
})

test('the screen probes trace the screen under the view of the indirect diffuse light', () => {
  // Their screen stage reads the kept image, beauty's under every view: no view turns it off.
  const frame = readFileSync(
    new URL('../../lighting/bounce/screen/frame.ts', import.meta.url),
    'utf8',
  )
  const from = frame.indexOf('function imageReads(')
  const reads = frame.slice(from, frame.indexOf('const velocity', from))
  assert.ok(from >= 0 && reads.length > 0)
  assert.match(reads, /const screen = screenTraceable\(reflection\.frame, held\)\n/)
  assert.doesNotMatch(reads, /lightViewCode|LIGHT_VIEW/)
})
