//! Native-only, workspace-scoped preview capabilities. Only native user consent can create a grant.
//! Keep grants outside the workspace/index. Read and verify the *same handle*;
//! replacing a link or its ancestor must not redirect the read to another file.
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;

const MISSING: &str = "This file is unavailable.";
const MAX_TEXT: u64 = 1024 * 1024;
const MAX_RAW: u64 = 20 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
struct Grant {
    path: PathBuf,
    #[serde(default)]
    folder: Option<Folder>,
    identity: (u64, u64),
    #[serde(default)]
    created: Option<std::time::SystemTime>,
    #[serde(default)]
    expected: Option<PathBuf>,
}
#[derive(Serialize)]
pub struct Selection {
    id: String,
    name: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    path: String,
    name: String,
    size_bytes: u64,
    content: Option<String>,
    reason: Option<&'static str>,
}

// Export and other API writers may create files outside the Snaglet home. A
// JSON registry in an app-config or project directory would be forgeable.
// Use the active home (also honors relocation), protected by exportPaths.ts.
fn registry() -> Result<PathBuf, String> {
    let home = match crate::SIDECAR.get() {
        Some(state) => crate::sidecar::active_home(state),
        // The dev shell uses an external API; never fall back to the production home.
        #[cfg(debug_assertions)]
        None => dev_home(std::env::var_os("SNAGLET_HOME").map(PathBuf::from))?,
        #[cfg(not(debug_assertions))]
        None => return Err("A running desktop workspace is required.".into()),
    };
    Ok(home.join("runtime").join("selected-file-grants-v1"))
}

#[cfg(debug_assertions)]
fn dev_home(home: Option<PathBuf>) -> Result<PathBuf, String> {
    home.filter(|path| path.is_absolute() && path.is_dir())
        .ok_or_else(|| {
            "Start the dev shell with SNAGLET_HOME set to the dev server's workspace.".into()
        })
}
fn record(root: &Path, id: &str) -> Result<PathBuf, String> {
    let uuid = Uuid::parse_str(id).map_err(|_| "Unknown file reference")?;
    if uuid.to_string() != id {
        return Err("Unknown file reference".into());
    }
    Ok(root.join(uuid.to_string()))
}
#[cfg(unix)]
fn identity(f: &File) -> Result<(u64, u64), String> {
    use std::os::unix::fs::MetadataExt;
    let m = f.metadata().map_err(|_| MISSING)?;
    Ok((m.dev(), m.ino()))
}
#[cfg(windows)]
fn identity(f: &File) -> Result<(u64, u64), String> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    if unsafe { GetFileInformationByHandle(f.as_raw_handle().cast(), &mut info) } == 0 {
        return Err(MISSING.into());
    }
    Ok((
        info.dwVolumeSerialNumber.into(),
        (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
    ))
}
fn open_regular(path: &Path) -> Result<File, String> {
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = opts.open(path).map_err(|_| MISSING)?;
    if !file.metadata().map_err(|_| MISSING)?.is_file() {
        return Err(MISSING.into());
    }
    Ok(file)
}
fn capture(path: PathBuf, expected: Option<&Path>) -> Result<(Grant, File), String> {
    let file = open_regular(&path)?;
    let grant = Grant {
        folder: None,
        identity: identity(&file)?,
        created: file.metadata().map_err(|_| MISSING)?.created().ok(),
        expected: expected.map(Path::to_owned),
        path,
    };
    Ok((grant, file))
}
fn persist(root: &Path, grant: &Grant) -> Result<Selection, String> {
    let path = &grant.path;
    let name = path
        .file_name()
        .ok_or(MISSING)?
        .to_string_lossy()
        .into_owned();
    let id = Uuid::new_v4().to_string();
    let target = record(root, &id)?;
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(root).map_err(|e| e.to_string())?;
    tmp.write_all(&serde_json::to_vec(grant).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    tmp.persist(target).map_err(|e| e.to_string())?;
    Ok(Selection { id, name })
}
fn authorized(root: &Path, id: &str) -> Result<(File, PathBuf), String> {
    let bytes = fs::read(record(root, id)?).map_err(|_| "Unknown file reference")?;
    let grant: Grant = serde_json::from_slice(&bytes).map_err(|_| "Invalid file reference")?;
    verify(&grant)
}
fn verify(grant: &Grant) -> Result<(File, PathBuf), String> {
    if grant.path.canonicalize().map_err(|_| MISSING)? != grant.path {
        return Err(MISSING.into());
    }
    if let Some(expected) = &grant.expected {
        if expected.canonicalize().map_err(|_| MISSING)? != grant.path {
            return Err(MISSING.into());
        }
    }
    let file = match &grant.folder {
        Some(folder) => folder.open(&grant.path)?,
        None => open_regular(&grant.path)?,
    };
    if identity(&file)? != grant.identity
        || grant
            .created
            .is_some_and(|created| file.metadata().and_then(|m| m.created()).ok() != Some(created))
    {
        return Err(MISSING.into());
    }
    Ok((file, grant.path.clone()))
}

fn native_path(path: &Path) -> Result<String, String> {
    dunce::simplified(path)
        .to_str()
        .map(str::to_owned)
        .ok_or_else(|| "Cannot represent the selected path as text.".into())
}

/// Resolve only a live picker capability; copying does not read file contents.
#[tauri::command]
pub async fn one_off_file_path(id: String) -> Result<String, String> {
    composer_path(&registry()?, &id)
}
fn composer_path(root: &Path, id: &str) -> Result<String, String> {
    let (_, path) = read_scoped(root, id, None, None)?;
    native_path(&path)
}
// The index is private to the active home. Hash an unambiguous tuple so neither
// a message identifier nor its path can become a registry filename. The index
// is not a capability: only native consent creates the random UUID it points to.
fn binding(root: &Path, chip: &str, expected: &Path) -> Result<PathBuf, String> {
    use sha2::{Digest, Sha256};
    if chip.is_empty() || !expected.is_absolute() {
        return Err("Invalid chip context".into());
    }
    let bytes = serde_json::to_vec(&(chip, expected)).map_err(|e| e.to_string())?;
    Ok(root.join(format!("chip-{:x}", Sha256::digest(bytes))))
}
// Never use a renderer-supplied label, dialog result or file identity. Reject paths
// that cannot be faithfully displayed, including bidi overrides and line breaks.
fn display_path(path: &Path) -> Result<&str, String> {
    let text = path.to_str().ok_or(MISSING)?;
    let misleading = |c: char| {
        c.is_control()
            || matches!(c, '\u{061c}' | '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
    };
    if text.chars().any(misleading) {
        return Err(MISSING.into());
    }
    // rfd's Linux dialog can interpret markup, printf directives or escapes.
    #[cfg(target_os = "linux")]
    if text.contains(['<', '>', '&', '\\', '%']) {
        return Err(MISSING.into());
    }
    Ok(text)
}
// A folder grant pins the directory, not just its name. Open descendants
// relative to that verified handle (including for later media reads).
#[derive(Serialize, Deserialize)]
struct Folder {
    path: PathBuf,
    identity: (u64, u64),
    created: Option<std::time::SystemTime>,
}
impl Folder {
    fn handle(path: &Path) -> Result<File, String> {
        cap_std::fs::Dir::open_ambient_dir(path, cap_std::ambient_authority())
            .map(|d| d.into_std_file())
            .map_err(|_| MISSING.into())
    }
    fn capture(path: PathBuf) -> Result<Self, String> {
        let dir = Self::handle(&path)?;
        Ok(Self {
            identity: identity(&dir)?,
            created: dir.metadata().map_err(|_| MISSING)?.created().ok(),
            path,
        })
    }
    // The directory at `path` now, only if it is still the one consented to.
    fn pinned(&self) -> Result<File, String> {
        let dir = Self::handle(&self.path)?;
        if identity(&dir)? != self.identity
            || self
                .created
                .is_some_and(|c| dir.metadata().and_then(|m| m.created()).ok() != Some(c))
        {
            return Err(MISSING.into());
        }
        Ok(dir)
    }
    fn open(&self, path: &Path) -> Result<File, String> {
        let relative = path.strip_prefix(&self.path).map_err(|_| MISSING)?;
        let dir = self.pinned()?;
        let mut opts = cap_std::fs::OpenOptions::new();
        opts.read(true);
        #[cfg(unix)]
        {
            use cap_std::fs::OpenOptionsExt;
            opts.custom_flags(libc::O_NONBLOCK);
        }
        let file = cap_std::fs::Dir::from_std_file(dir)
            .open_with(relative, &opts)
            .map_err(|_| MISSING)?
            .into_std();
        if !file.metadata().map_err(|_| MISSING)?.is_file() {
            return Err(MISSING.into());
        }
        Ok(file)
    }
}
fn folder_key(root: &Path, path: &Path) -> Result<PathBuf, String> {
    use sha2::{Digest, Sha256};
    Ok(root.join(format!(
        "folder-{:x}",
        Sha256::digest(display_path(path)?.as_bytes())
    )))
}
// macOS serves /tmp, /var and /etc from /private through fixed system links,
// so a path written the short way is still the path it names.
#[cfg(target_os = "macos")]
fn system_alias(path: &Path) -> Option<PathBuf> {
    ["tmp", "var", "etc"].iter().find_map(|name| {
        let rest = path.strip_prefix(Path::new("/").join(name)).ok()?;
        Some(Path::new("/private").join(name).join(rest))
    })
}
#[cfg(not(target_os = "macos"))]
fn system_alias(_: &Path) -> Option<PathBuf> {
    None
}
fn approve(
    root: &Path,
    chip: &str,
    expected: &Path,
    pick: impl FnOnce(&Path) -> Option<PathBuf>,
) -> Result<Option<Selection>, String> {
    let key = binding(root, chip, expected)?;
    if let Some(id) = recall(root, chip, expected)? {
        return Ok(Some(Selection {
            id,
            name: expected
                .file_name()
                .ok_or(MISSING)?
                .to_string_lossy()
                .into_owned(),
        }));
    }
    let path = expected.canonicalize().map_err(|_| MISSING)?;
    // Don't reinterpret a link or '..' as authority to preview its target.
    if dunce::simplified(&path) != dunce::simplified(expected)
        && system_alias(expected).as_deref() != Some(path.as_path())
    {
        return Err(MISSING.into());
    }
    // Pin file identity across the picker without reading any content.
    let (mut grant, _pinned) = capture(path.clone(), Some(expected))?;
    let mut candidates = Vec::new();
    let mut approved = None;
    for ancestor in path.ancestors().skip(1) {
        match fs::read(folder_key(root, ancestor)?) {
            Ok(bytes) => {
                let folder: Folder = serde_json::from_slice(&bytes).map_err(|_| MISSING)?;
                if folder.path != ancestor {
                    return Err(MISSING.into());
                }
                if folder.pinned().is_ok() {
                    approved = Some(folder);
                    break;
                }
                // The consented directory was replaced. Forget it; consent
                // for the directory there now has to come from the picker.
                forget(&folder_key(root, ancestor)?)?;
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(_) => return Err(MISSING.into()),
        }
        candidates.push(ancestor);
    }
    let new_folder = approved.is_none();
    grant.folder = match approved {
        Some(folder) => Some(folder),
        None => {
            // Snapshot possible containing directories before showing the picker.
            let candidates = candidates
                .into_iter()
                .filter_map(|p| Folder::capture(p.to_owned()).ok())
                .collect::<Vec<_>>();
            let Some(selected) = pick(path.parent().ok_or(MISSING)?) else {
                return Ok(None);
            };
            let selected = selected.canonicalize().map_err(|_| MISSING)?;
            Some(
                candidates
                    .into_iter()
                    .find(|f| f.path == selected)
                    .ok_or(MISSING)?,
            )
        }
    };
    verify(&grant)?;
    let selection = persist(root, &grant)?;
    if new_folder {
        let folder = grant.folder.as_ref().ok_or(MISSING)?;
        let mut tmp = tempfile::NamedTempFile::new_in(root).map_err(|e| e.to_string())?;
        serde_json::to_writer(&mut tmp, folder).map_err(|e| e.to_string())?;
        tmp.persist(folder_key(root, &folder.path)?)
            .map_err(|e| e.to_string())?;
    }
    let mut tmp = tempfile::NamedTempFile::new_in(root).map_err(|e| e.to_string())?;
    tmp.write_all(selection.id.as_bytes())
        .map_err(|e| e.to_string())?;
    tmp.persist(key).map_err(|e| e.to_string())?;
    Ok(Some(selection))
}
fn recall(root: &Path, chip: &str, expected: &Path) -> Result<Option<String>, String> {
    let key = binding(root, chip, expected)?;
    let id = match fs::read_to_string(&key) {
        Ok(id) => id,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            display_path(expected)?;
            if !expected.is_file() {
                return Err(MISSING.into());
            }
            return Ok(None);
        }
        Err(e) => return Err(e.to_string()),
    };
    if authorized(root, &id).is_ok() {
        return Ok(Some(id));
    }
    // The file was replaced or moved. Drop the capability and its binding so
    // the chip goes through approval again for the file that is there now.
    if let Ok(path) = record(root, &id) {
        forget(&path)?;
    }
    forget(&key)?;
    display_path(expected)?;
    if !expected.is_file() {
        return Err(MISSING.into());
    }
    Ok(None)
}
fn forget(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
#[tauri::command]
pub async fn approve_one_off_file(
    chip_key: String,
    expected_path: PathBuf,
) -> Result<Option<Selection>, String> {
    approve(&registry()?, &chip_key, &expected_path, |parent| {
        rfd::FileDialog::new()
            .set_title("Choose a containing folder to allow file previews in Snaglet")
            .set_directory(parent)
            .pick_folder()
    })
}
#[tauri::command]
pub async fn pick_one_off_file() -> Result<Option<Selection>, String> {
    let root = registry()?;
    rfd::FileDialog::new()
        .set_title("Choose one file to link and preview in Snaglet")
        .pick_file()
        .map(|path| {
            persist(
                &root,
                &capture(path.canonicalize().map_err(|_| MISSING)?, None)?.0,
            )
        })
        .transpose()
}
fn bounded(file: File, limit: u64) -> Result<Vec<u8>, String> {
    if file.metadata().map_err(|_| MISSING)?.len() > limit {
        return Err("too_large".into());
    }
    let mut bytes = Vec::new();
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| MISSING)?;
    if bytes.len() as u64 > limit {
        return Err("too_large".into());
    }
    Ok(bytes)
}
// An opaque ID embedded in markdown is valid for a composer link, not a
// substitute for the native binding of a remembered message-path grant.
fn read_scoped(
    root: &Path,
    id: &str,
    chip: Option<&str>,
    expected: Option<&Path>,
) -> Result<(File, PathBuf), String> {
    let bytes = fs::read(record(root, id)?).map_err(|_| MISSING)?;
    let grant: Grant = serde_json::from_slice(&bytes).map_err(|_| MISSING)?;
    match (&grant.expected, chip, expected) {
        (None, None, None) => (),
        (Some(path), Some(chip), Some(expected))
            if path == expected
                && fs::read_to_string(binding(root, chip, expected)?)
                    .ok()
                    .as_deref()
                    == Some(id) =>
        {
            ()
        }
        _ => return Err(MISSING.into()),
    }
    verify(&grant)
}
#[tauri::command]
pub async fn read_one_off_file(
    id: String,
    chip_key: Option<String>,
    expected_path: Option<PathBuf>,
) -> Result<Preview, String> {
    let (file, path) = read_scoped(
        &registry()?,
        &id,
        chip_key.as_deref(),
        expected_path.as_deref(),
    )?;
    let size_bytes = file.metadata().map_err(|_| MISSING)?.len();
    let (content, reason) = match bounded(file, MAX_TEXT) {
        Ok(bytes) => match String::from_utf8(bytes) {
            Ok(s) if !s.contains('\0') => (Some(s), None),
            _ => (None, Some("binary")),
        },
        Err(e) if e == "too_large" => (None, Some("too_large")),
        Err(e) => return Err(e),
    };
    Ok(Preview {
        name: path
            .file_name()
            .ok_or(MISSING)?
            .to_string_lossy()
            .into_owned(),
        path: native_path(&path)?,
        size_bytes,
        content,
        reason,
    })
}
#[tauri::command]
pub async fn read_one_off_raw(
    id: String,
    chip_key: Option<String>,
    expected_path: Option<PathBuf>,
) -> Result<tauri::ipc::Response, String> {
    let (file, _) = read_scoped(
        &registry()?,
        &id,
        chip_key.as_deref(),
        expected_path.as_deref(),
    )?;
    bounded(file, MAX_RAW).map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(debug_assertions)]
    #[test]
    fn dev_shell_uses_only_an_explicit_existing_workspace() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(dev_home(Some(temp.path().to_owned())).unwrap(), temp.path());
        assert!(dev_home(None).is_err());
        assert!(dev_home(Some(PathBuf::from("relative"))).is_err());
        assert!(dev_home(Some(temp.path().join("missing"))).is_err());
    }

    #[test]
    fn folder_consent_is_explicit_and_workspace_scoped() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().canonicalize().unwrap();
        let root = home.join("registry");
        let dir = home.join("allowed");
        let nested = dir.join("sub");
        fs::create_dir_all(&nested).unwrap();
        let path = nested.join("notes");
        let sibling = dir.join("sibling");
        let outside = home.join("allowed-not");
        for p in [&path, &sibling, &outside] {
            fs::write(p, "text").unwrap();
        }
        assert!(approve(&root, "a", &path, |_| None).unwrap().is_none());
        let wrong = home.join("wrong");
        fs::create_dir(&wrong).unwrap();
        assert!(approve(&root, "a", &path, |_| Some(wrong.clone())).is_err());
        assert!(!root.exists());
        let id = approve(&root, "a", &path, |_| Some(dir.clone()))
            .unwrap()
            .unwrap()
            .id;
        assert!(read_scoped(&root, &id, Some("a"), Some(&path)).is_ok());
        assert!(read_scoped(&root, &id, None, None).is_err());
        assert!(approve(&root, "b", &sibling, |_| panic!())
            .unwrap()
            .is_some());
        assert!(approve(&root, "b", &outside, |_| None).unwrap().is_none());
        assert!(approve(&home.join("other"), "a", &path, |_| None)
            .unwrap()
            .is_none());
        #[cfg(unix)]
        {
            let link = dir.join("escape");
            std::os::unix::fs::symlink(&outside, &link).unwrap();
            assert!(approve(&root, "b", &link, |_| panic!()).is_err());
        }
        // A replaced folder is not the one consented to: it asks again.
        fs::rename(&dir, home.join("old")).unwrap();
        fs::create_dir(&dir).unwrap();
        fs::write(&sibling, "replacement").unwrap();
        assert!(approve(&root, "new", &sibling, |_| None).unwrap().is_none());
        let id = approve(&root, "new", &sibling, |_| Some(dir.clone()))
            .unwrap()
            .unwrap()
            .id;
        assert!(read_scoped(&root, &id, Some("new"), Some(&sibling)).is_ok());
        assert!(approve(&root, "again", &sibling, |_| panic!())
            .unwrap()
            .is_some());
    }
    #[test]
    fn a_chip_recovers_after_its_file_is_replaced() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().canonicalize().unwrap();
        let root = home.join("registry");
        let dir = home.join("allowed");
        fs::create_dir(&dir).unwrap();
        let path = dir.join("report");
        fs::write(&path, "first").unwrap();
        let first = approve(&root, "a", &path, |_| Some(dir.clone()))
            .unwrap()
            .unwrap()
            .id;
        // An editor's atomic save: a new file takes the old name.
        fs::write(dir.join("report.tmp"), "second").unwrap();
        fs::rename(dir.join("report.tmp"), &path).unwrap();
        assert!(read_scoped(&root, &first, Some("a"), Some(&path)).is_err());
        let second = approve(&root, "a", &path, |_| panic!())
            .unwrap()
            .unwrap()
            .id;
        assert_ne!(first, second);
        let (file, _) = read_scoped(&root, &second, Some("a"), Some(&path)).unwrap();
        assert_eq!(bounded(file, 16).unwrap(), b"second");
        assert!(read_scoped(&root, &first, Some("a"), Some(&path)).is_err());
        // Gone entirely: nothing to approve.
        fs::remove_file(&path).unwrap();
        assert!(approve(&root, "a", &path, |_| panic!()).is_err());
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn a_system_alias_path_reaches_consent_for_the_real_location() {
        let tmp = tempfile::tempdir().unwrap();
        let real = tmp.path().canonicalize().unwrap();
        // tempdir() hands back the short /var form of a /private/var path.
        let written = tmp.path().join("notes");
        assert_ne!(written, real.join("notes"));
        fs::write(&written, "text").unwrap();
        let root = real.join("registry");
        let id = approve(&root, "a", &written, |parent| {
            assert_eq!(parent, real);
            Some(real.clone())
        })
        .unwrap()
        .unwrap()
        .id;
        assert!(read_scoped(&root, &id, Some("a"), Some(&written)).is_ok());
        assert_eq!(
            system_alias(Path::new("/tmp/a/b")),
            Some(PathBuf::from("/private/tmp/a/b"))
        );
        assert_eq!(system_alias(Path::new("/Users/a")), None);
        assert_eq!(system_alias(Path::new("/tmpfile")), None);
    }
    #[test]
    fn old_chip_and_composer_grants_do_not_authorize_neighbors() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        let root = dir.join("registry");
        let path = dir.join("selected");
        let sibling = dir.join("other");
        fs::write(&path, "selected").unwrap();
        fs::write(&sibling, "other").unwrap();
        persist(&root, &capture(path.clone(), None).unwrap().0).unwrap();
        let id = persist(&root, &capture(path.clone(), Some(&path)).unwrap().0)
            .unwrap()
            .id;
        fs::write(binding(&root, "a", &path).unwrap(), &id).unwrap();
        assert_eq!(
            approve(&root, "a", &path, |_| panic!())
                .unwrap()
                .unwrap()
                .id,
            id
        );
        assert!(approve(&root, "b", &path, |_| None).unwrap().is_none());
        assert!(approve(&root, "a", &sibling, |_| None).unwrap().is_none());
    }
    #[test]
    fn composer_grant_reads_current_bytes_but_not_a_missing_or_replaced_file() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        let path = dir.join("composed");
        let root = dir.join("registry");
        fs::write(&path, "before").unwrap();
        let id = persist(&root, &capture(path.clone(), None).unwrap().0)
            .unwrap()
            .id;
        assert_eq!(
            composer_path(&root, &id).unwrap(),
            native_path(&path).unwrap()
        );
        let read = || read_scoped(&root, &id, None, None);
        fs::write(&path, "after").unwrap();
        assert_eq!(bounded(read().unwrap().0, 8).unwrap(), b"after");
        fs::rename(&path, path.with_extension("bak")).unwrap();
        assert!(read().is_err());
        fs::write(&path, "new file").unwrap();
        assert!(read().is_err());
        assert!(record(&root, "../composed").is_err());
    }
    #[test]
    fn deceptive_paths_do_not_reach_confirmation() {
        assert!(display_path(Path::new("/tmp/note\nYes")).is_err());
        assert!(display_path(Path::new("/tmp/\u{202e}txt.md")).is_err());
    }
    #[test]
    fn replacement_during_confirmation_never_receives_grant() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().canonicalize().unwrap().join("notes");
        let root = tmp.path().join("registry");
        fs::write(&path, "notes").unwrap();
        assert!(approve(&root, "a", &path, |_| {
            fs::rename(&path, path.with_extension("bak")).unwrap();
            fs::write(&path, "new").unwrap();
            path.parent().map(Path::to_owned)
        })
        .is_err());
        assert!(!root.exists());
    }
    #[cfg(unix)]
    #[test]
    fn symlink_redirect_to_neighbor_is_denied() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("grants");
        let path = temp.path().join("file");
        fs::write(&path, "selected").unwrap();
        let id = persist(
            &root,
            &capture(path.canonicalize().unwrap(), None).unwrap().0,
        )
        .unwrap()
        .id;
        fs::rename(&path, path.with_file_name("moved")).unwrap();
        let neighbor = path.with_file_name("neighbor");
        fs::write(&neighbor, "private").unwrap();
        std::os::unix::fs::symlink(neighbor, path).unwrap();
        assert!(authorized(&root, &id).is_err());
    }
}
