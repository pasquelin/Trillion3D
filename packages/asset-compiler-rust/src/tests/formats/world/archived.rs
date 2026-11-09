//! A model a world places from an archive: what of it lies outside the world's folder.
use super::*;

/// The world placing `gltf`, archived in `Models/<name>.zip` with its buffer, converted: its
/// document and its manifest.
fn placed(name: &str, gltf: &Value) -> (Value, Value) {
    let dir = scratch("world", name);
    let (text, bin) = (gltf.to_string(), triangle_bin());
    let entries = [
        Entry::stored("tri.gltf", text.as_bytes()),
        Entry::stored("tri.bin", &bin),
    ];
    let archive = format!("Models/{name}.zip");
    fs::create_dir_all(dir.join("Models")).expect("directory");
    fs::write(dir.join(&archive), zip_bytes(&entries, false)).expect("zip");
    let cache = scratch("world", &format!("{name}-cache"));
    let told = told(&dir, &cache, json!([{"id":"a","source":archive}]));
    clean([dir, cache]);
    told
}

// Behaviour: a model in an archive that names files of its own — an image, a light's profile, a
// node's volume — is placed without them, told: they lie in the cache, outside the served folder,
// where the world would name them and draw nothing. One naming none is placed whole.
#[test]
fn an_archived_model_is_placed_without_its_own_files() {
    let tri = || {
        triangle_gltf(
            json!({"uri":"tri.bin","byteLength":48}),
            json!([{"mesh":0}]),
        )
    };
    let mut painted = tri();
    painted["images"] = json!([{"uri":"paint.png"}]);
    let mut lamp = tri();
    let point = json!({"type":"point","extras":{"iesProfile":"spot.ies"}});
    lamp["extensions"] = json!({"KHR_lights_punctual":{"lights":[point]}});
    let mut smoke = tri();
    let volume = json!({"TRILLION3D_sparse_volume":{"uri":"smoke.vdb"}});
    smoke["nodes"] = json!([{"mesh":0}, {"name":"Smoke","extensions":volume}]);
    smoke["scenes"] = json!([{"nodes":[0, 1]}]);
    for (name, gltf) in [("painted", painted), ("lamp", lamp), ("smoke", smoke)] {
        let (placed, manifest) = placed(name, &gltf);
        assert!(
            tells(&manifest, "world-actor-files-unserved", &["\"a\""]),
            "{name}: {manifest}"
        );
        assert!(!of_actor(&placed, "a").is_empty(), "{name}: placed");
        let named_files = ["paint.png", "spot.ies", "smoke.vdb"];
        let document = placed.to_string();
        assert!(
            named_files.iter().all(|file| !document.contains(file)),
            "{name}: {placed}"
        );
    }
    let (_, manifest) = placed("plain", &tri());
    assert!(manifest["unsupported"]
        .get("world-actor-files-unserved")
        .is_none());
}
