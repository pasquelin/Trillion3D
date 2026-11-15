import test from 'node:test'
import assert from 'node:assert/strict'
import { canvasFollower } from './interactiveResize.ts'
import { interactiveOptions } from './interactiveOptions.ts'
import type { MeasuredWorldOptions } from './options.ts'

// Behaviour: a session its page leads (`interactive: false`) follows its canvas's CSS box before
// each frame it draws (`canvasFollower`, `world.render()`), at every change of the box, and the
// options its host gave stay as given. Its options were the host's own object: the first size
// measured was written there and read back as the host's, the box never followed again — a page's
// canvas resized from 320 × 240 to 480 × 360 kept drawing at 320 × 240.
test('a session its page leads follows its canvas box at every change, its host’s options as given', () => {
  const box = { width: 320, height: 240 }
  const canvas = {
    get clientWidth() {
      return box.width
    },
    get clientHeight() {
      return box.height
    },
    ...{ width: 960, height: 540, ownerDocument: { defaultView: { devicePixelRatio: 1 } } },
  } as unknown as HTMLCanvasElement
  const host: MeasuredWorldOptions = { manifestUrl: '', interactive: false, pixelRatio: 1 }
  const options = interactiveOptions(canvas, host)
  const sizes: [number, number][] = []
  const follow = canvasFollower(
    { canvas, options, state: { disposed: false } } as never,
    { resize: (width: number, height: number) => void sizes.push([width, height]) },
    host,
  )
  assert.equal(follow(), true, 'the first box')
  assert.equal(follow(), false, 'a box that did not move asks nothing')
  Object.assign(box, { width: 480, height: 360 })
  assert.equal(follow(), true, 'the box resized')
  Object.assign(box, { width: 320, height: 240 })
  assert.equal(follow(), true, 'and back')
  assert.deepEqual(sizes, [
    [320, 240],
    [480, 360],
    [320, 240],
  ])
  assert.deepEqual([host.width, host.height], [undefined, undefined], 'the host set no size')
})
