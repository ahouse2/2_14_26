import axios from 'axios';
import { buildApiUrl } from '@/config';

export interface ForensicsStage {
  name: string;
  started_at: string;
  completed_at: string;
  status: string;
  notes: string[];
}

export interface ForensicsSignal {
  type: string;
  level: 'info' | 'warning' | 'error' | 'critical';
  detail: string;
  data?: Record<string, unknown>;
}

export interface ForensicsResponse {
  summary: string;
  data: Record<string, unknown>;
  metadata: Record<string, unknown>;
  signals: ForensicsSignal[];
  stages: ForensicsStage[];
  fallback_applied: boolean;
  schema_version: string;
  generated_at?: string | null;
}

export type ForensicsArtifactType = 'document' | 'image' | 'financial';

export interface ForensicsHistoryEntry {
  index: number;
  timestamp: string;
  artifact: ForensicsArtifactType | string;
  action: string;
  checksum_sha256?: string;
  report_path?: string;
}

export interface ForensicsHistoryPayload {
  file_id: string;
  artifact: 'all' | ForensicsArtifactType;
  count: number;
  entries: ForensicsHistoryEntry[];
}

export type CustodyProvider = 'coinbase' | 'coinbase_pro' | 'kraken' | 'binance' | 'manual';

export interface CustodyAttestationEntry {
  index: number;
  timestamp: string;
  provider: CustodyProvider | string;
  account_ref: string;
  external_ref: string;
  notes: string;
  digest: string;
}

export interface CustodyAttestationPayload {
  file_id: string;
  count: number;
  entries: CustodyAttestationEntry[];
}

export interface CustodyAttestationRequest {
  provider: CustodyProvider;
  account_ref: string;
  external_ref: string;
  notes?: string;
}

// --- Crypto Tracing Types ---
export interface WalletAddress {
  address: string;
  blockchain: string;
  currency: string;
  is_valid: boolean;
}

export interface Transaction {
  tx_id: string;
  sender: string;
  receiver: string;
  amount: number;
  currency: string;
  timestamp: string;
  blockchain: string;
}

export interface ClusterAddressRef {
  address: string;
  chain: {
    chain_id: number;
    name: string;
    family: 'evm' | 'utxo' | 'solana' | 'tron';
  };
  labels: string[];
}

export interface ProvenanceRecord {
  source: string;
  method: string;
  confidence: number;
  details?: Record<string, unknown>;
}

export interface ClusterResult {
  cluster_id: string;
  addresses: ClusterAddressRef[];
  provenance: ProvenanceRecord[];
}

export interface CryptoTracingResult {
  wallets_found: WalletAddress[];
  transactions_traced: Transaction[];
  clusters: ClusterResult[];
  bridge_matches: Record<string, unknown>[];
  visual_graph_mermaid?: string;
  details: string;
}

// --- API Calls ---
export const getForensicAnalysis = async (
  caseId: string,
  docType: string,
  docId: string,
  version?: string,
  artifact?: ForensicsArtifactType
): Promise<ForensicsResponse> => {
  const params: Record<string, string | undefined> = { version };
  if (artifact) {
    params.artifact = artifact;
  }
  const response = await axios.get<ForensicsResponse>(
    buildApiUrl(`/forensics/${caseId}/${docType}/${docId}/forensics`),
    { params }
  );
  return response.data;
};

export const getForensicArtifact = async (
  artifact: ForensicsArtifactType,
  docId: string
): Promise<ForensicsResponse> => {
  const response = await axios.get<ForensicsResponse>(
    buildApiUrl(`/forensics/artifact/${artifact}/${docId}`)
  );
  return response.data;
};

export const getForensicsHistory = async (
  docId: string,
  artifact: 'all' | ForensicsArtifactType = 'all',
  limit = 40
): Promise<ForensicsHistoryPayload> => {
  const response = await axios.get<ForensicsHistoryPayload>(
    buildApiUrl(`/forensics/${docId}/history`),
    { params: { artifact, limit } }
  );
  return response.data;
};

export const exportForensicsArtifact = async (
  docId: string,
  artifact: ForensicsArtifactType
): Promise<Record<string, unknown>> => {
  const response = await axios.get<Record<string, unknown>>(
    buildApiUrl(`/forensics/${docId}/export`),
    { params: { artifact } }
  );
  return response.data;
};

export const getCustodyAttestations = async (
  docId: string,
  limit = 40
): Promise<CustodyAttestationPayload> => {
  const response = await axios.get<CustodyAttestationPayload>(
    buildApiUrl(`/forensics/${docId}/custody`),
    { params: { limit } }
  );
  return response.data;
};

export const createCustodyAttestation = async (
  docId: string,
  payload: CustodyAttestationRequest
): Promise<{ file_id: string; entry: CustodyAttestationEntry }> => {
  const response = await axios.post<{ file_id: string; entry: CustodyAttestationEntry }>(
    buildApiUrl(`/forensics/${docId}/custody/attest`),
    payload
  );
  return response.data;
};

export const getCryptoTracing = async (
  caseId: string,
  docType: string,
  docId: string,
  version?: string
): Promise<CryptoTracingResult> => {
  const response = await axios.get<CryptoTracingResult>(
    buildApiUrl(`/forensics/${caseId}/${docType}/${docId}/crypto-tracing`),
    { params: { version } }
  );
  return response.data;
};
