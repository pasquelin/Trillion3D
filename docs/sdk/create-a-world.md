# Create a world

Parts, one file per topic: read only the one you need.

- [The world, its models and their loads](create-a-world/the-world-and-its-loads.md): `createWorld`, `world.ready`, models compiled in the page, several worlds on one device, a world with no GPU, placements, load progress, `awaitPages`, probing a cache.
- [Preparing the engine and what a person waits for](create-a-world/preparing-and-waiting.md): `prepareEngine`, the loading indicator's steps and words, `world.loading`.
- [Files over HTTP](create-a-world/files-over-http.md): How model files are fetched over HTTP, the connectivity gate, retries and optional families, and the debug mode.
- [Diagnostics: the CPU step window](create-a-world/diagnostics-cpu-steps.md): `world.openCpuSteps()`, reading what the images filed.
- [Diagnostics: why each image, the frame's time, inspection, sequences and wireframe](create-a-world/diagnostics-why-time-and-inspection.md): `world.diagnostic.why`, `.time`, `.inspect`, `.sequences`, wireframe and mesh edges.
