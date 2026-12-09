//! Golden of the `unitypackage` driver: a container must change nothing of the
//! project it packs. The fixture is therefore double — the same CC0 Unity project
//! **inside** its package and **flat** outside it — and the golden compares the
//! two compilations to each other before comparing the first to `expected.json`.
//! It also fixes what the driver refuses: a `pathname` that leaves the extraction
//! folder, a truncated package and a package with no entry, each by its code.
use super::*;

// Behaviour 25: a Unity project read through its `.unitypackage` is exactly the
// same project read flat, the two-driver chain is recorded, and the three trapped
// packages are refused.
#[test]
fn a_packaged_unity_project_compiles_to_the_same_scene_as_the_project_on_disk() {
    let dir = golden_dir("unitypackage");
    let outside = dir.join("outside-package").join("Assets");
    assert_container_golden(
        &dir,
        "test.unitypackage",
        &outside,
        "unity",
        scene_digest,
        package_digest,
    );
}

/// What the golden fixes: the retained driver, the chain published in the report,
/// the refusal codes of the trapped packages, and the scene itself.
fn package_digest(dir: &Path, run: &GoldenRun) -> Value {
    container_digest(
        run,
        trapped_refusals(dir, "unitypackage"),
        scene_digest(run),
    )
}

/// Identity of the compiled project. `files` is the very matter of the
/// intermediate-scene key: name, size and fingerprint of each data file read, and
/// the import key of each model — nothing that depends on where the project sits.
/// Two compilations that yield this digest identically have read the same bytes
/// and produced the same scene. The compilation key is not in it: a converted
/// scene's manifest carries its import duration, so the key changes from one run
/// to the next without the scene moving.
fn scene_digest(run: &GoldenRun) -> Value {
    let (manifest, _) = run.prepared("unity");
    compiled_identity(
        run,
        json!({
          "plugin": manifest["source"]["plugin"],
          "files": manifest["source"]["files"],
          "counts": manifest["source"]["counts"],
          "unsupported": manifest["unsupported"],
          "notes": manifest["notes"],
        }),
    )
}

#[test]
#[ignore = "writes into tests/fixtures/formats/; rerun by hand, and its diff is re-read"]
fn regenerate_the_unitypackage_fixture() {
    let dir = golden_dir("unitypackage");
    let inside = compile_golden_source(&dir.join("test.unitypackage"), "test.unitypackage");
    write_expected(&dir, package_digest(&dir, &inside), "", "");
}
