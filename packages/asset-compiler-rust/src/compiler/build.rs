use crate::compiler::source::assembly::plan::AssemblyParents;
use crate::hlod::options::Assigned;
use crate::*;
mod finish;
mod fitting;
mod listing;
mod primitives;
mod products;
pub(crate) mod progress;
mod scene;
mod stages;
pub use fitting::fit_ragdoll;
pub use listing::list_nodes;
use scene::{open, pick, read_images, Job, Opened};
use stages::{compile_stage, finish_compile, written};

/// Compiles the source of `o` into its cache folder and returns the manifest of the product, or
/// the proven manifest of a folder that already holds it. The stages run in this order: the scene
/// loaded and picked (`scene.rs`), the images read, the cache consulted, then the
/// primitives compiled, their geometry written and the products built over it (`stages.rs`).
pub fn compile(o: &Options, progress: impl Fn(Value) + Sync) -> Result<Value> {
    let started = Instant::now();
    // Phase counters of this job, and of no other: they follow the thread until return.
    let phases = crate::support::perf::JobPhases::default();
    let _attached = phases.attach();
    // A job naming HLOD layers gives its actors most of its bar: they take most of its time.
    let builds_hlod = o.hlod.as_ref().is_ok_and(|hlod| !hlod.layers.is_empty());
    let progress = with_ratio(progress, builds_hlod);
    // The cache held until return (`Opened`).
    let Opened {
        _lock,
        routed,
        image_root,
        o: moved,
        mut loaded,
    } = open(o, &progress)?;
    let o = &*moved;
    let bin = loaded.binary.bytes();
    // The grooms the scene's nodes carry leave it here, before anything reads its accessors.
    let strands = crate::hair_strands::take(&mut loaded.g, bin)?;
    let picked = pick(o, &mut loaded.g, bin, &strands)?;
    // The pool is born and dies with this job: its workers adopt its counters, not a neighbour's.
    let pool = phases.pool(o.threads)?;
    let images = read_images(&pool, (o, &mut loaded.g), bin, (&picked, &image_root))?;
    // Identity of the product, not the raw bytes of what the source declares:
    // conversion timings leave it, images the scene cites enter it.
    let key = super::cache::identity::cache_key(o, &loaded, (&image_root, &images.shas))?;
    // A folder already holding this product is proven, then kept as is (`cache/reuse.rs`).
    if let Some(reused) = super::cache::reuse::reuse(o, &key, &pool, &progress)? {
        return super::cache::reuse::finish(o, &key, reused, started, &loaded.manifest, &progress);
    }
    // The plan charges the displacement a mesh bakes into its triangles (`displace`).
    let mut mesh_builds = o.mesh_build()?.meshes(&loaded.g)?;
    crate::compiler::source::fallback::inherit(&loaded.g, &mut mesh_builds);
    let job = Job {
        o,
        loaded: &loaded,
        bin,
        image_root: &image_root,
        key: &key,
        picked: &picked,
        images: &images,
        mesh_builds: &mesh_builds,
        strands: &strands,
    };
    let (built, source_bin, produced) = compile_stage(&job, (pool, &phases, started), &progress)?;
    let sealed = written(o, produced, &progress)?;
    finish_compile(
        &job,
        built,
        sealed,
        (source_bin, routed.plugin.map(crate::plugins::provenance)),
        (&phases, started),
        &progress,
    )
}
