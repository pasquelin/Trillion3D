# Effect chain

`world.effects` (`sdk-core/world/effect/`; API in [SDK.md](../sdk/canvas-camera-and-teardown.md#canvas-camera-and-teardown)) runs
over linear radiance between the temporal resolve and tone mapping:
`modules/effects/webgpuEffects.ts`, one table of pass kinds. An empty chain adds no pass; bloom is `modules/effects/bloom/`, [the display finishing](the-display-finishing.md#the-display-finishing).
The passes after tone mapping draw over the composed display image and the canvas
(`encodeOverlayEffects`); an idle pass (an outline of no object) is passed by. The outline
(`effects/outline/outlineWgsl.ts`) reads the visibility identifiers through the page table to each
pixel's root (`pages[row].placement`) and one bit per root its objects' subtrees draw, then an
exact separable distance in two passes scissored to the roots' projected boxes (`rootsRect.ts`).
A pass added while the world plays holds no image: its kind loads, then the programs it binds — a
depth of field's for its plan's constants, a bloom's convolution — are started, the image drawn
without the pass until each landed (`arriving`), then with it on the next image; what reads the
depth of field beside the image (the shadows' bias, the translucency's split) follows the same image
(`drawnDepthOfField`, `WebgpuEffects.drawsKind`).
