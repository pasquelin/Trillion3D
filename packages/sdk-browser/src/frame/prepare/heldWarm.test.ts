// A cell file held under an actor asks its placements' geometry while it waits for its cell
// (`heldWarm.ts`), as an actor warming does: the pages of its first bundles past its root cover, the
// coarsest levels first, for the warm-up's frames, asked again as they run out; none once it is
// held no more — so the image its cell swaps in draws its sources from finer pages than its roots.
import test from 'node:test'
import assert from 'node:assert/strict'
import { warmHeldFiles } from './heldWarm.ts'

test('a placement held under an actor asks the pages past its root cover, the coarsest first, once a warm-up', () => {
  // A root page in its bundle; past it a finer level, then a coarser one, each in its own bundle;
  // and a page the root's bundle holds, which the root cover holds with it.
  const pages = [
    { parentError: null, streamUrl: 'root', level: 2 },
    { parentError: 1, streamUrl: 'fine', level: 0 },
    { parentError: 1, streamUrl: 'coarse', level: 1 },
    { parentError: 1, streamUrl: 'root', level: 1 },
  ]
  const asked: [number[], number][] = []
  let held = true
  const rt = {
    context: {},
    views: { mainImages: 0 },
    layout: { selectionRoots: [{ pages, packedBase: 100 }] },
    services: {
      residency: { prefetch: (at: number[], updates: number) => void asked.push([at, updates]) },
    },
    run: {
      gpuSelection: { world: { heldPlacements: (visit: (w: number) => void) => held && visit(0) } },
    },
  }
  const image = (main: number) => {
    rt.views.mainImages = main
    warmHeldFiles(rt as never)
  }
  image(0)
  assert.deepEqual(asked, [[[102, 101], 5]], "past its root's bundle, the coarser first, 5 updates")
  image(4)
  assert.equal(asked.length, 1, 'asked again only as its updates run out')
  image(5)
  assert.equal(asked.length, 2)
  held = false
  image(10)
  assert.equal(asked.length, 2, 'held no more: nothing asked')
})
