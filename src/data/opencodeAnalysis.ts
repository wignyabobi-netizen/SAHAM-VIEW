import type {
  CandidateRow,
  OpenCodeAnalysis,
  PeriodRankingsMap,
  PredictionPeriod,
  RawOpenCodeAnalysis,
  SnapshotPayload,
} from '../types/ranking';
import { parsePredictionPeriod } from './normalizers';

export const UNAVAILABLE_ANALYSIS_LABEL = 'Analisis belum tersedia';

const VALID_SYMBOL_REGEX = /^[A-Z0-9][A-Z0-9.-]{0,11}$/;

function getCleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'undefined' || lower === 'nan') return null;
  return trimmed;
}

function getValidIsoTimestamp(value: unknown): string | null {
  const str = getCleanString(value);
  if (!str || str === '—' || str === '-') return null;
  return Number.isFinite(Date.parse(str)) ? str : null;
}

function parseRevision(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

/**
 * Truncates narrative text cleanly to at most maxSentences sentences
 * so table rows stay readable (2-4 sentences). Does not alter wording.
 */
export function limitNarrativeSentences(text: string, maxSentences = 4): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  const sentences = normalized.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [normalized];
  const nonEmpty = sentences.map((s) => s.trim()).filter(Boolean);
  if (nonEmpty.length <= maxSentences) {
    return nonEmpty.join(' ');
  }
  return nonEmpty.slice(0, maxSentences).join(' ');
}

function buildSummaryFromSections(parts: {
  summary: string | null;
  detectionReason: string | null;
  supportingEvidence: string | null;
  riskFactors: string | null;
  conclusion: string | null;
}): string | null {
  if (parts.summary) {
    return limitNarrativeSentences(parts.summary, 4);
  }
  const combined = [
    parts.detectionReason,
    parts.supportingEvidence,
    parts.riskFactors,
    parts.conclusion,
  ]
    .filter((item): item is string => Boolean(item && item.trim()))
    .join(' ');
  if (!combined) return null;
  return limitNarrativeSentences(combined, 4);
}

/**
 * Strictly normalizes an OpenCode narrative payload without inventing any data.
 * Returns null if no actual narrative content is present.
 */
export function normalizeOpenCodeAnalysis(raw: unknown): OpenCodeAnalysis | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as RawOpenCodeAnalysis;

  const rawTicker = getCleanString(record.symbol ?? record.ticker)?.toUpperCase() ?? null;
  const ticker = rawTicker && VALID_SYMBOL_REGEX.test(rawTicker) ? rawTicker : null;
  const predictionId = getCleanString(record.prediction_id);
  const predictionPeriod = parsePredictionPeriod(
    record.prediction_period ?? record.period ?? record.horizon
  );
  const source = getCleanString(record.source)?.toUpperCase() ?? 'OPENCODE';
  const generatedAt = getValidIsoTimestamp(record.generated_at);
  const updatedAt = getValidIsoTimestamp(record.updated_at) ?? generatedAt;
  const revision = parseRevision(record.revision);

  const rawSummary = getCleanString(record.summary);
  const detectionReason = getCleanString(record.detection_reason);
  const supportingEvidence = getCleanString(record.supporting_evidence);
  const riskFactors = getCleanString(record.risk_factors);
  const conclusion = getCleanString(record.conclusion);
  const modelInterpretation = getCleanString(record.model_interpretation);
  const uncertainty = getCleanString(record.uncertainty);

  const facts = Array.isArray(record.facts)
    ? record.facts
        .map((item) => getCleanString(item))
        .filter((item): item is string => item !== null)
    : [];

  const summary = buildSummaryFromSections({
    summary: rawSummary,
    detectionReason,
    supportingEvidence,
    riskFactors,
    conclusion,
  });

  // Never manufacture a narrative when OpenCode provided no actual text
  if (!summary) return null;

  const evidenceSufficient =
    typeof record.evidence_sufficient === 'boolean' ? record.evidence_sufficient : null;

  return {
    predictionId,
    ticker,
    predictionPeriod,
    source,
    generatedAt,
    updatedAt,
    revision,
    summary,
    detectionReason,
    supportingEvidence,
    riskFactors,
    conclusion,
    evidenceSufficient,
    facts,
    modelInterpretation,
    uncertainty,
  };
}

/**
 * Verifies that an OpenCode analysis strictly matches the target candidate's
 * ticker, prediction period, and prediction ID so narratives never cross-mix.
 */
export function doesAnalysisMatchCandidate(
  analysis: OpenCodeAnalysis,
  candidate: Pick<CandidateRow, 'ticker' | 'predictionPeriod' | 'predictionId'>,
  requireIdentityFields = false
): boolean {
  if (analysis.ticker && analysis.ticker !== candidate.ticker) {
    return false;
  }
  if (
    analysis.predictionPeriod &&
    candidate.predictionPeriod &&
    analysis.predictionPeriod !== candidate.predictionPeriod
  ) {
    return false;
  }
  if (candidate.predictionId) {
    if (analysis.predictionId && analysis.predictionId !== candidate.predictionId) {
      return false;
    }
    if (requireIdentityFields && !analysis.predictionId) {
      return false;
    }
  } else if (requireIdentityFields && analysis.predictionId) {
    return false;
  }

  if (requireIdentityFields) {
    if (!analysis.ticker && !analysis.predictionId) {
      return false;
    }
    if (candidate.predictionPeriod && !analysis.predictionPeriod && !analysis.predictionId) {
      return false;
    }
  }

  return true;
}

function getAnalysisTimestampMs(analysis: OpenCodeAnalysis): number | null {
  const ts = analysis.updatedAt ?? analysis.generatedAt;
  if (!ts) return null;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Returns true if the incoming narrative is strictly older than the existing narrative,
 * preventing stale analyses from overwriting newer ones.
 */
export function isIncomingAnalysisStale(
  existing: OpenCodeAnalysis | null,
  incoming: OpenCodeAnalysis
): boolean {
  if (!existing) return false;

  if (
    typeof existing.revision === 'number' &&
    typeof incoming.revision === 'number' &&
    Number.isFinite(existing.revision) &&
    Number.isFinite(incoming.revision)
  ) {
    return incoming.revision < existing.revision;
  }

  const existingTs = getAnalysisTimestampMs(existing);
  const incomingTs = getAnalysisTimestampMs(incoming);
  if (existingTs !== null && incomingTs !== null) {
    return incomingTs < existingTs;
  }

  return false;
}

/**
 * Selects the newer valid narrative without mutating any candidate prediction fields.
 */
export function mergeAnalysisSafe(
  existing: OpenCodeAnalysis | null,
  incoming: OpenCodeAnalysis | null
): OpenCodeAnalysis | null {
  if (!incoming) return existing;
  if (!existing) return incoming;
  if (isIncomingAnalysisStale(existing, incoming)) {
    return existing;
  }
  return incoming;
}

export function extractPayloadAnalyses(payload: SnapshotPayload | null | undefined): OpenCodeAnalysis[] {
  if (!payload || typeof payload !== 'object') return [];
  const results: OpenCodeAnalysis[] = [];

  if (Array.isArray(payload.opencode_analyses)) {
    for (const raw of payload.opencode_analyses) {
      const normalized = normalizeOpenCodeAnalysis(raw);
      if (normalized) results.push(normalized);
    }
  }

  if (
    payload.analyses_by_prediction &&
    typeof payload.analyses_by_prediction === 'object' &&
    !Array.isArray(payload.analyses_by_prediction)
  ) {
    for (const [key, raw] of Object.entries(payload.analyses_by_prediction)) {
      if (!raw || typeof raw !== 'object') continue;
      const withId: RawOpenCodeAnalysis = {
        ...raw,
        prediction_id: raw.prediction_id ?? key,
      };
      const normalized = normalizeOpenCodeAnalysis(withId);
      if (normalized) results.push(normalized);
    }
  }

  return results;
}

/**
 * Applies external OpenCode narratives strictly onto matching candidate rows
 * without ever altering rank, buy/sell price, score, evidence strength, status, or accuracy.
 */
export function applyAnalysesToCandidates(
  rows: CandidateRow[],
  incomingList: OpenCodeAnalysis[]
): CandidateRow[] {
  if (rows.length === 0 || incomingList.length === 0) return rows;

  let anyChanged = false;
  const nextRows = rows.map((row) => {
    let current = row.openCodeAnalysis;
    for (const analysis of incomingList) {
      if (!doesAnalysisMatchCandidate(analysis, row, true)) {
        continue;
      }
      const merged = mergeAnalysisSafe(current, analysis);
      if (merged !== current) {
        current = merged;
      }
    }
    if (current === row.openCodeAnalysis) {
      return row;
    }
    anyChanged = true;
    return {
      ...row,
      openCodeAnalysis: current,
    };
  });

  return anyChanged ? nextRows : rows;
}

export function applyAnalysesToPeriodMap(
  map: PeriodRankingsMap,
  incomingList: OpenCodeAnalysis[]
): PeriodRankingsMap {
  if (incomingList.length === 0) return map;
  const periods: PredictionPeriod[] = ['1D', '1W', '1M', '1Y'];
  let anyChanged = false;
  const next: PeriodRankingsMap = { ...map };

  for (const period of periods) {
    const updated = applyAnalysesToCandidates(map[period], incomingList);
    if (updated !== map[period]) {
      next[period] = updated;
      anyChanged = true;
    }
  }

  return anyChanged ? next : map;
}

export function areAnalysesEqual(
  a: OpenCodeAnalysis | null,
  b: OpenCodeAnalysis | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.predictionId === b.predictionId &&
    a.ticker === b.ticker &&
    a.predictionPeriod === b.predictionPeriod &&
    a.updatedAt === b.updatedAt &&
    a.revision === b.revision &&
    a.summary === b.summary &&
    a.detectionReason === b.detectionReason &&
    a.supportingEvidence === b.supportingEvidence &&
    a.riskFactors === b.riskFactors &&
    a.conclusion === b.conclusion &&
    a.evidenceSufficient === b.evidenceSufficient &&
    a.modelInterpretation === b.modelInterpretation &&
    a.uncertainty === b.uncertainty &&
    a.facts.length === b.facts.length &&
    a.facts.every((fact, idx) => fact === b.facts[idx])
  );
}
