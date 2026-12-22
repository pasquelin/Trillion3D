use super::*;

#[test]
fn cancelled_import_reports_cancelled() {
    let (_root, options) = obj_fixture("quad.obj", false);
    options.cancelled.store(true, Ordering::Relaxed);
    assert_eq!(
        compile(&options, |_| {}).expect_err("cancelled").code,
        "CANCELLED"
    );
}

// Behaviour: a cancel raised once the last mesh is converted — its cut may have stopped halfway —
// is refused before the scene is written: the next compilation finds nothing truncated to reuse.
#[test]
fn a_cancel_during_the_last_mesh_leaves_no_scene_in_the_cache() {
    let (_root, options) = obj_fixture("quad.obj", false);
    let raise = |event: Value| {
        if event["step"] == "meshes" && event["completed"] == event["total"] {
            options.cancelled.store(true, Ordering::Relaxed);
        }
    };
    let refusal = compile(&options, raise).expect_err("cancelled");
    assert_eq!(refusal.code, "CANCELLED");
    assert!(
        options.cancelled.load(Ordering::Relaxed),
        "the last mesh was reached"
    );
    let scenes = fs::read_dir(crate::imports_dir(&options.cache)).map_or(0, Iterator::count);
    assert_eq!(scenes, 0, "no scene in the cache");
}

fn objects_on_disk(cache: &Path) -> BTreeSet<String> {
    fs::read_dir(objects_dir(cache))
        .expect("objects")
        .map(|e| e.expect("entry").file_name().to_string_lossy().into_owned())
        .collect()
}
/// The scope that is not recompiled names its pages in its sidecar columns. If that
/// sidecar carries another binary version, prune must neither read it as "no object
/// referenced" nor delete anything: it fails and leaves the cache intact.
#[test]
fn a_sidecar_of_another_version_stops_the_prune_without_removing_anything() {
    let (_root, options, full) = two_mesh_folder();
    let directory = options
        .cache
        .join("native/full")
        .join(full["key"].as_str().expect("key"));
    let mut bytes = paged(&directory).sidecars.remove(1);
    let sidecar = directory.join(crate::compiler::pages::manifest::sidecar_file(&hash(
        &bytes,
    )));
    bytes[4..8].copy_from_slice(&(manifest_binary::MANIFEST_BINARY_VERSION - 1).to_le_bytes());
    fs::write(&sidecar, &bytes).expect("older version");
    let before = objects_on_disk(&options.cache);
    let slice = Options {
        scope: "slice".into(),
        triangle_budget: 1,
        ..options.clone()
    };
    let error = compile(&slice, |_| {}).expect_err("the prune refuses an unreadable sidecar");
    assert_eq!(error.code, "UNSUPPORTED_FORMAT", "{error}");
    // The slice stores its own geometry container before the prune; nothing stored is removed.
    assert!(
        objects_on_disk(&options.cache).is_superset(&before),
        "an incompatible sidecar removes nothing"
    );
}
