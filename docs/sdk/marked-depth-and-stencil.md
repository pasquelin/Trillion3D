# Marked depth and stencil

A second depth of the view, and a stencil beside it, holding **only the objects that ask for it**,
whatever stands in front of them: what an outline or post-process reads against the scene's depth.
An object asks with three properties, each saved with the world when not at its default:

- **`renderMarkedDepth`** (boolean, `false`): the object is drawn into the marked depth.
- **`markedDepthStencilValue`** (whole number 0 to 255, `0`): the value its pixels write into the
  custom stencil.
- **`markedDepthStencilWriteMask`** (`'default'`): how it writes it. `'default'` writes the whole
  value; `255`, or one bit (`1`, `2`, `4`, `8`, `16`, `32`, `64`, `128`), writes the value under
  that mask. In both the pixel holds the stencil of the surface in front there among the objects
  that ask: bits are not merged over a surface behind, and the mask does not ignore the depth (the
  reference's non-Nanite path does; its Nanite emission has the
  same limit as ours).

The view's settings (`world.markedDepth`, `world.setMarkedDepth(field, value)`) are the reference's:

| Setting | Default | Meaning |
| - | - | - |
| `markedDepth` | `1` | `0` off; `1` on, targets made when an object asks and given back after; `2` on, targets kept once made; `3` as `2` with the stencil written too |
| `markedDepthTemporalAAJitter` | `true` | drawn with the jitter the main view's image takes (same sample of the same phases), so its edges meet the image's; `false` draws it steady |

```js
// An outline target: the statue is drawn into the marked depth and stencil with the value 7, written to the third bit only.
world.markedDepth = { markedDepth: 3 }
statue.renderMarkedDepth = true
statue.markedDepthStencilValue = 7
statue.markedDepthStencilWriteMask = 4
```

Where no object asks, nothing is made, drawn or kept, and the image is the one it would be without
the feature. While one does, the main view's image is drawn again before the main view, by a view of
its own that sees only the objects that ask (the others' roots are left out of its cut): its
visibility buffer is emitted into the marked depth target (the view's depth, `depth32float`, cleared
to 0, the far) and, in mode `3`, the custom stencil target (two 16-bit channels, the value in the
second).
