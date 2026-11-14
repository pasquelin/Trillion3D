//! The simple form of a job's HLOD (`HlodSimple`, `hlodOptions.ts`): how many levels the one chain
//! has, whether an object no mark names enters it, and the rules that assign objects to its layers
//! by name — written out here as the expert form it stands for, which the rest reads (`parse`) and
//! the job's cache is keyed by: a host that wrote that expert form itself keys the same — but under
//! `hashSet`, where its layers' sizes are read and the simple form's not (`Hlod::simple`,
//! `compiler/cache/identity.rs`) —, and a batch's job, a command line's `--hlod=` and a host's job
//! read the simple form alike.
//!
//! The chain is `hlod0` … `hlod{levels - 1}`, each building the next's actors on a grid twice as
//! coarse, from `DEFAULT_HLOD_CELL_SIZE` and `DEFAULT_HLOD_LOADING_RANGE` — the sizes `spatialHash`
//! reads; under `hashSet` they name nothing, its levels on the main grid's doubled —, the last
//! streamed on its grid like any layer: the first instanced — the objects themselves, batched —,
//! every coarser level merged (`merged`) — one mesh per cell, its objects at their lowest LOD
//! wearing one atlas, given a cluster DAG, so that each level, first drawn twice as far as the one
//! below, draws a coarser cut of it.
use super::fields::counted;
use super::*;
use crate::compiler::args::name_match::present;
use crate::compiler::validate::OPTIONS;
use serde_json::json;

/// The fields the simple form may hold.
const SIMPLE_FIELDS: [&str; 3] = ["levels", "default", "assign"];

/// The settings of every merged level of the chain: the reference's default merged layer, its mesh
/// simplified. The LOD of each source is its lowest, the materials merge into one atlas sized by
/// the distance its actor is first drawn, no flattened material draws both faces, and the normal,
/// roughness, metallic, specular and emissive images are baked beside the base colour; the mesh
/// gets a cluster DAG (`clusterDag`), which every level's actor is cut from at the error its
/// distance allows — every level merges every object under its cell, the same triangles at each, so
/// a mesh drawn whole would draw no fewer at a coarser level, only in larger cells —; every other
/// setting its default.
fn merged() -> Map<String, Value> {
    let maps = json!({"normal": true, "roughness": true, "metallic": true, "specular": true,
                      "emissive": true});
    Map::from_iter([
        ("lodSelection".into(), json!("lowest")),
        ("mergeMaterials".into(), json!(true)),
        ("textureSizing".into(), json!("drawDistance")),
        ("allowDoubleSided".into(), json!(false)),
        ("maps".into(), maps),
        ("clusterDag".into(), json!(true)),
    ])
}

/// `value` as the JSON number a host's JSON gives for it, so the expert form a host wrote keys as
/// this one does: JavaScript writes a whole number under 10^21 in the shortest digits that read
/// back as it — as Rust prints it —, which reads as an integer where a `u64` holds it; any other
/// with an exponent, which reads as the double.
fn number(value: f64) -> Value {
    if value.fract() == 0.0 && value.abs() < 1e21 {
        serde_json::from_str(&format!("{value}")).expect("a whole number's digits read")
    } else {
        Value::from(value)
    }
}

/// The layer of level `level` of a chain of `levels`.
fn level_layer(level: usize, levels: usize) -> Value {
    let scale = 2f64.powi(level as i32);
    let mut layer = json!({
        "name": format!("hlod{level}"),
        "builder": if level == 0 { "instanced" } else { "merge" },
        "cellSize": number(DEFAULT_HLOD_CELL_SIZE * scale),
        "loadingRange": number(DEFAULT_HLOD_LOADING_RANGE * scale),
    });
    if level + 1 < levels {
        layer["parent"] = json!(format!("hlod{}", level + 1));
    }
    if level > 0 {
        (layer.as_object_mut().expect("a layer is an object")).extend(merged());
    }
    layer
}

/// The expert form the simple form `value` stands for: its chain's layers, `hlod0` the default
/// unless it says `default: "none"`, its rules as they are. `Err` when a field does not read.
pub(super) fn expanded(value: &Value) -> Result<Value> {
    let map = OPTIONS.known(value, &SIMPLE_FIELDS, HLOD_FIELD)?;
    let bounds = (MIN_HLOD_LEVELS, MAX_HLOD_LEVELS);
    let levels = counted(map, "levels", HLOD_FIELD, bounds)?.unwrap_or(DEFAULT_HLOD_LEVELS);
    let none = match present(map.get("default")) {
        None => false,
        Some(Value::String(word)) if word == "none" => true,
        Some(other) => {
            return Err(OPTIONS.bad(format!(
                "{HLOD_FIELD}.default must be none or left out in the simple form, got {other}"
            )))
        }
    };
    let layers: Vec<Value> = (0..levels).map(|at| level_layer(at, levels)).collect();
    let mut expert = json!({ "layers": layers });
    if !none {
        expert["default"] = json!("hlod0");
    }
    if let Some(assign) = present(map.get("assign")) {
        expert["assign"] = assign.clone();
    }
    Ok(expert)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Behaviour: the simple form writes the chain a host used to write for it, field for field, so
    // a cache a host keyed by that chain keeps its key; its rules stay as given.
    #[test]
    fn the_simple_form_is_the_chain_a_host_wrote_for_it() {
        let map = json!({"levels": 2, "assign": [{"match": {"node": "Tree"}, "layer": "hlod1"}]});
        let expert = expanded(&map).expect("reads");
        let written = json!({
            "layers": [
                {"name": "hlod0", "builder": "instanced", "parent": "hlod1",
                 "cellSize": 256, "loadingRange": 512},
                {"name": "hlod1", "builder": "merge", "cellSize": 512, "loadingRange": 1024,
                 "lodSelection": "lowest", "mergeMaterials": true, "textureSizing": "drawDistance",
                 "allowDoubleSided": false,
                 "maps": {"normal": true, "roughness": true, "metallic": true, "specular": true,
                          "emissive": true},
                 "clusterDag": true},
            ],
            "default": "hlod0",
            "assign": [{"match": {"node": "Tree"}, "layer": "hlod1"}],
        });
        assert_eq!(expert.to_string(), written.to_string());
        let none = expanded(&json!({"default": "none"})).expect("reads");
        assert!(none.get("default").is_none());
        assert_eq!(
            none["layers"].as_array().map(Vec::len),
            Some(DEFAULT_HLOD_LEVELS)
        );
    }

    // Behaviour: a level count out of bounds, a default other than none, or a field of neither
    // form is refused by name.
    #[test]
    fn the_simple_form_refuses_what_it_does_not_name() {
        for (map, said) in [
            (
                json!({"levels": 0}),
                "levels must be a whole number from 1 to 256, got 0",
            ),
            (json!({"levels": 2.5}), "got 2.5"),
            (
                json!({"default": "hlod1"}),
                "default must be none or left out",
            ),
            (json!({"groups": {}}), "has no field groups"),
        ] {
            let refusal = expanded(&map).expect_err(said);
            assert!(refusal.message.contains(said), "{}", refusal.message);
        }
        let beside = crate::Hlod::read(Some(&json!({"levels": 2, "layers": []})));
        let Err(refusal) = beside else {
            panic!("levels beside layers is refused")
        };
        assert!(
            refusal.contains("levels belongs to the simple form"),
            "{refusal}"
        );
        // A grid past a double's exact whole numbers is the number a host's JSON reads as: what
        // JavaScript writes for it, shortest digits under 10^21 (2^57, 2^63 in a u64; 2^64, 2^68
        // past it), an exponent above.
        let host = |written: &str| serde_json::from_str::<Value>(written).expect("a number");
        for (power, written) in [
            (57, "144115188075855870"),
            (63, "9223372036854776000"),
            (64, "18446744073709552000"),
            (68, "295147905179352830000"),
            (78, "3.022314549036573e+23"),
        ] {
            assert_eq!(number(2f64.powi(power)), host(written), "2^{power}");
        }
        assert_eq!(number(512.0), host("512"));
        // A field set to null is left out: the form it would name, and the key.
        let layer = json!({"name": "hlod0", "builder": "instanced", "cellSize": 256,
                           "loadingRange": 512});
        let read = |hlod: Value| crate::Hlod::read(Some(&hlod)).map(|h| h.named);
        assert_eq!(
            read(json!({"layers": [layer], "levels": null, "default": null})),
            read(json!({"layers": [layer]}))
        );
        assert_eq!(
            read(json!({"levels": 3, "layers": null})),
            read(json!({"levels": 3}))
        );
        assert!(read(json!({"levels": 3})).is_ok());
    }
}
