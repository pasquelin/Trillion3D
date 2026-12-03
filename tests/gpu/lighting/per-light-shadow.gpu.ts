// The per-light path (`shadowOnePassProjection: false`) lights a shadowed spot as the one-pass projection
// does. A box shadows a floor from one point spot, its rays started at one point and its masks not
// denoised (`HARD_SHARES`), so that a pixel's share is 0 or 1; the page (`perLightShadowPage.ts`) draws
// it in three worlds and prints the readings as JSON.
//
// THE BOUND. Both paths trace the same light with the same rays, then store the share:
//   - the one-pass mask packs round(15 · share) in four bits (and dithers the share before: a share
//     between two sixteenths lands on either), so it holds a share to within 1/15;
//   - the per-light mask holds e = sqrt(share) in eight bits: ê = round(255 · e) / 255,
//     |ê − e| ≤ 1/510, and the lighting reads ê², so |ê² − share| = |ê − e| · (ê + e) ≤ 2/510 = 1/255.
// A share of 0 or 1 is held exactly by both (0 and 15/15; 0 and 255/255), and the light term after the
// mask is the same function (`declaredLight`) added in the same order (one light), so the images are
// one image: the bound is 0 levels, and one level is allowed for the order of the floating-point sums,
// over the noise two worlds of one configuration already draw (`NOISE_LEVELS`, the reading's
// `sameConfiguration`), which no path can be asked to beat.
// A share strictly between 0 and 1 — a soft source, many rays, an edge the masks' denoise averages —
// has no such bound once the denoise (on by default) runs. Each rounding differs by at most 1/15 + 1/255
// of the light's term, the one-pass mask's four bits setting it; but the denoise reads the shares it
// filters: a tap's weight falls with its share's distance from the pixel's (`dnValueWeight`), and its
// outer taps stand round(2·reach) pixels away, the reach widened by the spread of the shares around
// (`dnReach`). The two paths round the shares differently (four bits after a dither, eight bits of their
// root, again after each pass), so they weigh and place their taps differently, and a difference of
// 1/15 can move an outer tap across an edge: a whole share. The only bound per pixel left is the light's
// whole term, which a per-light layer left unfiltered meets too. So the default case is not compared
// with the one-pass image here (this floor's edges differ by up to 36 levels with the denoise on); the
// per-light layer's denoise is proved on the kit's device (`perLightAfterLayer.test.ts`), and the path's
// handing it to its frame here: the per-light image with the denoise on differs from the one without
// beyond the worlds' noise (`denoised`). Nor does a pixel lie in one path's shadow alone: a lit pixel
// either path's mask quantisation darkens by at most 1/15 + 1/255 of its level (`darkenedApartOf`).
//
//   node bench/dawn/proofs.ts tests/gpu/lighting/per-light-shadow.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import { NOISE_LEVELS } from './perLightShadowReading.ts'

/** Levels two images of hard shadows may differ by: the order of the sums, over the worlds' own noise. */
const BOUND_LEVELS = 1 + NOISE_LEVELS

test('a shadowed spot lit by its own draw is the image the one-pass projection draws', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'perLightShadowPage.ts'),
    'perLightShadow',
  )) as typeof import('./perLightShadowPage.ts')
  const pageErrors: string[] = []
  const read = await runOnDawn(page.run, undefined, pageErrors)
  console.log(JSON.stringify(read))
  assert.deepEqual([...(read.errors ?? []), ...pageErrors], [])
  // The shadow is there on both paths, and no pixel lies in one path's shadow alone: darkened past the threshold by one, left lit by
  // the other (`darkenedApartOf`). A pixel both darken, on either side of the threshold, is the light's term, held below.
  assert.ok(
    read.darkened.onePass > 200,
    `the one-pass shadow darkens pixels: ${read.darkened.onePass}`,
  )
  assert.ok(
    read.darkened.perLight > 200,
    `the per-light shadow darkens pixels: ${read.darkened.perLight}`,
  )
  assert.equal(
    read.darkenedApart.count,
    0,
    `pixels darkened by one path alone: ${JSON.stringify(read.darkenedApart)}`,
  )
  assert.ok(
    read.against.maxChannelError <= BOUND_LEVELS,
    `images differ by ${read.against.maxChannelError}`,
  )
  // The path hands its frame the mask denoise (`takePerLightPath`): with it on, a light's layer is
  // filtered at the shadow's edges, beyond the noise of two worlds of one configuration.
  assert.ok(
    read.denoised.maxChannelError > BOUND_LEVELS,
    `the denoise changes the per-light image by ${read.denoised.maxChannelError} levels`,
  )
})
