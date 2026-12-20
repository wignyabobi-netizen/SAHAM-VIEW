export type PeriodKey = '1D' | '1W' | '1M' | '1Y';

export interface OhlcvBar {
  /** Epoch milliseconds (UTC) */
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface FundamentalsData {
  peRatio: number | null;
  forwardPE: number | null;
  eps: number | null;
  revenueGrowthPct: number | null;
  netIncome: string | null;
  source: string;
  lastChecked: string | null;
}

export interface NewsData {
  itemCount: number;
  latestPublishedAt: string | null;
}

export type StageStatus =
  | 'PASS'
  | 'FAIL'
  | 'WARNING'
  | 'INSUFFICIENT_DATA'
  | 'PENDING'
  | 'BLOCKED'
  | 'NOT_RUN';

export interface StageResult {
  stage_id: number;
  stage_name: string;
  status: StageStatus;
  reason: string | null;
  checked_at: string;
  screening_as_of: string;
  metrics: Record<string, unknown>;
  evidence: Record<string, unknown>;
  warnings: string[];
  failure_reasons: string[];
  is_hard_gate: boolean;
  duration_ms: number;
}

export interface CandidatePayload {
  symbol: string;
  company_name: string | null;
  prediction_id: string;
  prediction_period: PeriodKey;
  rank: number;
  period_rank: number;
  market_price: number | null;
  buy_price: number;
  sell_price: number;
  lot_buy: number;
  lot_sell: number;
  net_return: number;
  score: number | null;
  risk_reward: number;
  ranking_change: string | null;
  evidence_strength: string;
  candidate_status: string;

  verification_status: 'VERIFIED';
  verification_evidence_id: string;
  verification_timestamp: string;
  validation_method: string;

  data_status: 'END_OF_DAY';
  source: string;
  source_timestamp: string;
  fetch_timestamp: string;

  prediction_timestamp: string;
  reference_price_timestamp: string;
  maturity_timestamp: null;

  ranking_reason: string;
  analysis_summary: string;
  evaluation_outcome: string;

  accuracy: number;
  accuracy_validation_id: string;
  accuracy_method: string;
  accuracy_evaluated_at: string;
  accuracy_horizon: PeriodKey;
  accuracy_sample_size: number;
  successful_sample_count: number;
  failed_sample_count: number;
  dataset_reference: string;
  strategy_version: string;
  evaluation_status: 'VALID';
  horizon_reached: true;
  leakage_free: true;
  no_lookahead_bias: true;
}

export interface UniverseEntry {
  symbol: string;
  name: string;
  marketCap: number | null;
  price: number | null;
  changePct: number | null;
  revenue: number | null;
}
