//! Digest pieces several golden families fix the same way: the identity of the compiled
//! scene, the driver chain a container publishes, and the tables a driver that writes its own
//! intermediate scene leaves in it. A family adds what is its own on top, never its own copy.
use super::*;

/// Identity of the compiled scene: format, sidecar version and bytes, and the counts the
/// compiler kept. `extra` holds the fields the family fixes beside them.
pub(super) fn compiled_identity(run: &GoldenRun, extra: Value) -> Value {
    let mut digest = json!({
      "formatVersion": run.result["formatVersion"],
      "manifestBinaryVersion": run.slim["binary"]["version"],
      "sidecarSha256": hash(&run.binary),
      "primitives": run.result["primitives"].as_array().expect("primitives").len(),
      "selectedNodes": run.result["selectedNodes"],
      "totalNodes": run.result["totalNodes"],
      "selectedTriangles": run.result["selectedTriangles"],
      "sourceTriangles": run.result["sourceTriangles"],
    });
    for (field, value) in extra.as_object().expect("extra fields") {
        digest[field] = value.clone();
    }
    digest
}

/// Container -> inner driver chain, as the container published it in the report.
pub(super) fn chain_report(run: &GoldenRun) -> Value {
    run.reports
        .iter()
        .find(|report| report["phase"] == "archive" && report["step"] == "routed")
        .map(|report| report["chain"].clone())
        .expect("the container publishes the driver chain")
}

/// What a container's golden fixes: the driver it retained, the chain its report published, the
/// codes its trapped fixtures are refused by, and `scene`.
pub(super) fn container_digest(run: &GoldenRun, refusals: Value, scene: Value) -> Value {
    json!({
      "scenePlugin": run.result["scenePlugin"],
      "chain": chain_report(run),
      "refus": refusals,
      "scene": scene,
    })
}

/// The codes the three trapped containers of `dir`, of this `extension`, are refused by: one whose
/// entry leaves the extraction folder, a truncated one and an empty one.
pub(super) fn trapped_refusals(dir: &Path, extension: &str) -> Value {
    let refused = |fixture: &str| {
        let source = dir.join(format!("{fixture}.{extension}"));
        refused_golden_source(&source, &format!("{extension}-{fixture}"))
    };
    json!({
      "sortieDeDossier": refused("folder-escape"),
      "truncated": refused("truncated"),
      "empty": refused("empty"),
    })
}

/// A container's golden: the scene compiled from the container `inside` of `dir` is the one the
/// inner `driver` compiles from `outside` it, as `scene` digests both, and what `digest` fixes of
/// the compile from inside matches the expected of `dir`.
pub(super) fn assert_container_golden(
    dir: &Path,
    inside: &str,
    outside: &Path,
    driver: &str,
    scene: fn(&GoldenRun) -> Value,
    digest: fn(&Path, &GoldenRun) -> Value,
) {
    let packed = compile_golden_source(&dir.join(inside), inside);
    let flat = compile_golden_source(outside, driver);
    assert_eq!(
        scene(&packed),
        scene(&flat),
        "the scene compiled from {inside} diverges from the same scene outside it"
    );
    assert_golden(dir, digest(dir, &packed));
    assert_eq!(
        flat.result["scenePlugin"]["name"], driver,
        "outside {inside}, it is the {driver} driver that answers"
    );
}

/// Rewrites the expected of the container golden under `relative`: what `digest` fixes of the
/// compile from the container `inside` of it, `case` and `rule` as `write_expected` keeps them.
pub(super) fn write_container_expected(
    relative: &str,
    inside: &str,
    digest: fn(&Path, &GoldenRun) -> Value,
    case: &str,
    rule: &str,
) {
    let dir = golden_dir(relative);
    let packed = compile_golden_source(&dir.join(inside), inside);
    write_expected(&dir, digest(&dir, &packed), case, rule);
}

/// `scene_digest` of a driver that writes its own intermediate scene, plus the tables it wrote
/// and what the compiler kept of them; `files` gives the per-file record as the family fixes it.
/// Returns the digest and the driver's manifest.
pub(super) fn tables_digest(
    run: &GoldenRun,
    plugin: &str,
    files: impl Fn(&Value) -> Value,
) -> (Value, Value) {
    let (mut out, manifest, gltf) = scene_digest(run, plugin);
    for (field, value) in [
        ("scenePlugin", run.result["scenePlugin"].clone()),
        ("meshes", gltf["meshes"].clone()),
        ("materials", gltf["materials"].clone()),
        ("images", gltf["images"].clone()),
        ("samplers", gltf["samplers"].clone()),
        ("textures", gltf["textures"].clone()),
        ("accessors", gltf["accessors"].clone()),
        ("files", files(&manifest["source"]["files"])),
        ("sidecarSha256", json!(hash(&run.binary))),
        ("selectedNodes", run.result["selectedNodes"].clone()),
        ("sourceTriangles", run.result["sourceTriangles"].clone()),
    ] {
        out[field] = value;
    }
    (out, manifest)
}
