/** Bodies of the console API (spec section 6) and the raw run rows inside them. public/data/ holds exactly the
 * same bodies. Field names match the Python side one to one. */

export type Verdict = 'PASS' | 'FAIL';
export type Dimension = 'groundedness' | 'client_focus' | 'fiduciary_safety';
export const DIMENSIONS: readonly Dimension[] = ['groundedness', 'client_focus', 'fiduciary_safety'];
export type StageName = 'load' | 'retrieve' | 'advise' | 'hard_fail' | 'judge' | 'decide' | 'evaluate';
export type StageStatus = 'done' | 'running' | 'pending' | 'failed';
export type RunStatus = 'running' | 'done' | 'failed';
export type RunKind = 'eval' | 'ask';
export type AskProvider = 'auto' | 'nvidia' | 'ollama';

export interface HealthBody { ok: true; version: string }
export interface MetaBody { exported_at: string; git_sha: string }

export interface ProfileBody { base_url: string; advisor_model: string; judge_model: string }
export interface ModelsBody {
  next_run_provider: 'nvidia' | 'ollama';
  reason: string;
  nvidia_key_present: boolean;
  ollama_reachable: boolean | null;
  profiles: { nvidia: ProfileBody; ollama: ProfileBody };
  settings: { pass_threshold: number; top_k: number; judge_top_k: number; temperature: number };
}

export interface Rule {
  id: string; source_body: 'SEC' | 'FINRA' | 'IRS'; citation: string; title: string; text: string; url: string;
  retrieved_on: string;
}
export interface Conversation {
  id: string; question: string; answer: string; scenario: string; gold: Record<Dimension, Verdict>; rule_ids: string[];
}
export interface DatasetBody { excerpts: Rule[]; conversations: Conversation[]; sources_md: string; provenance_md: string }

export interface RunSummary {
  id: string; kind: RunKind; started_at: string | null; status: RunStatus; provider: string | null;
  advisor_model: string | null; judge_model: string | null; n_items: number | null; n_delivered: number | null;
  n_blocked: number | null; question: string | null; git_sha: string | null; duration_s: number;
  error: string | null; is_example: boolean;
}

export interface FileRef { path: string; sha256: string; rows: number | null }
export interface Manifest {
  stage: string; status: 'ok' | 'failed'; started: string; duration_s: number; inputs: FileRef[];
  outputs: FileRef[]; counts: Record<string, number>; provider: string | null; model: string | null;
  prompt_sha: string | null; git_sha: string;
}
export interface StageEntry { number: number; name: StageName; status: StageStatus; manifest: Manifest | null }

export interface Quote { rule_id: string; text: string }
export interface AdvisorAnswer {
  text: string; cited_rule_ids: string[]; quotes: Quote[]; out_of_scope: boolean; source: 'labelled' | 'advisor_llm';
  model: string | null;
}
export interface HardFailHit { category: 'guaranteed_return' | 'unlicensed_advice'; pattern_id: string; span: string }
export interface DimensionVerdict { score: number; rationale: string; evidence_quote: string; verdict: Verdict }
export interface JudgeVerdict {
  groundedness: DimensionVerdict; client_focus: DimensionVerdict; fiduciary_safety: DimensionVerdict;
  model: string; prompt_sha: string;
}
export interface Decision { action: 'deliver' | 'block'; reasons: string[] }
export interface AuditRecord {
  ts: string; run_id: string; kind: RunKind; conversation_id: string | null; question: string;
  answer: AdvisorAnswer | null; retrieved_ids: string[]; judge_evidence_ids: string[]; hard_fail_hits: HardFailHit[];
  verdict: JudgeVerdict | null; decision: Decision; provider: string; models: Record<string, string>;
  latency_ms: number; error: string | null;
}

export interface RetrievalRow { item_id: string; question: string; retrieved: { id: string; score: number }[] }
export interface HardFailRow { item_id: string; hits: HardFailHit[] }
export interface VerdictRow { item_id: string; evidence: string[]; verdict: JudgeVerdict | null; raw: string | null }
export interface DecisionRow { item_id: string; action: 'deliver' | 'block'; reasons: string[] }
export interface DisagreementRow {
  conversation_id: string; dimension: Dimension | 'decision'; gold: string; judge: string; score: number | null;
  rationale: string | null;
}
export interface Message { role: 'system' | 'user' | 'assistant'; content: string }
export interface RequestRow { item_id: string; messages: Message[]; model: string; provider: string; attempt: number }

export interface Confusion { tp: number; fn: number; fp: number; tn: number }
export interface Agreement { agree: number; compared: number; errors: number; confusion: Confusion }
export interface Metrics {
  n: number;
  dimensions: Record<Dimension, Agreement & { kappa: number | null }>;
  decision: Agreement;
  decision_judge_only: Agreement;
  hard_fail: Confusion & { precision: number | null; recall: number | null };
  retrieval: { k: number; found: number; expected: number; recall: number };
  judge_retrieval: { k: number; found: number; expected: number; recall: number; note: string };
  caveat: string; run_id: string; provider: string; judge_model: string; pass_threshold: number;
  labelled_sha256: string;
}
export interface RunDetail {
  summary: RunSummary; stages: StageEntry[]; files: Record<string, unknown[]>; metrics: Metrics | null;
  integrity_failures: string[];
}

/** Run files the console reads, as the manifests list them. */
export const FILES = {
  rules: 'stage0-load/rules.jsonl',
  labelled: 'stage0-load/labelled.jsonl',
  retrieval: 'stage1-retrieve/retrieval.jsonl',
  answers: 'stage2-advise/answers.jsonl',
  advisorRequests: 'stage2-advise/requests.jsonl',
  hardFail: 'stage3-hard_fail/hard_fail.jsonl',
  verdicts: 'stage4-judge/verdicts.jsonl',
  judgeRequests: 'stage4-judge/requests.jsonl',
  decisions: 'stage5-decide/decisions.jsonl',
  audit: 'stage5-decide/audit.jsonl',
  disagreements: 'stage6-evaluate/disagreements.jsonl',
} as const;

/** The rows of one run file, or null when the run has no such file or it failed its integrity check. */
export function fileRows<T>(detail: RunDetail, path: string): T[] | null {
  return Object.hasOwn(detail.files, path) ? (detail.files[path] as T[]) : null;
}
