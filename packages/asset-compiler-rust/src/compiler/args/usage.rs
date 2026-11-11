//! The command line's forms and its usage: the fields each short form leaves out
//! (`SHORT_FORMS`), the usage line spelled from them and from every flag a job field takes
//! (`usage`), which a command line of no form is refused with, and the command line a host hands
//! over in a file (`command_line`).
use super::texture_formats::{texture_format_choices, TEXTURE_FORMAT_OPTION};
use crate::hair_strands::abi::{HAIR_STRANDS_ENDING_POINT_OPTION, HAIR_STRANDS_GROUPS_OPTION};
use crate::volumetric_lightmap::bake::abi::LIGHTMAP_BAKE_OPTION;
use crate::*;

/// The fields each form of the command line leaves out, the full form first: a short form
/// leaves out `simplification`, then `threads` and `ramBudgetMb` too (`abi.rs`).
pub(super) const SHORT_FORMS: [&[&str]; 3] = [
    &[],
    &[job_field::SIMPLIFICATION],
    &[
        job_field::THREADS,
        job_field::RAM_BUDGET_MB,
        job_field::SIMPLIFICATION,
    ],
];

/// The command line's usage, spelled from `JOB_FIELDS` and `SHORT_FORMS`: the fields in order,
/// a run of fields the same short form first leaves out in one pair of brackets.
pub(super) fn usage() -> String {
    let word = |field: &str| match field {
        job_field::SCOPE => SCOPES.join("|"),
        job_field::SIMPLIFICATION => SIMPLIFICATIONS.join("|"),
        _ => field.to_string(),
    };
    let mut runs: Vec<(Option<usize>, Vec<String>)> = Vec::new();
    for field in JOB_FIELDS {
        let form = SHORT_FORMS.iter().position(|out| out.contains(&field));
        match runs.last_mut() {
            Some((at, words)) if form.is_some() && *at == form => words.push(word(field)),
            _ => runs.push((form, vec![word(field)])),
        }
    }
    let line: Vec<String> = runs
        .into_iter()
        .map(|(form, words)| match form {
            Some(_) => format!("[{}]", words.join(" ")),
            None => words.join(" "),
        })
        .collect();
    format!(
        "Usage: trillion3d-compiler {} [{TEXTURE_FORMAT_OPTION}{}] [{HLOD_OPTION}JSON] [{TEMPORAL_AA_OPTION}{}|true|false] [{RESPONSIVE_OPTION}JSON] [{MATERIALS_OPTION}JSON] [{VOXELIZE_OPTION}JSON] [{PARTITION_SCHEME_OPTION}{}|true] [{PARTITION_GRID_OPTION}JSON] [{PARTITION_GRIDS_OPTION}JSON] [{MESH_BUILD_OPTION}JSON] [{OBJECT_SETTINGS_OPTION}JSON] [{LIGHTMAP_BAKE_OPTION}JSON|true|false] [{HAIR_STRANDS_ENDING_POINT_OPTION}true|false] [{HAIR_STRANDS_GROUPS_OPTION}JSON]\n       trillion3d-compiler {ARGUMENTS_FILE_OPTION} FILE\n       trillion3d-compiler --jobs FILE|-\n       {} is a directory or a file in one of the formats --version lists",
        line.join(" "),
        texture_format_choices().join("|"),
        TEMPORAL_AA_LEVELS.join("|"),
        PARTITION_SCHEMES.join("|"),
        job_field::SOURCE
    )
}

/// The command line `given`, or — `ARGUMENTS_FILE_OPTION FILE` — the one the file holds, a JSON
/// array of strings: a job's options grow with what they name — a material graph's translation
/// carries its code — past what a system lets a command line hold, so a host hands them over in a
/// file; why it does not read otherwise.
pub fn command_line(given: Vec<String>) -> std::result::Result<Vec<String>, String> {
    match given.as_slice() {
        [flag, path] if flag == ARGUMENTS_FILE_OPTION => {
            let text = std::fs::read_to_string(path).map_err(|e| format!("{flag} {path}: {e}"))?;
            serde_json::from_str(&text).map_err(|e| format!("{flag} {path}: {e}"))
        }
        [flag, ..] if flag == ARGUMENTS_FILE_OPTION => {
            Err(format!("Usage: trillion3d-compiler {flag} FILE"))
        }
        _ => Ok(given),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `words` as a command line.
    fn line(words: &[&str]) -> Vec<String> {
        words.iter().map(|word| word.to_string()).collect()
    }

    // Behaviour: a command line is read as given; the flag and a file read the line the file holds,
    // whatever its length; the flag without a file, a file that does not read or that holds no
    // array of strings is refused, naming the flag.
    #[test]
    fn a_command_line_handed_in_a_file_is_the_one_it_holds() {
        let given = line(&["in.gltf", "out", "full", "1000", "/assets/"]);
        assert_eq!(command_line(given.clone()), Ok(given.clone()));
        let dir = crate::tests::directories::scratch("args", "file");
        let file = dir.join("args.json");
        let mut held = given.clone();
        held.push(format!(
            "{MATERIALS_OPTION}{{\"M\": {{\"graph\": \"{}\"}}}}",
            "x".repeat(40_000)
        ));
        std::fs::write(&file, serde_json::to_vec(&held).expect("json")).expect("the file");
        let path = file.to_string_lossy().into_owned();
        assert_eq!(
            command_line(line(&[ARGUMENTS_FILE_OPTION, &path])),
            Ok(held)
        );
        std::fs::write(&file, "{\"not\": \"a line\"}").expect("the file");
        let refused = [
            line(&[ARGUMENTS_FILE_OPTION]),
            line(&[ARGUMENTS_FILE_OPTION, &path]),
            line(&[ARGUMENTS_FILE_OPTION, "no-such-file.json"]),
            line(&[ARGUMENTS_FILE_OPTION, &path, "more"]),
        ];
        for words in refused {
            let why = command_line(words.clone()).expect_err("refused");
            assert!(why.contains(ARGUMENTS_FILE_OPTION), "{words:?}: {why}");
        }
        let _ = std::fs::remove_dir_all(dir);
    }
}
