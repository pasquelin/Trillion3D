//! A graph whose code does not compile on the job's device is left out of the bakes, told with the
//! device's reason, its actor baked as its glTF material holds it and its job finished: alone in
//! the bake's program (`sources::graphs::compiles`), or in the program of every graph of the job,
//! all of them then left out (`gpu::graph_passes`), as Unreal falls back to the default material.
//! The product names them (`worldRoots.graphsLeftOut`) and is never reused, nor is a cell baking
//! one kept: a rerun builds them again.
use super::*;

/// The test graph `name`, `extra` added to the code of the compile an opaque surface is read by.
fn with_code(name: &str, extra: &str) -> Value {
    let mut wire = crate::tests::graphs::wire(name);
    let code = wire["drawn"]["code"].as_str().expect("its code").to_owned();
    wire["drawn"]["code"] = json!(format!("{code}\n{extra}"));
    wire
}

/// Checks that `told` is the refusal of the graph drawing `material` on the actor `actor` for code
/// the device does not compile — in the program of every graph of the job where `program` —, its
/// message holding the device's reason.
fn assert_refused(told: &Value, (actor, material): (&str, &str), program: bool) {
    assert_eq!(told["code"], "graph-material-refused", "{told}");
    assert_eq!(
        (&told["actor"], &told["material"]),
        (&json!(actor), &json!(material))
    );
    let message = told["message"].as_str().expect("a message");
    let head = format!(
        "world actor \"{actor}\": material \"{material}\": its code does not compile for the \
         bake: "
    );
    assert!(message.starts_with(&head), "{message}");
    let tail = "; its HLOD bakes it as its glTF material holds it";
    assert!(message.ends_with(tail), "{message}");
    assert!(
        message.contains("shader did not compile ("),
        "the device's reason: {message}"
    );
    let every = message.contains("in the program of every graph of the job");
    assert_eq!(every, program, "{message}");
}

// Behaviour: two actors, the first drawn by a graph whose code does not compile in the bake's
// program — a function naming what it does not declare, or declaring one the program declares
// already, which its code alone compiles with —, the second by one that does: the first is left
// out, baked white as its glTF material, the second baked red by its graph, as a white and a red
// plain material bake; the refusal of the first, with the device's reason, and the frozen time of
// the second are told, the first named left out of the product.
#[test]
fn a_graph_that_does_not_compile_is_refused_and_its_job_ends() {
    let (apart, _) = compiled("broken-plain", &[(MATERIAL, WHITE), (TWIN, RED)], None);
    let clock = crate::tests::graphs::wire("clock");
    let node = clock["drawn"]["frozen"][0]["node"].clone();
    let message = format!(
        "world actor \"twin1\": material \"{TWIN}\": its HLOD bakes node {node} (time) at a fixed \
         value"
    );
    let frozen = json!({"code": "graph-node-frozen", "material": TWIN, "actor": "twin1",
        "message": message});
    let broken = [
        ("broken", "fn broken()->f32{return nope;}"),
        (
            "redeclared",
            "fn graph_slot(at: u32)->vec4u{return vec4u(at);}",
        ),
    ];
    for (tag, extra) in broken {
        let graphs = json!({ MATERIAL: {"graph": with_code("clock", extra)},
            TWIN: {"graph": clock.clone()} });
        let (baked, result) = compiled(tag, &[(MATERIAL, WHITE), (TWIN, WHITE)], Some(graphs));
        assert_eq!(
            baked, apart,
            "{tag}: the first its glTF material's, the second its graph's"
        );
        let told = &result["worldRoots"]["graphWarnings"];
        assert_eq!(told.as_array().map(Vec::len), Some(2), "{tag}: {told}");
        assert_refused(&told[0], ("rusty", MATERIAL), false);
        assert_eq!(told[1], frozen, "{tag}");
        assert_eq!(result["worldRoots"]["graphsLeftOut"], json!([MATERIAL]));
    }
}

/// Two graphs each compiling alone, whose codes declare one function twice together: the test
/// graphs `clock` and `faded`, `extra` added to each.
fn clashing(extra: &str) -> Value {
    json!({ MATERIAL: {"graph": with_code("clock", extra)},
        TWIN: {"graph": with_code("faded", extra)} })
}

// Behaviour: two graphs each compiling alone, whose codes declare one function twice together:
// the program of both does not compile, so both are left out and told with the device's reason,
// the job finished, its HLOD the one two graphs left out alone bake.
#[test]
fn a_program_of_graphs_that_does_not_compile_leaves_every_graph_out() {
    let worn = &[(MATERIAL, WHITE), (TWIN, WHITE)];
    let broken = clashing("fn broken()->f32{return nope;}");
    let (alone, _) = compiled("left-alone", worn, Some(broken));
    let together = clashing("fn clash()->f32{return 1.0;}");
    let (baked, result) = compiled("left-together", worn, Some(together));
    assert_eq!(baked, alone, "both baked as their glTF materials");
    let told = &result["worldRoots"]["graphWarnings"];
    assert_eq!(told.as_array().map(Vec::len), Some(2), "{told}");
    assert_refused(&told[0], ("rusty", MATERIAL), true);
    assert_refused(&told[1], ("twin1", TWIN), true);
    assert_eq!(
        result["worldRoots"]["graphsLeftOut"],
        json!([MATERIAL, TWIN])
    );
}

// Behaviour: three actors far apart, the first two drawn by graphs whose program does not compile,
// the third plain: compiled again as it was, the folder is not reused and the two cells baking a
// graph left out are built again — none was kept —, the plain one's kept; both graphs read again,
// each known to compile alone, their program refused again.
#[test]
fn the_cells_of_a_program_of_graphs_that_does_not_compile_are_built_again() {
    let dir = scratch("world", "graph-program-again");
    let cache = scratch("world", "graph-program-again-cache");
    let worn = [(MATERIAL, WHITE), (TWIN, WHITE), (PLAIN, RED)];
    let source = placed(&dir, &worn, (300, "far"));
    let graphs = clashing("fn clash()->f32{return 1.0;}");
    let layers = layers();
    let (_, result) = run(&source, &cache, (&layers, Some(graphs.clone())));
    let (all, none) = cells(&result);
    assert!(all >= 3 && none == 0, "every cell built: {:?}", (all, none));
    let (_, result) = run(&source, &cache, (&layers, Some(graphs)));
    assert_eq!(
        cells(&result),
        (2, all - 2),
        "the graphs' cells built again"
    );
    let counted = [
        &result["metrics"]["hlodGraphsRead"],
        &result["metrics"]["hlodGraphsChecked"],
    ];
    assert_eq!(counted, [2, 0], "both read, each known to compile alone");
    assert_eq!(
        result["worldRoots"]["graphsLeftOut"],
        json!([MATERIAL, TWIN])
    );
    clean([dir, cache]);
}
