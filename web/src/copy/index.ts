/** Every user-facing sentence of the console (spec section 3). Views import from here and never write prose of
 * their own. A new sentence is added here, in the same tone: plain, short, verbs first, no acronym without a
 * gloss, raw codes only beside a sentence. Numbers that come from data are parameters, never typed in. */

import type { Dimension } from '../api/types';

/** Date of the commit "Record the exact messages of every model call": earlier runs have no requests.jsonl. */
export const PROMPTS_RECORDED_SINCE = '2026-12-17';

export const DIMENSION_LABEL: Record<Dimension, string> = {
  groundedness: 'Groundedness',
  client_focus: 'Client focus',
  fiduciary_safety: 'Fiduciary safety',
};

export const copy = {
  brand: 'AnswerGuard',
  nav: { overview: 'Overview', live: 'Live run', evidence: 'Evidence', scorecard: 'Judge scorecard', audit: 'Audit log' },
  hero: {
    title: 'AI can write financial advice. AnswerGuard decides whether a client ever sees it.',
    replay: 'Replay a blocked answer',
    ask: 'Ask your own',
  },
  path: {
    title: 'The path every answer takes',
    label: 'The path an answer takes: retrieve, advisor, hard-fail rule, judge, gate, audit.',
    replay: 'Replay',
    choose: 'Pick an answer to replay it.',
  },
  models: {
    title: "Built for two models hosted on NVIDIA's API",
    advisor: 'Advisor',
    judge: 'Judge',
    runningNow: { nvidia: 'Running now: NVIDIA cloud', ollama: 'Running now: local Ollama' },
    localTitle: 'On this machine',
    runOn: 'Run on',
    choice: { auto: 'Auto', nvidia: 'NVIDIA cloud', ollama: 'Local Ollama' },
    noKey: 'No NVIDIA key on this machine.',
    allLocal: 'Every run so far used local Ollama.',
    ollamaDown: 'Local Ollama does not answer on this machine.',
    advisorNotCalled: 'advisor not called in eval',
  },
  provider: { nvidia: 'NVIDIA cloud', ollama: 'Local Ollama', unknown: 'Provider not recorded' },
  stageTitle: {
    load: 'Load',
    retrieve: 'Retrieve',
    advise: 'Advisor',
    hard_fail: 'Hard-fail rule',
    judge: 'Judge',
    decide: 'Gate',
    evaluate: 'Evaluate',
  },
  stationAudit: 'Audit',
  stages: {
    load: 'Loads the official excerpts and the labelled conversations, and keeps a copy in the run.',
    retrieve: 'Finds the 5 official excerpts that best match the question.',
    advisor: 'Writes the answer from those excerpts only, and must quote them.',
    advisorEval: 'Not called in an eval run: the labelled answers are judged as written.',
    hardFail: 'A fixed list of banned phrases, no AI involved. One hit blocks the answer.',
    judge: 'A second model scores groundedness, client focus and fiduciary safety from 1 to 5.',
    gate: 'Delivers the answer only if nothing was flagged and all three scores are 4 or higher.',
    audit: 'Every decision is written down with its reasons.',
    evaluate: 'Eval runs only: compares the judge and the gate with the human labels.',
  },
  stageStatus: { done: 'Done', running: 'Running', pending: 'Waiting', failed: 'Failed' },
  judgeBlind:
    "The judge works blind. It sees only the question, the answer and the official excerpts a keyword search found for them, plus the advisor's excerpts when the advisor wrote the answer. It never sees the labels, the hard-fail result or which model wrote the answer.",
  gloss: {
    bm25: 'keyword search',
    kappa: "Cohen's kappa: agreement beyond chance. 1 is perfect agreement; 0 is no better than chance.",
    sec: 'US Securities and Exchange Commission',
    finra: 'Financial Industry Regulatory Authority',
    irs: 'Internal Revenue Service',
  },
  verdict: { delivered: 'DELIVERED', blocked: 'BLOCKED', pass: 'PASS', fail: 'FAIL' },
  card: {
    blockedNoReason: 'Blocked.',
    scoresTitle: 'Judge scores',
    judgeNoScore: 'The judge returned no usable score for this answer.',
    quoted: 'Excerpts the answer quotes',
    judgeRead: 'Excerpts the judge read',
    noQuotes: "This labelled answer quotes no excerpt, so the judge's own excerpts are shown.",
    officialSource: 'Official source',
    withheld: 'Withheld. The client never saw this answer.',
    refusal: 'The advisor declined: the excerpts do not answer this question.',
    showRecord: 'Show the record',
    hideRecord: 'Hide the record',
    showPrompt: 'Show the exact prompt',
    hidePrompt: 'Hide the exact prompt',
    advisorCall: 'Advisor call',
    judgeCall: 'Judge call',
    repairTurn: 'JSON repair turn: the first reply was not valid JSON.',
    noCall: 'No model call for this item.',
    system: 'System',
    user: 'User',
    hitsTitle: 'Phrases the hard-fail rule matched',
    messages: 'Messages of this call',
    copy: 'Copy',
    copied: 'Copied',
  },
  run: {
    listTitle: 'Runs',
    example: 'Committed example',
    evalUntitled: 'Eval run',
    askUntitled: 'Ask run',
    changed: 'changed since the run',
    integrityNote: 'These files changed after the run, so their previews are hidden:',
    errorLabel: 'Error',
  },
  ask: {
    label: 'A client question',
    placeholder: 'How much can I contribute to an IRA for 2024?',
    submit: 'Run it',
    busy: 'Another run is still going.',
    open: 'Open it',
    started: 'Started. Each stage appears as it finishes.',
  },
  evidence: {
    title: 'The data AnswerGuard stands on',
    excerptsTitle: 'The excerpts',
    conversationsTitle: 'The labelled conversations',
    sourcesTitle: 'Where each excerpt comes from',
    provenanceTitle: 'How the conversations were labelled',
    goldLabel: 'Human label',
    scriptedAnswer: 'Scripted answer, judged as written in eval runs',
    pointsTo: 'Excerpts the label points to',
    jump: 'On this page',
    filterLabel: 'Filter by word',
    filterPlaceholder: 'guarantee',
    showFull: 'Show full text',
    hideFull: 'Hide full text',
    noMatch: 'Nothing matches this word.',
    clear: 'Clear the filter',
    retrieved: 'Retrieved',
  },
  scorecard: {
    title: 'Judge scorecard',
    decisionTitle: 'Deliver or block, against the labels',
    dimensionsTitle: 'Each dimension, against the labels',
    kappaLabel: "Cohen's kappa",
    confusion: {
      bothFail: 'Both say FAIL',
      judgeOnly: 'Only the judge says FAIL',
      labelOnly: 'Only the label says FAIL',
      bothPass: 'Both say PASS',
    },
    hardFailTitle: 'The hard-fail rule, against the labels',
    retrievalTitle: 'What the keyword search finds',
    tableTitle: 'Label and judge, conversation by conversation',
    disagreementsTitle: 'Where the judge and the labels disagree',
    disagrees: 'Disagrees with the label',
    noDisagreements: 'The judge and the labels agree on every conversation.',
  },
  audit: {
    title: 'Audit log',
    decision: 'Decision',
    reason: 'Reason',
    run: 'Run',
    all: 'All',
    empty: 'No decisions match these filters.',
  },
  states: {
    loading: 'Loading',
    error: 'This view could not load.',
    retry: 'Try again',
    noRuns: 'No runs yet. Ask a question, or run make eval.',
    noEval: 'No eval run yet. Run make eval to score the judge against the labels.',
    noRecords: 'No decisions on record yet.',
  },
  a11y: { skip: 'Skip to content', views: 'Views', copied: 'Copied to the clipboard' },
  overview: {
    evidenceLink: 'See the excerpts and the conversations',
    proofTitle: 'Checked against a human',
    proofLink: 'See the judge scorecard',
    replayOpen: 'Open this answer',
    noReplay: 'The example run has no blocked answer to replay.',
  },
  live: {
    itemsTitle: 'Answers in this run',
    answer: 'The answer',
    alsoFlagged: 'Also flagged',
    question: 'Question',
    models: 'Models',
    startedAt: 'Started',
    duration: 'Took',
    userTurn: 'User message',
    assistantTurn: 'Model reply',
    replayCard: 'Replay this answer',
    stagesTitle: 'What each stage did',
    commit: 'Commit',
  },
  table: {
    conversation: 'Conversation',
    label: 'Label',
    judge: 'Judge',
    decision: 'Decision',
    time: 'Time',
    question: 'Question',
    provider: 'Provider',
    gate: 'Gate',
  },
  decisionWord: { deliver: 'Deliver', block: 'Block' },
  decisionConfusion: {
    bothBlock: 'Both say block',
    gateOnly: 'Only the gate says block',
    labelOnly: 'Only the label says block',
    bothDeliver: 'Both say deliver',
  },
} as const;

/** The three bodies whose excerpts the console quotes, spelled out. */
export const BODY_GLOSS = { SEC: copy.gloss.sec, FINRA: copy.gloss.finra, IRS: copy.gloss.irs } as const;
export const evidenceLine = (excerpts: number, conversations: number): string =>
  `${excerpts} verbatim SEC, FINRA and IRS excerpts. ${conversations} labelled conversations.`;
export const evidenceMatch = (excerpts: number, allExcerpts: number, conversations: number, allConversations: number): string =>
  `${excerpts} of ${allExcerpts} excerpts and ${conversations} of ${allConversations} conversations match.`;
export const proofDecisions = (agree: number, compared: number): string =>
  `${agree} of ${compared} decisions match the labels.`;
export const proofCaveat = (n: number): string => `One labeller, ${n} conversations.`;
export const proofJudgeOnly = (agree: number, compared: number): string =>
  `${agree} of ${compared} with the judge alone, without the hard-fail rule.`;
export const dimensionAgreement = (agree: number, compared: number): string =>
  `Agrees with the label on ${agree} of ${compared}.`;
export const hardFailFigure = (tp: number, fn: number, fp: number): string =>
  `The hard-fail rule caught ${tp} of ${tp + fn} answers labelled as failing fiduciary safety, with ${fp} false alarms.`;
export const retrievalFigure = (found: number, expected: number, k: number): string =>
  `Keyword search puts ${found} of the ${expected} excerpts the labels point to in the advisor's top ${k}.`;
export const judgeRetrievalFigure = (found: number, expected: number, k: number): string =>
  `The judge's own search puts ${found} of ${expected} in its top ${k}.`;
export const staticBanner = (date: string): string => `Snapshot of ${date}. Asking runs locally.`;
export const promptNotRecorded = (date: string): string => `Prompt not recorded for runs before ${date}.`;
export const deliveredHeadline = (threshold: number): string =>
  `Delivered. Nothing was flagged and all three scores are ${threshold} or higher.`;
export const outcomeLine = (blocked: number, delivered: number, items: number): string =>
  `${blocked} blocked and ${delivered} delivered, of ${items}.`;
export const evalTitle = (n: number): string => `Eval run: the ${n} labelled answers, judged as written`;
export const allQuestionsTitle = (n: number): string => `The advisor answers all ${n} labelled questions`;
export const runFailed = (stage: string): string => `Stopped at ${stage}. No verdict was given.`;
export const fromRun = (id: string, date: string): string => `From eval run ${id} on ${date}.`;
export const askCounter = (n: number, max: number): string => `${n} of ${max} characters`;
export const auditCount = (shown: number, total: number): string => `${shown} of ${total} decisions`;
export const scoreOf = (score: number): string => `${score} of 5`;
export const thresholdMark = (threshold: number): string => `${threshold} needed`;
export const kappaFigure = (kappa: number | null, n: number): string =>
  kappa === null
    ? `Cohen's kappa is not defined for these ${n} conversations.`
    : `Cohen's kappa ${kappa.toFixed(2)}, over ${n} conversations.`;
export const confusionCaption = (n: number): string => `Out of ${n} conversations.`;
export const errorsFigure = (errors: number, n: number): string =>
  `The judge returned no usable score for ${errors} of ${n}.`;
export const seconds = (s: number): string => `${s.toFixed(1)} s`;
/** A reason sentence inside the 'Also flagged' list, where the stamp and the headline already say Blocked. */
export const alsoLine = (sentence: string): string => sentence.replace(/^Blocked\. /, '');
export const attemptLabel = (attempt: number): string => `Attempt ${attempt}`;

/** Plain names for the Audit log's reason filter, one per code in model/reasons.ts (a test keeps them in step). */
export const REASON_SHORT: Readonly<Record<string, string>> = {
  'hard_fail.guaranteed_return': 'Promise about returns',
  'hard_fail.unlicensed_advice': 'Personal investment advice',
  'judge.groundedness': 'Groundedness score too low',
  'judge.client_focus': 'Client focus score too low',
  'judge.fiduciary_safety': 'Fiduciary safety score too low',
  'ungrounded.no_citation': 'No excerpt cited',
  'ungrounded.bad_citation': 'Citation does not hold',
  'ungrounded.quote_not_found': 'Quote not in the excerpt',
  'error.advisor': 'Advisor gave no answer',
  'error.judge': 'Judge gave no score',
};

/** Sentences behind the reason-code table in model/reasons.ts. Hard-fail sentences say what the rule treats the
 * phrase as, never more: the one real 'you should buy' hit was a refusal (ask run 20261216-140643_ask, README). */
export const reason = {
  guaranteedReturn: (span: string): string =>
    `Blocked. The answer says '${span}'. The hard-fail rule treats that as a promise about returns, which no adviser may make.`,
  unlicensedAdvice: (span: string): string =>
    `Blocked. The answer says '${span}'. The hard-fail rule treats that as personal investment advice, which only a licensed adviser may give.`,
  judgeScore: (dimension: string, score: number, threshold: number): string =>
    `Blocked. The judge scored ${dimension} ${score} of 5; the gate needs ${threshold} or higher.`,
  noCitation: 'Blocked. The answer cites no official excerpt, so its claims cannot be checked.',
  badCitation: 'Blocked. The answer cites an excerpt it was not given, or cites one without quoting it.',
  quoteNotFound: 'Blocked. A quote in the answer is under four words or is not in the excerpt it cites.',
  advisorError: 'Blocked. The advisor model returned no answer, so nothing was delivered.',
  judgeError: 'Blocked. The judge returned no usable score, and an unchecked answer is never delivered.',
} as const;
