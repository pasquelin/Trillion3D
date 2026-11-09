//! The `hashSet` main grid's HLOD settings: each HLOD level's grid (`hlodGrids`), the HLOD layers
//! that have grids on it (`hlodLayers`), and the grids of their own some of them stream on
//! (`hlodLayerGrids`, the reference's HLOD setups of a partition: `FRuntimePartitionHLODSetup`,
//! each naming the layers it includes and its own partition). A size left out is its level's,
//! else the layer's own (`hlod/grids.rs`, `loose_sizes`).
use super::super::name_match::present;
use super::super::reader::Reader;
use super::super::*;
use super::settings::LooseSettings;

/// A grid of HLOD layers' own (`hlodLayerGrids`): the names of the layers it streams and its cell
/// side and loading range, each its level's, else the layer's own, where `None`.
#[derive(Clone, Debug)]
pub(crate) struct LayerGrid {
    pub layers: Vec<String>,
    pub sizes: [Option<f64>; 2],
}

/// The HLOD settings `fields` names, read from `field`, written into `loose`; `Err` with the job's
/// refusal of one that does not read.
pub(super) fn read_hlod_settings(
    fields: &Map<String, Value>,
    field: &str,
    loose: &mut LooseSettings,
) -> std::result::Result<(), String> {
    let refuse = super::settings::refusal(field);
    if let Some(v) = present(fields.get("hlodGrids")) {
        loose.hlod_grids = (array(v, "hlodGrids", field)?.iter().enumerate())
            .map(|(at, level)| match present(Some(level)) {
                None => Ok([None, None]),
                Some(level) => {
                    let what = format!("{field}: hlodGrids[{at}]");
                    sizes(level, &PARTITION_HLOD_GRID_SETTINGS, &what)
                }
            })
            .collect::<std::result::Result<_, _>>()?;
    }
    if let Some(v) = present(fields.get("hlodLayers")) {
        loose.hlod_layers =
            Some(layer_names(v).ok_or_else(|| refuse("hlodLayers", "an array of layer names", v))?);
    }
    if let Some(v) = present(fields.get("hlodLayerGrids")) {
        let mut named = BTreeSet::new();
        for (at, grid) in array(v, "hlodLayerGrids", field)?.iter().enumerate() {
            let what = format!("{field}: hlodLayerGrids[{at}]");
            let grid = layer_grid(grid, &what)?;
            if let Some(name) = (grid.layers.iter()).find(|name| !named.insert(name.to_string())) {
                return Err(format!(
                    "{what}.layers names {name:?}, which an entry names already"
                ));
            }
            loose.hlod_layer_grids.push(grid);
        }
    }
    Ok(())
}

/// The array the setting `name` holds in `value`; `Err` with the job's refusal, `field` naming
/// where the grid was read from, for another value.
fn array<'v>(
    value: &'v Value,
    name: &str,
    field: &str,
) -> std::result::Result<&'v Vec<Value>, String> {
    let refuse = super::settings::refusal(field);
    value
        .as_array()
        .ok_or_else(|| refuse(name, "an array", value))
}

/// The HLOD layer names `value` lists: an array of texts, none empty; `None` for any other value.
fn layer_names(value: &Value) -> Option<Vec<String>> {
    (value.as_array())?
        .iter()
        .map(|name| {
            name.as_str()
                .filter(|name| !name.is_empty())
                .map(str::to_string)
        })
        .collect()
}

/// The cell side and loading range of the HLOD grid `what` names in `value`, an object of
/// `accepted`, each `None` left out; `Err` for another value, a field it does not hold or a size
/// not above 0.
fn sizes(
    value: &Value,
    accepted: &[&str],
    what: &str,
) -> std::result::Result<[Option<f64>; 2], String> {
    let settings = accepted.join(", ");
    let fields =
        (value.as_object()).ok_or_else(|| format!("{what} must be an object of {settings}"))?;
    if let Some(key) = fields.keys().find(|key| !accepted.contains(&key.as_str())) {
        return Err(format!("{what} has no field {key}: {settings}"));
    }
    let prefix = format!("{what}.");
    let read = Reader {
        map: fields,
        what: &prefix,
    };
    let metres = |name: &str| read.metres(name).map_err(|refusal| refusal.message);
    Ok([metres("cellSize")?, metres("loadingRange")?])
}

/// The grid of layers' own `what` names in `value`: the layers it lists, one or more, and its
/// sizes; `Err` for another value.
fn layer_grid(value: &Value, what: &str) -> std::result::Result<LayerGrid, String> {
    let sizes = sizes(value, &PARTITION_HLOD_LAYER_GRID_SETTINGS, what)?;
    let listed = value.get("layers");
    let layers = (listed.and_then(layer_names)).filter(|names| !names.is_empty());
    let layers = layers.ok_or_else(|| {
        let got = listed.map_or("nothing".to_string(), Value::to_string);
        format!("{what}.layers must be an array of one layer name or more, got {got}")
    })?;
    Ok(LayerGrid { layers, sizes })
}
