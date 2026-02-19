import React, { useCallback, useRef, useState, type ChangeEvent } from 'react';
import { useDropzone } from 'react-dropzone';
import {
  completeFileUpload,
  completeFolderUpload,
  startFileUpload,
  startFolderUpload,
  uploadFileChunk,
} from '../services/document_api';
import { type FolderUploadEntry } from './FolderUploadZone';

interface DocumentUploadZoneProps {
  caseId: string;
  onUploadSuccess: (response: any) => void;
  onUploadError: (error: any) => void;
  onFolderDetected?: (
    folderName: string,
    docType: 'my_documents' | 'opposition_documents',
    files: FolderUploadEntry[]
  ) => void | Promise<void>;
}

const DocumentUploadZone: React.FC<DocumentUploadZoneProps> = ({
  caseId,
  onUploadSuccess,
  onUploadError,
  onFolderDetected,
}) => {
  const [docType, setDocType] = useState<'my_documents' | 'opposition_documents'>('my_documents');
  const [isUploading, setIsUploading] = useState(false);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ sent: number; total: number } | null>(null);
  const [localHint, setLocalHint] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const handleFolderInputChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    const entries = Array.from(files).map((file) => {
      const withPath = file as File & { webkitRelativePath?: string };
      return {
        file,
        relativePath: withPath.webkitRelativePath || file.name,
      };
    });
    const firstPath = entries[0]?.relativePath || '';
    const folderName = firstPath.includes('/') ? firstPath.split('/')[0] : 'Selected Folder';
    setLocalHint(`Queued ${entries.length} file(s) from ${folderName}. Routing to Folder Intake...`);
    await onFolderDetected?.(folderName, docType, entries);
    event.target.value = '';
  };

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      if (acceptedFiles.length === 0) return;
      const looksLikeFolderDrop =
        acceptedFiles.length > 1 ||
        acceptedFiles.some((file) => {
          const withPath = file as File & { webkitRelativePath?: string };
          return Boolean(withPath.webkitRelativePath);
        });
      if (looksLikeFolderDrop) {
        const folderEntries = acceptedFiles.map((file) => {
          const withPath = file as File & { webkitRelativePath?: string };
          return {
            file,
            relativePath: withPath.webkitRelativePath || file.name,
          };
        });
        const firstPath = folderEntries[0]?.relativePath || '';
        const folderName = firstPath.includes('/') ? firstPath.split('/')[0] : 'Dropped Folder';
        setLocalHint('Detected folder/multi-file drop. Routing to Folder Intake automatically...');
        await onFolderDetected?.(folderName, docType, folderEntries);
        return;
      }

      setIsUploading(true);
      setLocalHint(null);
      const file = acceptedFiles[0];
      setActiveFileName(file.name);
      setUploadProgress(null);

      try {
        const folderSession = await startFolderUpload(`single-${file.name}`, docType, caseId);
        const fileSession = await startFileUpload(folderSession.folder_id, file.name, file.size);

        const chunkSize = fileSession.chunk_size || folderSession.chunk_size;
        const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
        setUploadProgress({ sent: 0, total: totalChunks });
        let offset = 0;
        let chunkIndex = 0;
        while (offset < file.size) {
          const slice = file.slice(offset, offset + chunkSize);
          await uploadFileChunk(fileSession.upload_id, chunkIndex, slice);
          offset += chunkSize;
          chunkIndex += 1;
          setUploadProgress({ sent: chunkIndex, total: totalChunks });
        }

        await completeFileUpload(fileSession.upload_id);
        const ingestion = await completeFolderUpload(folderSession.folder_id);

        onUploadSuccess({
          message: 'File uploaded via chunked transport and queued for ingestion.',
          data: {
            job_id: ingestion.job_id,
            doc_id: fileSession.upload_id,
            version: '1',
            case_id: folderSession.case_id,
            doc_type: docType,
            file_name: file.name,
            ingestion_status: ingestion.status,
            pipeline_result: [],
          },
        });
      } catch (error) {
        onUploadError(error);
      } finally {
        setIsUploading(false);
        setUploadProgress(null);
      }
    },
    [caseId, docType, onUploadSuccess, onUploadError]
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    multiple: true,
    noClick: false,
    noKeyboard: false,
    disabled: isUploading,
  });

  return (
    <section className="upload-zone upload-dropzone">
      <header className="upload-folder__header">
        <div>
          <h3>Single File Intake</h3>
          <p>Upload one evidence file for immediate ingestion and pipeline kickoff.</p>
        </div>
      </header>
      <div {...getRootProps()} className={`upload-dropzone__target ${isDragActive ? 'active' : ''}`}>
        <input {...getInputProps()} />
        <p className="upload-dropzone__title">
          {isDragActive ? 'Drop file to begin transfer' : 'Drag and drop a file here or click this area'}
        </p>
        <p className="upload-dropzone__copy">
          Single-file intake with chunked transfer. If you drop a folder here, we auto-route it to Folder Intake.
        </p>
        <button
          type="button"
          className="btn-cinematic upload-dropzone__cta"
          disabled={isUploading}
          onClick={(event) => {
            event.stopPropagation();
            open();
          }}
        >
          {isUploading ? 'Uploading...' : 'Choose File'}
        </button>
        <button
          type="button"
          className="btn-cinematic upload-dropzone__cta upload-folder__picker--ghost"
          disabled={isUploading}
          onClick={(event) => {
            event.stopPropagation();
            folderInputRef.current?.click();
          }}
        >
          Choose Folder Instead
        </button>
        <input
          ref={folderInputRef}
          type="file"
          multiple
          // @ts-expect-error - webkitdirectory is non-standard but required for Finder folder selection.
          webkitdirectory=""
          className="upload-folder__input"
          onChange={(event) => {
            void handleFolderInputChange(event);
          }}
        />
        {activeFileName && (
          <p className="upload-dropzone__status">
            Current file: <span>{activeFileName}</span>
          </p>
        )}
        {uploadProgress && (
          <p className="upload-dropzone__status">
            Chunks uploaded: <span>{uploadProgress.sent}/{uploadProgress.total}</span>
          </p>
        )}
        {localHint && <p className="upload-dropzone__status">{localHint}</p>}
      </div>

      <div className="upload-dropzone__meta">
        <label htmlFor="docType">Document Type</label>
        <select
          id="docType"
          name="docType"
          className="input-cinematic"
          value={docType}
          onChange={(e) => setDocType(e.target.value as 'my_documents' | 'opposition_documents')}
          disabled={isUploading}
        >
          <option value="my_documents">My Documents</option>
          <option value="opposition_documents">Opposition Documents</option>
        </select>
      </div>
    </section>
  );
};

export default DocumentUploadZone;
