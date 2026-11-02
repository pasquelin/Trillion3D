//! A USD source is read inside its own folder: the layers it names there compose, a layer it names
//! beside or above it does not (`plugins/scene/usd/resolver.rs`).
use super::driver::{wrap, QUAD};
use super::*;

/// A layer of one named square mesh, its own root.
fn piece(name: &str) -> String {
    let mesh = QUAD.replace("\"Quad\"", &format!("\"{name}\""));
    wrap("", &mesh)
}

/// Compiles `scene.usda` of `src/`, beside which `neighbour/piece.usda` lies outside the source,
/// and `src/layers/piece.usda` inside it.
fn compile_beside(tag: &str, scene: &str) -> GoldenRun {
    let dir = scratch("usd", tag);
    for folder in ["src/layers", "neighbour"] {
        fs::create_dir_all(dir.join(folder)).expect("folder");
    }
    fs::write(dir.join("neighbour/piece.usda"), piece("Outside")).expect("outside");
    fs::write(dir.join("src/layers/piece.usda"), piece("Inside")).expect("inside");
    fs::write(dir.join("src/scene.usda"), scene).expect("scene");
    let run = compile_golden_source(&dir.join("src/scene.usda"), tag);
    fs::remove_dir_all(&dir).ok();
    run
}

// Behaviour: a sublayer inside the source folder composes; one outside it is left out, and the
// rest of the scene still compiles.
#[test]
fn only_sublayers_inside_the_source_folder_compose() {
    let header = "    subLayers = [@./layers/piece.usda@, @../neighbour/piece.usda@]\n";
    let run = compile_beside("sublayers", &wrap(header, QUAD));
    let (_, gltf) = run.prepared("usd");
    let names: Vec<&str> = gltf["nodes"]
        .as_array()
        .expect("nodes")
        .iter()
        .filter_map(|node| node["name"].as_str())
        .collect();
    assert!(
        names.contains(&"Inside"),
        "the inside sublayer composes: {names:?}"
    );
    assert!(
        !names.contains(&"Outside"),
        "the outside one does not: {names:?}"
    );
}

// Behaviour: a reference to a layer outside the source folder is counted as unresolved, as a
// missing file is, and the rest of the scene still compiles.
#[test]
fn a_reference_outside_the_source_folder_is_counted_and_not_composed() {
    let body = format!(
        r#"{QUAD}
    def Xform "Neighbour" (
        prepend references = @../neighbour/piece.usda@</Root>
    )
    {{
    }}"#
    );
    let run = compile_beside("outside-reference", &wrap("", &body));
    let unresolved = &run.prepared("usd").0["unsupported"]["usd-composition-invalid"];
    assert_eq!(unresolved, 1, "the outside reference is counted");
    assert_eq!(
        run.result["sourceTriangles"], 2,
        "only the source's own square"
    );
}

// Behaviour: a source that is a link to a scene kept elsewhere opens, with the layers beside the
// file it names; a layer above that folder is still left out.
#[cfg(unix)]
#[test]
fn a_source_that_links_elsewhere_opens_with_its_own_layers() {
    let dir = scratch("usd", "linked-source");
    for folder in ["kept/layers", "page"] {
        fs::create_dir_all(dir.join(folder)).expect("folder");
    }
    fs::write(dir.join("kept/layers/piece.usda"), piece("Inside")).expect("inside");
    fs::write(dir.join("piece.usda"), piece("Outside")).expect("outside");
    let header = "    subLayers = [@./layers/piece.usda@, @../piece.usda@]\n";
    fs::write(dir.join("kept/scene.usda"), wrap(header, QUAD)).expect("scene");
    std::os::unix::fs::symlink(dir.join("kept/scene.usda"), dir.join("page/scene.usda"))
        .expect("link");
    let run = compile_golden_source(&dir.join("page/scene.usda"), "linked-source");
    fs::remove_dir_all(&dir).ok();
    let (_, gltf) = run.prepared("usd");
    let names: Vec<&str> = gltf["nodes"]
        .as_array()
        .expect("nodes")
        .iter()
        .filter_map(|node| node["name"].as_str())
        .collect();
    assert!(
        names.contains(&"Inside"),
        "the linked scene's own layer composes: {names:?}"
    );
    assert!(
        !names.contains(&"Outside"),
        "the one above it does not: {names:?}"
    );
}
