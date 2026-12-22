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

A pass added after the first image holds no image while its programs compile. The frame entry that
sees it starts every program it binds (`askEffectPrograms`), each kind naming its own
(`KindRules.ask`): the image is drawn without the pass until all of them landed, then with it
(`programSwapped`). [Loading a model](loading-a-model.md) lists the other changes made at run time.

The passes are the effects module's, a part a kind ([modules](modules.md)): `KindSettings.drawn`
passes by a pass of a kind the world's gate switches off (`EngineContext.effectsGate`) as an idle
one, and a frame asks the passes' code (the `effects` family) only while a pass can draw
(`chainMayDraw`), both by one rule (`passDraws`, `world/kindSwitches.ts`). A kind switched off is
given back at once (`Engine.releaseEffects`, `WebgpuEffects.release`): its images, programs and
histories in every view, the pass targets once no kind before tone mapping is left, the view's
chain once no kind is on; switched off while a session opens, as that session opens
(`EffectsLife.opened`). The post-process materials (`blendables`) draw beside the chain, held
apart by each view (`WebgpuGpuState.postMaterials`, `frame/render/encodeBlendables.ts`): no code of
the passes.
