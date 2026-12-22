// The layers' mark stage is one a browser's device makes: its programs over the layouts its pass binds, at the limits WebGPU guarantees, on a
// device with no GPU behind it (`nullDevice.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { openNullDevice } from '../../../../../../../tests/kit/device/nullDevice.ts'
import {
  blendGraphPrograms,
  waterGraphPrograms,
} from '../../../../gpu/core/engineShaders.blend.fixture.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { NO_WPO } from '../../../../materials/graph/wpoProgram.ts'
import type { LayerMarkSource } from '../../../../blend/stagePipelines.ts'
import { ASKED, TRACES } from '../markedMaps.fixture.ts'
import { layerMarksStage } from './layerMarksStage.ts'

const SAMPLES = { quality: 0, localShadows: false }

test('the device makes the stage of every source: each way to read the shadows, the graphs, the clipping, the throttle', async () => {
  const device = await openNullDevice()
  const prefiltered = pagedShadowLayout({
    coverMode: 'suns',
    fullMapCapacity: 63,
    sunMapCapacity: 18,
    prefilteredDistant: true,
  })
  for (const layout of [SUNS_LAYOUT, prefiltered])
    for (const translucentShadow of [TRACES, ASKED, SAMPLES])
      for (const graphs of [[], blendGraphPrograms(), waterGraphPrograms()])
        for (const clipping of [undefined, 'distance', 'pixel'] as const)
          for (const throttled of [false, true]) {
            const source: LayerMarkSource = { translucentShadow, graphs, clipping, offsets: NO_WPO }
            const stage = layerMarksStage(device, source, layout, throttled)
            await assert.doesNotReject(
              stage.prepare(),
              JSON.stringify([
                translucentShadow,
                graphs.length,
                clipping,
                throttled,
                layout === prefiltered,
              ]),
            )
            assert.ok(stage.ready)
          }
  device.destroy()
})
