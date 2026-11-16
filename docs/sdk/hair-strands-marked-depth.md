# Hair strands: marked depth

`hairRenderMarkedDepth` (`false`) makes the strands render marked depth: for each pixel with
strands, its first sample's depth is written into a depth target of the view
(`gpu.hair.markedDepth.view`), 0 (reverse-Z, no strand) elsewhere. `hairMarkedDepthCoverageThreshold`
(`0`, 0 to 1) is the share of the pixel the strands must cover to write it; at `0` every pixel with
strands does, a higher value draws a finer outline.

```js
// Strands that write their marked depth where they cover at least a quarter of a pixel.
const world = createWorld('viewer', {
  hairStrands: true,
  hairRenderMarkedDepth: true,
  hairMarkedDepthCoverageThreshold: 0.25,
})
```
