export type TrendStatus = 'NEW' | 'NAIK' | 'TURUN' | 'STABIL' | 'REMOVED';

export type SupervisorStatus =
  | 'RUNNING'
  | 'STOPPED'
  | 'STANDBY'
  | 'PAUSED'
  | 'UNKNOWN';

export type StreamConnectionStatus =
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'DISCONNECTED'
  | 'OFFLINE';

export type MarketStatus = 'OPEN' | 'CLOSED' | 'PRE_OPEN' | 'PRE_CLOSE' | 'SUSPENDED' | 'UNKNOWN';

export type CanonicalDataStatus =
  | 'LIVE_VERIFIED'
  | 'DELAYED'
  | 'END_OF_DAY'
  | 'HISTORICAL'
  | 'STALE'
  | 'INVALID'
  | 'UNAVAILABLE'
  | 'UNKNOWN';

export type DataSourceMode = 'LIVE_API' | 'STATIC_EXPORT' | 'UNAVAILABLE' | 'STALE';

export type EndpointHealth = 'OK' | 'ERROR' | 'UNREACHABLE' | 'IDLE';

export interface EndpointStatusMap {
  ranking: EndpointHealth;
  system: EndpointHealth;
  market: EndpointHealth;
  health: EndpointHealth;
}

export interface VerificationEvidence {
  verificationStatus: string;
  verificationEvidenceId: string;
  verificationTimestamp: string;
  validationMethod: string;
}

export interface AccuracyEvidence {
  accuracyValidationId: string | null;
  accuracyMethod: string | null;
  accuracyEvaluatedAt: string | null;
  accuracyHorizon: string | null;
  accuracySampleSize: number | null;
  successfulSampleCount: number | null;
  failedSampleCount: number | null;
  datasetReference: string | null;
  strategyVersion: string | null;
  evaluationStatus: string | null;
  horizonReached: boolean | null;
  leakageFree: boolean | null;
}

/**
 * Raw candidate payload accepted from SAHAM-Intelligence backend.
 * Canonical backend format uses snake_case fields.
 */
export interface RawCandidateInput {
  // Canonical backend snake_case fields
  symbol?: string | null;
  company_name?: string | null;
  rank?: number | string | null;
  market_price?: number | null;
  buy_price?: number | string | null;
  lot_buy?: number | string | null;
  sell_price?: number | string | null;
  lot_sell?: number | string | null;
  net_return?: number | string | null;
  score?: number | string | null;
  risk_reward?: number | string | null;
  data_status?: string | null;
  verification_status?: string | null;
  verification_evidence_id?: string | null;
  verification_timestamp?: string | null;
  validation_method?: string | null;
  source?: string | null;
  source_timestamp?: string | null;
  fetch_timestamp?: string | null;
  timestamp?: string | null;
  ranking_change?: string | number | null;
  ranking_reason?: string | null;
  analysis_summary?: string | null;

  // Accuracy evidence fields (all required before displaying any percentage)
  accuracy?: number | string | null;
  accuracy_validation_id?: string | null;
  accuracy_method?: string | null;
  accuracy_evaluated_at?: string | null;
  accuracy_horizon?: string | null;
  accuracy_sample_size?: number | null;
  successful_sample_count?: number | null;
  failed_sample_count?: number | null;
  dataset_reference?: string | null;
  strategy_version?: string | null;
  evaluation_status?: string | null;
  horizon_reached?: boolean | null;
  leakage_free?: boolean | null;
  no_lookahead_bias?: boolean | null;

  // Legacy camelCase compatibility aliases (still subject to strict validation)
  ticker?: string | null;
  trend?: string | null;
  buyPrice?: number | string | null;
  buyLot?: number | string | null;
  sellPrice?: number | string | null;
  sellLot?: number | string | null;
  reason?: string | null;
  description?: string | null;
  summary?: string | null;
  catalyst?: string | null;
  notes?: string | null;
}

export interface RawStatusMeta {
  supervisor_status?: string | null;
  runtime_status?: string | null;
  status?: string | null;
  market_status?: string | null;
  market?: string | null;
  data_status?: string | null;
  data?: string | null;
  ranking_updated_at?: string | null;
  source_timestamp?: string | null;
  fetch_timestamp?: string | null;
  last_update?: string | null;
  timestamp?: string | null;
  active_candidates?: number | null;
  data_source_status?: string | null;
  source?: string | null;
  revision?: number | string | null;
  ranking_revision?: number | string | null;
}

export interface RawExportMeta {
  mode?: string | null;
  status?: string | null;
  exported_at?: string | null;
  note?: string | null;
}

export interface ExportMeta {
  mode: string | null;
  status: string | null;
  exportedAt: string | null;
  note: string | null;
}

export interface CanonicalRankingResponse {
  ranking: RawCandidateInput[];
  meta?: RawStatusMeta;
  export?: RawExportMeta | null;
  revision?: number | string | null;
}

export interface SnapshotPayload {
  ranking?: RawCandidateInput[];
  /** Legacy compatibility aliases */
  rankings?: RawCandidateInput[];
  candidates?: RawCandidateInput[];
  items?: RawCandidateInput[];
  data?: RawCandidateInput[];
  meta?: RawStatusMeta;
  export?: RawExportMeta | null;
  revision?: number | string | null;
}

export interface CandidateRow {
  rank: number;
  ticker: string;
  companyName?: string;
  trend: TrendStatus;
  marketPrice: string;
  buyPrice: string;
  buyLot: string;
  sellPrice: string;
  sellLot: string;
  netReturn?: string;
  accuracy: string;
  accuracyMeasured: boolean;
  accuracyEvidence: AccuracyEvidence;
  riskReward?: string | null;
  dataStatus: CanonicalDataStatus;
  verificationStatus: string;
  verificationEvidence: VerificationEvidence;
  source: string;
  sourceTimestamp: string;
  fetchTimestamp: string | null;
  reason: string | null;
}

export interface NormalizationResult {
  rows: CandidateRow[];
  totalReceived: number;
  verifiedCount: number;
  rejectedCount: number;
}

export interface StatusMeta {
  supervisorStatus: SupervisorStatus;
  streamConnectionStatus: StreamConnectionStatus;
  marketStatus: MarketStatus;
  dataStatus: CanonicalDataStatus;
  dataSourceMode: DataSourceMode;
  rankingUpdatedAt: string;
  sourceTimestamp: string;
  backendActiveCandidates: number | null;
  dataSourceStatus: string | null;
  exportMeta: ExportMeta | null;
  lastError: string | null;
  endpointStatus: EndpointStatusMap;
  revision: number | null;
}

export type CandidateColumnKey =
  | 'ticker'
  | 'buyPrice'
  | 'buyLot'
  | 'sellPrice'
  | 'sellLot'
  | 'accuracy';

export type ChangeDirection = 'up' | 'down' | 'new' | 'neutral';

export type CellChangeMap = Record<string, Partial<Record<CandidateColumnKey, ChangeDirection>>>;
export type RowChangeMap = Record<string, Exclude<ChangeDirection, 'neutral'>>;

export interface SahamIntelligenceAPI {
  setStatus: (meta: RawStatusMeta) => void;
  applySnapshot: (rows: RawCandidateInput[]) => void;
  update: (payload: SnapshotPayload) => void;
  connect: (baseUrl?: string) => void;
  disconnect: () => void;
  getState: () => {
    meta: StatusMeta;
    candidates: CandidateRow[];
    stats: {
      totalReceived: number;
      verifiedCount: number;
      rejectedCount: number;
    };
  };
  reset: () => void;
}

declare global {
  interface Window {
    SahamIntelligence?: SahamIntelligenceAPI;
  }
}
