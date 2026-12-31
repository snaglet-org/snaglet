# Projects

A project groups threads, tables, docs and containers, and can link a folder on your computer. A
container is a plain folder in the Workspace tree.

## Using it

- Create either from the Workspace **+** menu.
- To turn a container into a project, open its **Properties** and choose **Make this a project**.
  It can't be undone, and agents can't do it.
- Threads and tables can be in a project, or in none, never in a plain container.

## Linked folders

- Set the folder in the project's **Properties**. The link preview shows the eligible file count.
  Linking a folder with more than 500 eligible files requires confirmation, even if indexing is off.
- Linking or switching to a folder without `snaglet.config.json` creates the file with indexing off,
  even if the previous folder was indexed. Choose **Enable background indexing** in **Properties**
  to index the new folder. Existing folder settings are preserved, including on an unchanged link.
  Both the project switch and `embeddings.enabled` must be on to index. Edit file rules by hand
  or with **Indexing paths and rules**:

```json
{
  "embeddings": {
    "enabled": true,
    "ignorePaths": ["dist", "notes/drafts.md"],
    "ignoreFileTypes": ["csv"]
  }
}
```

- `includePaths` is an optional allowlist. `node_modules`, `.git`, build output, lockfiles,
  binaries, media and dotfiles are always skipped.
- **Disable background indexing** sets `"enabled": false`: indexing pauses, the index stays.
- A manual folder backfill checks memory before embedding each file. It waits and retries every
  second under macOS warning or critical pressure, or below 512 MiB available on other systems
  (also the fallback if the macOS pressure reading is unavailable). You can cancel while it waits;
  completed embeddings are kept.
- Unlinking, or deleting `snaglet.config.json`, deletes the index. Your files are never changed.
- A moved folder is relinked when Snaglet finds exactly one match under your home folder or
  places such as `Projects`, `Desktop` and `Documents`. Otherwise Snaglet pauses indexing and
  notifies you; set the new path in **Properties**. A missing folder never deletes the index.

## Renaming images

- Double-click an image's name in the Workspace tree or pane title, press **F2**, or right-click
  and choose **Rename**. Agents can too. The stored file becomes `<name>-<image id>.png` (or
  `.jpg` and so on) in `~/.snaglet/images`, so two images can share a name.
- An image in a linked folder is renamed on disk, from its pane title. It keeps its type
  (`Sunset` and `Sunset.png` both work; `.jpg` and `.jpeg` match). A name already in the folder is
  refused; changing only capitals works.
- File chips hold the path, so chips made before a rename stop opening the file.

## How it's built

- A project is a `containers` row with `category = 'project'`; there is no projects table.
  `folder_path` and the other project columns are read through
  `packages/db/tables/projects/ProjectModel.ts`. A trigger stops a project turning back into a
  container.
- Routes: `apps/server/src/domains/containers/` (`ContainerTreeService.ts` builds the tree) and
  `apps/server/src/domains/projects/projects.routes.ts`.
- `apps/server/src/services/fileIndexing/` watches linked folders, applies the config and fills
  `files` and `file_embeddings`. `projectFolderRecovery.ts` in `apps/server/src/services/linkedFolders/`
  relinks moved folders.
- Renames: `apps/server/src/domains/files/renameProjectFile.ts` and `ImageModel.rename`
  (`packages/db/tables/images/ImageModel.ts`).
- UI: `apps/desktop-ui/src/pages/Dashboard/views/ContainerView/` and
  `apps/desktop-ui/src/features/workspace-tree/`. Agents read, create and update containers and
  projects with the `container` tool (alias `project`).
- More: [Architecture](./architecture.md#data-model).

## Related

- [Docs](./docs.md)
- [Tables](./tables.md)
- [Threads](./threads.md)
- [Search](./search.md)
- [Backups](./backups.md)
