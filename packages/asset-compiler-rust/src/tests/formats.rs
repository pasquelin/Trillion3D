use super::*;
pub(in crate::tests) mod alembic_curves;
pub(in crate::tests) mod alembic_golden;
mod alembic_writer;
pub(in crate::tests) mod blend_driver;
pub(in crate::tests) mod blend_golden;
pub(in crate::tests) mod blend_layouts;
mod compressed_gltf;
pub(in crate::tests) mod driver_uris;
mod fbx_motion;
pub(in crate::tests) mod gltf_cycle;
pub(in crate::tests) mod gltf_scenes;
pub(in crate::tests) mod gltf_world;
pub(in crate::tests) mod import_opacity;
pub(in crate::tests) mod ma;
pub(in crate::tests) mod obj_golden;
pub(in crate::tests) mod obj_mtl;
pub(in crate::tests) mod unity;
pub(in crate::tests) mod usd;
mod world;
pub(in crate::tests) mod zip_golden;

/// Passes `source` through the router then the driver it picks, as the compiler does, the driver
/// asserted to be `driver`; a refusal its code and message.
pub(in crate::tests) fn prepared_by(
    driver: &str,
    source: &Path,
    cache: &Path,
) -> std::result::Result<plugins::scene::PreparedScene, (&'static str, String)> {
    use plugins::scene::{route, Routed, SceneRequest};
    let refusal = |error: crate::CompilerError| (error.code, error.message);
    match route(source).map_err(refusal)? {
        Routed::Driver(plugin, inputs) => {
            assert_eq!(plugin.name(), driver, "{}", source.display());
            let request = SceneRequest {
                source,
                inputs: &inputs,
                cache,
                cancelled: &AtomicBool::new(false),
                progress: &|_| {},
                ram_budget: crate::tests::RAM_BUDGET,
            };
            plugin.prepare(&request).map_err(refusal)
        }
        Routed::Manifest => panic!("routed to the manifest"),
    }
}
