// The view of the screen probes' history's frames (`'screen-probe-history-frames'`, `SP_FLAG_HISTORY_VIEW`): a raw view of the bounced
// light listed with the probes, the flag its image raises, every lit pixel set aside while it is drawn, and the counts the lighting is
// given in place of a pixel's words.
import test from 'node:test'
import assert from 'node:assert/strict'
import { IMAGE_READS } from './screen/imageReads.fixture.ts'
import { screenProbeFlags } from './screen/modeFlags.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { DIAGNOSTICS } from '../../../../sdk-core/src/diagnostic/views.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'
import {
  BOUNCE_LIGHT_VIEW,
  keepsBeautyChain,
  lightViewCode,
  showsRaw,
  taaViewCode,
} from '../../visibility/shader/shadeMode.ts'
import {
  type Pixel,
  words,
  written,
  AT,
  fieldOf,
  filterOf,
  near,
} from './screenProbeYoung.fixture.ts'

test('the view of the history’s frames is a raw view of the bounced light alone, listed with the probes, and its image raises the flag', () => {
  const mode = 'screen-probe-history-frames'
  assert.equal(lightViewCode(mode), BOUNCE_LIGHT_VIEW)
  assert.ok(showsRaw(mode) && !keepsBeautyChain(mode))
  assert.equal(taaViewCode(mode), 1, 'the counts stored, not accumulated by the temporal resolve')
  assert.deepEqual([DIAGNOSTICS[mode].group, DIAGNOSTICS[mode].available], ['probes', true])
  const settings = screenProbeSettings()
  assert.equal(
    screenProbeFlags(settings, { ...IMAGE_READS, historyView: true }) & F.historyView,
    F.historyView,
  )
  assert.equal(screenProbeFlags(settings, IMAGE_READS) & F.historyView, 0, 'none at any other view')
  assert.equal(
    screenProbeFlags(settings, { ...IMAGE_READS, youngHistory: true }) & F.youngHistory,
    F.youngHistory,
    'the young history’s words held: the bit that lets pixels be set aside',
  )
  assert.equal(
    screenProbeFlags(settings, IMAGE_READS) & F.youngHistory,
    0,
    'none where they are not',
  )
})

test('while the view of the history’s frames is drawn, the temporal pass sets every lit pixel aside, a settled one too', () => {
  const settled = temporalPixel(
    {
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 1, 0, 0.6],
      hood: [
        [0, 1, 0, 0.6],
        [0.2, 0.2, 0.2, 0.2],
      ],
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts: [LONGEST, 0, LONGEST] },
    },
    F.temporal | F.occlusion | F.occlusionTemporal | F.youngHistory | F.historyView,
  )
  assert.ok(settled.aside)
  assert.equal(settled.youngTiles.count, 1, 'its tile listed')
  assert.equal(settled.frames, LONGEST, 'its counts as they are')
})

test('the view of the history’s frames gives the lighting a pixel’s counts in place of its words, under the exposure, and sets its words aside as written', () => {
  const exposure = 0.25
  const shown = (own: Pixel) => {
    const { filtered, aside } = filterOf(fieldOf(own, { light: 0.5, occlusion: 0.5, frames: 0 }), {
      flags: F.historyView,
      exposure,
    })
    assert.deepEqual(aside.at(AT), written(own).word, 'its history’s words set aside')
    const word = filtered.at(AT)!
    const occlusion = words.spBentUnpack(word[3])
    near(occlusion[3], 1, 'all open: the lighting reads its light')
    near(occlusion[1], 1, 'along its normal')
    return words.unpackLight(word[0]).map((c) => c * exposure)
  }
  // Two images of light, the longest of occlusion: red a fifth, green full, blue where the filter stands in; eight: none.
  const cases: [string, number, number[]][] = [
    ['young', 2, [0.2, 1, 1]],
    ['settled', 8, [0.8, 1, 0]],
  ]
  for (const [what, frames, expected] of cases) {
    const counts = shown({
      light: 1,
      occlusion: 0.9,
      frames,
      occlusionFrames: LONGEST,
      aside: true,
    })
    for (const [k, c] of expected.entries()) near(counts[k], c, `${what}, channel ${k}`, 0.01)
  }
})
