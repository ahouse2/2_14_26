import { useRef, useState, type ChangeEvent } from 'react';

export interface FolderUploadEntry {
  file: File;
  relativePath: string;
}

interface FolderUploadZoneProps {
  onFolderStart?: (
    folderName: string,
    docType: 'my_documents' | 'opposition_documents',
    files: FolderUploadEntry[]
  ) => void | Promise<void>;
}

type FileSystemDirectoryHandleEntry = {
  kind: 'file' | 'directory';
  name: string;
  getFile?: () => Promise<File>;
  values?: () => AsyncIterable<FileSystemDirectoryHandleEntry>;
};

export function FolderUploadZone({ onFolderStart }: FolderUploadZoneProps) {
  const [docType, setDocType] = useState<'my_documents' | 'opposition_documents'>('my_documents');
  const [folderLabel, setFolderLabel] = useState<string | null>(null);
  const [fileCount, setFileCount] = useState<number>(0);
  const [dropActive, setDropActive] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const ensureDirectoryAttributes = (input: HTMLInputElement | null) => {
    if (!input) return;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.setAttribute('mozdirectory', '');
  };

  const collectDirectoryHandleEntries = async (
    handle: FileSystemDirectoryHandleEntry,
    parentPath = ''
  ): Promise<FolderUploadEntry[]> => {
    const root = parentPath ? `${parentPath}/${handle.name}` : handle.name;
    if (!handle.values) return [];
    const gathered: FolderUploadEntry[] = [];
    for await (const child of handle.values()) {
      if (child.kind === 'file' && child.getFile) {
        const file = await child.getFile();
        gathered.push({ file, relativePath: `${root}/${child.name}` });
      } else if (child.kind === 'directory') {
        const nested = await collectDirectoryHandleEntries(child, root);
        gathered.push(...nested);
      }
    }
    return gathered;
  };

  const pickFolderWithDirectoryApi = async () => {
    const picker = (window as Window & { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandleEntry> }).showDirectoryPicker;
    if (!picker) {
      pickFolder();
      return;
    }
    setIsPreparing(true);
    try {
      const handle = await picker();
      const entries = await collectDirectoryHandleEntries(handle);
      if (!entries.length) {
        setLastError('No files were found in the selected folder.');
        return;
      }
      enqueueFiles(entries, handle.name || 'Selected Folder');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Folder selection cancelled.';
      if (!message.toLowerCase().includes('abort')) {
        setLastError(`${message}. Falling back to file input picker...`);
        pickFolder();
      }
    } finally {
      setIsPreparing(false);
    }
  };

  const pickFolder = () => {
    const input = folderInputRef.current;
    if (!input) return;
    ensureDirectoryAttributes(input);
    if ('showPicker' in HTMLInputElement.prototype && typeof input.showPicker === 'function') {
      input.showPicker();
      return;
    }
    input.click();
  };

  const pickFiles = () => {
    const input = filesInputRef.current;
    if (!input) return;
    if ('showPicker' in HTMLInputElement.prototype && typeof input.showPicker === 'function') {
      input.showPicker();
      return;
    }
    input.click();
  };

  const getFolderNameFromEntries = (entries: FolderUploadEntry[], fallbackFolderName: string) => {
    const firstPath = entries[0]?.relativePath || '';
    const root = firstPath.split('/')[0];
    return root || fallbackFolderName;
  };

  const enqueueFiles = (entries: FolderUploadEntry[], fallbackFolderName = 'Uploaded Folder') => {
    if (!entries.length) return;
    const folderName = getFolderNameFromEntries(entries, fallbackFolderName);
    setFolderLabel(folderName);
    setFileCount(entries.length);
    setLastError(null);
    onFolderStart?.(folderName, docType, entries);
  };

  const mapSelectedFiles = (files: FileList): FolderUploadEntry[] =>
    Array.from(files).map((file) => {
      const webkitRelativePath = (file as unknown as { webkitRelativePath?: string }).webkitRelativePath || '';
      return {
        file,
        relativePath: webkitRelativePath || file.name,
      };
    });

  const handleFolderChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files) return;
    enqueueFiles(mapSelectedFiles(files), 'Selected Folder');
    if (files.length === 1 && !(files[0] as unknown as { webkitRelativePath?: string }).webkitRelativePath) {
      setLastError('Only one file detected. For folder intake, choose a directory-enabled picker or drag a folder.');
    }
    event.target.value = '';
  };

  const handleFilesChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files) return;
    enqueueFiles(mapSelectedFiles(files), 'Selected Files');
    event.target.value = '';
  };

  const readDirectoryEntries = async (entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> => {
    const reader = entry.createReader();
    const collected: FileSystemEntry[] = [];
    while (true) {
      const chunk = await new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
      if (!chunk.length) break;
      collected.push(...chunk);
    }
    return collected;
  };

  const walkEntry = async (entry: FileSystemEntry, parentPath = ''): Promise<FolderUploadEntry[]> => {
    const relativePath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry;
      const file = await new Promise<File>((resolve, reject) => {
        fileEntry.file(resolve, reject);
      });
      return [{ file, relativePath }];
    }
    if (entry.isDirectory) {
      const directoryEntry = entry as FileSystemDirectoryEntry;
      const children = await readDirectoryEntries(directoryEntry);
      const nested = await Promise.all(children.map((child) => walkEntry(child, relativePath)));
      return nested.flat();
    }
    return [];
  };

  const extractDroppedFiles = async (event: React.DragEvent<HTMLDivElement>): Promise<FolderUploadEntry[]> => {
    const items = event.dataTransfer.items;
    if (items && items.length) {
      const entries = Array.from(items)
        .map(
          (item) =>
            (item as DataTransferItem & {
              webkitGetAsEntry?: () => FileSystemEntry | null;
            }).webkitGetAsEntry?.() || null
        )
        .filter((entry): entry is FileSystemEntry => Boolean(entry));
      if (entries.length) {
        const resolved = await Promise.all(entries.map((entry) => walkEntry(entry)));
        const flattened = resolved.flat();
        if (flattened.length) {
          return flattened;
        }
      }
    }

    if (event.dataTransfer.files && event.dataTransfer.files.length) {
      return mapSelectedFiles(event.dataTransfer.files);
    }

    return [];
  };

  return (
    <section className="upload-zone upload-folder">
      <div className="upload-folder__header">
        <div>
          <h3>Upload Folder</h3>
          <p>Drag from Finder or choose a folder/files manually. Pipeline continues automatically after ingestion.</p>
        </div>
      </div>
      <div
        className={`upload-folder__drop-target ${dropActive ? 'active' : ''}`}
        onClick={() => void pickFolderWithDirectoryApi()}
        onDragOver={(event) => {
          event.preventDefault();
          setDropActive(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setDropActive(false);
        }}
        onDrop={async (event) => {
          event.preventDefault();
          setDropActive(false);
          setIsPreparing(true);
          try {
            const files = await extractDroppedFiles(event);
            const dropName =
              (event.dataTransfer.items?.[0] as DataTransferItem & { webkitGetAsEntry?: () => { name?: string } | null })
                ?.webkitGetAsEntry?.()?.name || 'Dropped Folder';
            if (!files.length) {
              setLastError('No files were detected from the drop. Try "Choose Folder".');
              return;
            }
            enqueueFiles(files, dropName);
          } catch (error) {
            setLastError(error instanceof Error ? error.message : 'Unable to process dropped folder.');
          } finally {
            setIsPreparing(false);
          }
        }}
      >
        <input
          ref={folderInputRef}
          type="file"
          multiple
          // @ts-expect-error - non-standard directory upload attributes supported by Chromium/WebKit.
          webkitdirectory=""
          data-testid="folder-upload-input"
          className="upload-folder__input"
          onChange={handleFolderChange}
        />
        <input
          ref={filesInputRef}
          type="file"
          multiple
          className="upload-folder__input"
          onChange={handleFilesChange}
        />
        <div className="upload-folder__actions">
          <button
            type="button"
            className="btn-cinematic upload-folder__picker"
            onClick={(event) => {
              event.stopPropagation();
              void pickFolderWithDirectoryApi();
            }}
            disabled={isPreparing}
          >
            Choose Folder (Finder)
          </button>
          <button
            type="button"
            className="btn-cinematic upload-folder__picker upload-folder__picker--ghost"
            onClick={(event) => {
              event.stopPropagation();
              pickFiles();
            }}
            disabled={isPreparing}
          >
            Choose Files Batch
          </button>
        </div>
        <div className="upload-folder__manual">
          <label htmlFor="folder-upload-fallback" className="upload-folder__manual-label">
            Manual fallback (if Finder picker is blocked)
          </label>
          <input
            id="folder-upload-fallback"
            type="file"
            multiple
            // @ts-expect-error - directory selection attributes are non-standard but supported in Chromium/WebKit.
            webkitdirectory=""
            className="upload-folder__manual-input"
            onChange={handleFolderChange}
          />
        </div>
        <p className="upload-folder__hint">
          {isPreparing
            ? 'Reading dropped files...'
            : 'Drop a folder anywhere in this box, or click to open Finder. Bulk upload runs chunked transfer + automated pipeline.'}
        </p>
        {lastError && <p className="upload-folder__error">{lastError}</p>}
      </div>
      <div className="field-group">
        <label htmlFor="folderDocType">Document Type</label>
        <select
          id="folderDocType"
          className="input-cinematic"
          value={docType}
          onChange={(event) => setDocType(event.target.value as 'my_documents' | 'opposition_documents')}
        >
          <option value="my_documents">My Documents</option>
          <option value="opposition_documents">Opposition Documents</option>
        </select>
      </div>
      {folderLabel && (
        <div className="upload-folder__meta">
          <p className="upload-dropzone__status">
            Selected folder: <span>{folderLabel}</span>
          </p>
          <p>{fileCount} files queued for staged transfer</p>
        </div>
      )}
    </section>
  );
}
