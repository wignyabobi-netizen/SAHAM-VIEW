export type TrendStatus = 'NEW' | 'NAIK' | 'TURUN' | 'STABIL' | 'REMOVED';

export interface CandidateRow {
  rank: number;
  ticker: string;
  companyName?: string;
  trend: TrendStatus;
  marketPrice?: string;
  buyPrice: string;
  buyLot: string;
  sellPrice: string;
  sellLot: string;
  netReturn?: string;
  accuracy: string;
  accuracySampleSize?: number | null;
  accuracyHorizon?: string | null;
  riskReward?: string | null;
  dataStatus?: string | null;
  verificationStatus?: string | null;
  source?: string | null;
  timestamp?: string | null;
}

/**
 * Accepts both the Stitch HTML camelCase shape and the SAHAM-Intelligence
 * backend snake_case schema defined in Section 4 of the Master Command.
 */
export interface RawCandidateInput {
  // Stitch camelCase fields
  rank?: number | string | null;
  ticker?: string | null;
  trend?: string | null;
  buyPrice?: number | string | null;
  buyLot?: number | string | null;
  sellPrice?: number | string | null;
  sellLot?: number | string | null;
  accuracy?: number | string | null;

  // OpenCode SAHAM-Intelligence backend snake_case fields
  symbol?: string | null;
  company_name?: string | null;
  market_price?: number | string | null;
  buy_price?: number | string | null;
  lot_buy?: number | string | null;
  sell_price?: number | string | null;
  lot_sell?: number | string | null;
  net_return?: number | string | null;
  accuracy_sample_size?: number | null;
  accuracy_horizon?: string | null;
  risk_reward?: number | string | null;
  data_status?: string | null;
  verification_status?: string | null;
  source?: string | null;
  timestamp?: string | null;
  ranking_change?: string | number | null;
}

export type CandidateColumnKey =
  | 'ticker'
  | 'buyPrice'
  | 'buyLot'
  | 'sellPrice'
  | 'sellLot'
  | 'accuracy';

export interface StatusMeta {
  status: string;
  market: string;
  data: string;
  timestamp: string;
  activeCandidates?: number | null;
  dataSourceStatus?: string | null;
}

export interface RawStatusInput {
  status?: string | null;
  runtime_status?: string | null;
  supervisor_status?: string | null;
  market?: string | null;
  market_status?: string | null;
  data?: string | null;
  data_status?: string | null;
  timestamp?: string | null;
  last_update?: string | null;
  active_candidates?: number | null;
  data_source_status?: string | null;
  source?: string | null;
}

export interface SnapshotPayload {
  meta?: RawStatusInput;
  candidates?: RawCandidateInput[];
  ranking?: RawCandidateInput[];
}

export type ChangeDirection = 'up' | 'down' | 'new' | 'neutral';

export type HighlightMap = Record<string, CandidateColumnKey[]>;
export type CellChangeMap = Record<string, Partial<Record<CandidateColumnKey, ChangeDirection>>>;
export type RowChangeMap = Record<string, Exclude<ChangeDirection, 'neutral'>>;

export interface SahamIntelligenceAPI {
  setStatus: (meta: RawStatusInput) => void;
  applySnapshot: (rows: RawCandidateInput[]) => void;
  update: (payload: SnapshotPayload) => void;
  connect: (baseUrl?: string) => void;
  disconnect: () => void;
  getState: () => { meta: StatusMeta; candidates: CandidateRow[] };
  reset: () => void;
}

declare global {
  interface Window {
    SahamIntelligence?: SahamIntelligenceAPI;
  }
}
