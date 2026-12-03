//! A glTF holding only a light — no mesh, no buffer, no view, no accessor —, which glTF allows: it
//! only requires `asset`. Its nodes list; its compile is refused because the scene shows no mesh,
//! as any scene showing none, never as a glTF that does not read.
use super::*;

/// A glTF of one lamp node and its light, nothing else.
fn lamp_alone() -> Value {
    json!({
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "Lamp", "extensions": {"KHR_lights_punctual": {"light": 0}}}],
        "extensions": {"KHR_lights_punctual": {
            "lights": [{"type": "point", "color": [1.0, 1.0, 1.0], "intensity": 10.0}],
        }},
        "extensionsUsed": ["KHR_lights_punctual"],
    })
}

// Behaviour: a glTF holding only a light lists its one node; compiling it, in either scope, is
// refused as a source that holds no visible mesh (`IMPORT_EMPTY`, as a converted source showing
// none), not as a glTF that does not read (`INVALID_GLTF`) nor as a slice no mesh fits; so is the
// same document as a GLB, its binary chunk empty.
#[test]
fn a_lamp_alone_lists_and_is_refused_for_showing_no_mesh() {
    let root = scratch("lights", "lamp-alone");
    let gltf = root.join("lamp.gltf");
    fs::write(&gltf, serde_json::to_vec(&lamp_alone()).expect("json")).expect("gltf");
    let glb = root.join("lamp.glb");
    fs::write(&glb, encode_glb(&lamp_alone(), &[])).expect("glb");
    for source in [gltf, glb] {
        let options = crate::tests::fixtures::options(source.clone(), root.join("cache"));
        let listed = crate::list_nodes(&options, |_| {}).expect("the lamp lists");
        assert_eq!(listed["roots"], json!([0]), "{source:?}");
        let lamp = &listed["nodes"][0];
        assert_eq!(
            (&lamp["name"], &lamp["mesh"]),
            (&json!("Lamp"), &json!(false))
        );
        for scope in ["full", "slice"] {
            let scoped = Options {
                scope: scope.into(),
                ..options.clone()
            };
            let refusal = compile(&scoped, |_| {}).expect_err("a lamp alone compiles no model");
            let told = (refusal.code, refusal.message.as_str());
            let expected = ("IMPORT_EMPTY", "No visible mesh instance in the source");
            assert_eq!(told, expected, "{scope}");
        }
    }
    fs::remove_dir_all(root).expect("cleanup");
}
