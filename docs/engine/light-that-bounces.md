# Light that bounces

Parts, one file per topic: read only the one you need.

- [Overview, probe placement and the order of the passes](light-that-bounces/overview-and-probe-placement.md): What the light that bounces is, where probes are, probes only where the image reads, what lit passes read, what is traced and in what order.
- [What pixels read of view probes](light-that-bounces/view-probes-history-and-motion.md): The view probes: the screen answering first, the per-pixel history, the moving bit, the aside bit.
- [What pixels read of view probes: rough specular and probes behind a surface](light-that-bounces/view-probes-rough-specular-and-probes-behind.md): Rough specular samples, the way read for a probe off the pixel's plane, a probe behind the surface, a pixel no probe stands for.
- [Reflection rays](light-that-bounces/reflection-rays-classification.md): The code, the classification pass and the tracing tiles of the reflection rays.
- [Reflection rays: the screen's answer, the history of a hit and the scene trace](light-that-bounces/reflection-rays-the-screens-answer.md): The screen's answer to a ray, a hit's history under jitter, the meshes' own field, the scene stage and the surface hit read in the surface atlas.
