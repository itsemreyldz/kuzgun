use super::*;
use std::io::Write;

fn zip_with(folder: &Path, names: &[&str]) -> PathBuf {
    let path = folder.join("engine.zip");
    let mut zip = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
    for name in names {
        zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(b"MZ").unwrap();
    }
    zip.finish().unwrap();
    path
}

#[test]
fn unpacks_an_engine_and_refuses_one_that_writes_elsewhere() {
    let folder = tempfile::tempdir().unwrap();
    let target = folder.path().join("engine").join("abc");
    std::fs::create_dir_all(target.parent().unwrap()).unwrap();
    unpack(&zip_with(folder.path(), &["build/llama-server.exe", "build/ggml.dll"]), &target).unwrap();
    assert_eq!(installed(&target).unwrap(), target.join("build").join(PROGRAM));

    let evil = zip_with(folder.path(), &["llama-server.exe", "../../evil.exe"]);
    assert!(unpack(&evil, &target).is_err());
    assert!(!folder.path().join("evil.exe").exists());
    assert!(installed(&target).is_some(), "the good engine is still there");
    assert!(unpack(&zip_with(folder.path(), &["readme.txt"]), &target).is_err());
}

#[test]
fn the_engine_listens_here_only_and_keeps_its_key_off_the_command_line() {
    let arguments = arguments(Path::new("m.gguf"), "qwen3-4b", 4567, 0).join(std::ffi::OsStr::new(" "));
    let line = arguments.to_string_lossy();
    assert!(line.contains("--host 127.0.0.1 ") && line.contains("--port 4567 ") && line.contains("--offline"), "{line}");
    assert!(!line.contains("api-key"));
}

#[test]
fn measures_this_computer() {
    let hardware = hardware();
    assert!(hardware.cores >= 1);
    if cfg!(windows) {
        assert!(hardware.ram_mb > 1000, "{hardware:?}");
    }
}
