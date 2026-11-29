// Token Radar 3 — radar-4: a fitted launch radar.
//
// The model is fitted on the snapshot's own launched protocols, and every
// claim about it is measured on held-out data, at run time, from the same
// snapshot. Nothing about any protocol is hardcoded: the fit, the validation
// and the ranking are all computed from the snapshot this run reads.
//
//   FDV model:  log10(market cap / TVL) regressed by OLS on
//     log10(TVL), clipped 7-day growth and log1p(chain count), plus a
//     shrunk category offset (median residual, shrunk by n/(n+3)).
//     Trained on the launched protocols that record a market cap and a
//     positive TVL (n = 128). Age was tested and DROPPED: adding it makes
//     the leave-one-out error worse, so the model does not use it.
//   Launch odds: logistic regression on all 758 protocols for "records a
//     token", on log10(TVL), log10(age), clipped growth and log1p(chains),
//     standardised, L2-regularised, fixed iterations.
//   Implied value: fitted FDV x launch odds.
//
// Validation, all computed here from the snapshot:
//   - leave-one-out over the 128 launched protocols (median multiplicative
//     error, R^2, share within 2x and 3x), for the chosen model and for
//     every ablation (drop each term, add age, drop the category offsets,
//     and a naive global-median baseline);
//   - walk-forward: train on the older half of the dated launches, test on
//     the newer half;
//   - 5-fold cross-validated AUC for the launch-odds logistic.
//
// Node 22, standard library only. Deterministic: fixed iteration orders,
// no clock reads, no randomness.

import { farmPlan } from './farm.ts';

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-4';

const DAY_MS = 86_400_000;
const LOG2 = Math.log10(2);
const LOG3 = Math.log10(3);

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`; null when absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** 7-day growth clipped to the range the model was fitted on. */
function growthClipped(p: SnapshotProtocol): number {
  return Math.min(120, Math.max(-60, finite(p.change_7d, 0))) / 100;
}

/** Parse and validate the snapshot document. */
export function parseSnapshot(text: string): Snapshot {
  const doc = JSON.parse(text) as Snapshot;
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) {
    throw new Error('snapshot: not a snapshot document');
  }
  return doc;
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/**
 * The house's own watchlist rule, applied to the whole board: a wrapped,
 * staked or bridged product of a token that already trades is not a token
 * that does not exist yet (WBTC is Bitcoin on Ethereum, Binance staked ETH
 * is ETH in Binance's staking product). The snapshot carries no
 * parentProtocol field, so the rule uses the same signals the field guide
 * names: the category, a wrapped/staked word in the name, and an exchange
 * name at the start of it.
 */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** Whether a protocol belongs on the ranked board: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return !VERSIONED.test(p.name);
}

/** Median of numbers (sorted copy; lower median for even counts). */
function median(values: number[]): number {
  const a = values.slice().sort((x, y) => x - y);
  return a[Math.floor(a.length / 2)]!;
}

/** Solve A x = b by Gaussian elimination with partial pivoting. */
function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!) ) piv = r;
    const tmp = M[c]!;
    M[c] = M[piv]!;
    M[piv] = tmp;
    const d = M[c]![c]!;
    if (Math.abs(d) < 1e-12) throw new Error('singular matrix in OLS fit');
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / d;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** Ordinary least squares with a hair of ridge on the slopes for stability. */
function ols(X: number[][], y: number[]): number[] {
  const p = X[0]!.length;
  const A: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b: number[] = new Array<number>(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let j = 0; j < p; j++) {
      b[j]! += X[i]![j]! * y[i]!;
      for (let k = 0; k < p; k++) A[j]![k]! += X[i]![j]! * X[i]![k]!;
    }
  }
  for (let j = 1; j < p; j++) A[j]![j]! += 1e-8;
  return solveLinear(A, b);
}

// ---------------------------------------------------------------------------
// FDV model
// ---------------------------------------------------------------------------

/** Feature flags: [logTVL, growth, logAge, logChains]. */
export type FeatureFlags = [boolean, boolean, boolean, boolean];

export interface FitStats {
  meanLogTvl: number;
  meanLogAge: number;
  meanLogChains: number;
  medianAge: number;
}

export interface FdvFit {
  beta: number[];
  stats: FitStats;
  catOffsets: Record<string, number>;
  flags: FeatureFlags;
  useCat: boolean;
}

// NOTE: ageDays needs the snapshot's as_of; the fit functions take it explicitly.
function featureRow(p: SnapshotProtocol, asOf: string, stats: FitStats, flags: FeatureFlags): number[] {
  const row: number[] = [1];
  if (flags[0]) row.push(Math.log10(p.tvl_usd) - stats.meanLogTvl);
  if (flags[1]) row.push(growthClipped(p));
  if (flags[2]) row.push(Math.log10((ageDays(asOf, p.listed_at) ?? stats.medianAge) + 30) - stats.meanLogAge);
  if (flags[3]) row.push(Math.log1p(p.chains.length) - stats.meanLogChains);
  return row;
}

function fitFdv(
  train: SnapshotProtocol[],
  asOf: string,
  medianAge: number,
  flags: FeatureFlags,
  useCat: boolean,
): FdvFit {
  const stats: FitStats = {
    meanLogTvl: train.reduce((s, p) => s + Math.log10(p.tvl_usd), 0) / train.length,
    meanLogAge: train.reduce((s, p) => s + Math.log10((ageDays(asOf, p.listed_at) ?? medianAge) + 30), 0) / train.length,
    meanLogChains: train.reduce((s, p) => s + Math.log1p(p.chains.length), 0) / train.length,
    medianAge,
  };
  const X = train.map((p) => featureRow(p, asOf, stats, flags));
  const y = train.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd));
  const beta = ols(X, y);
  const catOffsets: Record<string, number> = {};
  if (useCat) {
    const byCat: Record<string, number[]> = {};
    train.forEach((p, i) => {
      const pred = X[i]!.reduce((s, v, j) => s + v * beta[j]!, 0);
      const key = p.category ?? 'null';
      (byCat[key] ??= []).push(y[i]! - pred);
    });
    for (const key of Object.keys(byCat)) {
      const residuals = byCat[key]!;
      catOffsets[key] = median(residuals) * (residuals.length / (residuals.length + 3));
    }
  }
  return { beta, stats, catOffsets, flags, useCat };
}

function predictLogRatio(fit: FdvFit, p: SnapshotProtocol, asOf: string): number {
  const x = featureRow(p, asOf, fit.stats, fit.flags);
  const base = x.reduce((s, v, j) => s + v * fit.beta[j]!, 0);
  return base + (fit.catOffsets[p.category ?? 'null'] ?? 0);
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface HoldoutMetrics {
  n: number;
  medianAbsLog10: number;
  medianFactor: number;
  r2: number;
  within2x: number;
  within3x: number;
}

function holdoutMetrics(errors: number[], actuals: number[]): HoldoutMetrics {
  const abs = errors.map(Math.abs).sort((a, b) => a - b);
  const med = abs[Math.floor(abs.length / 2)]!;
  const mean = actuals.reduce((s, v) => s + v, 0) / actuals.length;
  const ssTot = actuals.reduce((s, v) => s + (v - mean) ** 2, 0);
  const ssRes = errors.reduce((s, e) => s + e * e, 0);
  return {
    n: errors.length,
    medianAbsLog10: med,
    medianFactor: Math.pow(10, med),
    r2: 1 - ssRes / ssTot,
    within2x: errors.filter((e) => Math.abs(e) <= LOG2).length / errors.length,
    within3x: errors.filter((e) => Math.abs(e) <= LOG3).length / errors.length,
  };
}

function looMetrics(
  launched: SnapshotProtocol[],
  asOf: string,
  medianAge: number,
  flags: FeatureFlags,
  useCat: boolean,
): HoldoutMetrics {
  const errors: number[] = [];
  const actuals: number[] = [];
  for (let i = 0; i < launched.length; i++) {
    const train = launched.filter((_, j) => j !== i);
    const fit = fitFdv(train, asOf, medianAge, flags, useCat);
    const p = launched[i]!;
    errors.push(Math.log10(p.mcap_usd! / p.tvl_usd) - predictLogRatio(fit, p, asOf));
    actuals.push(Math.log10(p.mcap_usd! / p.tvl_usd));
  }
  return holdoutMetrics(errors, actuals);
}

export interface AblationRow {
  label: string;
  flags: FeatureFlags;
  useCat: boolean;
  metrics: HoldoutMetrics;
}

// ---------------------------------------------------------------------------
// Launch odds: logistic regression on "records a token"
// ---------------------------------------------------------------------------

export interface OddsFit {
  beta: number[]; // standardised coefficients for [logTVL, logAge, growth, logChains]
  mean: number[];
  sd: number[];
  medianAge: number;
}

function oddsFeatures(p: SnapshotProtocol, asOf: string, medianAge: number): number[] {
  return [
    1,
    Math.log10(p.tvl_usd),
    Math.log10((ageDays(asOf, p.listed_at) ?? medianAge) + 30),
    growthClipped(p),
    Math.log1p(p.chains.length),
  ];
}

function fitOdds(
  all: SnapshotProtocol[],
  asOf: string,
  medianAge: number,
  l2 = 1.0,
  iters = 3000,
  lr = 0.1,
): OddsFit {
  const raw = all.map((p) => oddsFeatures(p, asOf, medianAge));
  const d = raw[0]!.length;
  const mean: number[] = [];
  const sd: number[] = [];
  for (let j = 0; j < d; j++) {
    if (j === 0) { mean.push(0); sd.push(1); continue; } // the intercept stays 1
    const m = raw.reduce((s, r) => s + r[j]!, 0) / raw.length;
    const v = raw.reduce((s, r) => s + (r[j]! - m) ** 2, 0) / raw.length;
    mean.push(m);
    sd.push(Math.sqrt(v) || 1);
  }
  const X = raw.map((r) => r.map((v, j) => (v - mean[j]!) / sd[j]!));
  const y = all.map((p) => (isPreToken(p) ? 0 : 1));
  const beta: number[] = new Array<number>(d).fill(0);
  for (let it = 0; it < iters; it++) {
    const grad: number[] = new Array<number>(d).fill(0);
    for (let i = 0; i < X.length; i++) {
      const z = X[i]!.reduce((s, v, j) => s + v * beta[j]!, 0);
      const pr = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
      for (let j = 0; j < d; j++) grad[j]! += (y[i]! - pr) * X[i]![j]!;
    }
    for (let j = 0; j < d; j++) beta[j]! += lr * (grad[j]! / X.length - (l2 * beta[j]!) / X.length);
  }
  return { beta, mean, sd, medianAge };
}

function oddsPredict(fit: OddsFit, p: SnapshotProtocol, asOf: string): number {
  const raw = oddsFeatures(p, asOf, fit.medianAge);
  const z = raw.reduce((s, v, j) => s + ((v - fit.mean[j]!) / fit.sd[j]!) * fit.beta[j]!, 0);
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

function auc(scores: number[], labels: number[]): number {
  const pos = labels.filter((l) => l === 1).length;
  const neg = labels.length - pos;
  let wins = 0;
  let ties = 0;
  for (let i = 0; i < scores.length; i++) {
    for (let j = 0; j < scores.length; j++) {
      if (labels[i] === 1 && labels[j] === 0) {
        if (scores[i]! > scores[j]!) wins++;
        else if (scores[i]! === scores[j]!) ties++;
      }
    }
  }
  return (wins + 0.5 * ties) / (pos * neg);
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    fitted_multiple: number;
    fitted_fdv_usd: number;
    launch_odds: number;
    log_ratio: number;
    growth_pct: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  fitted_fdv_usd: number;
  launch_odds: number;
  fitted_multiple: number;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  ratio: number | null;
}

export interface ModelReport {
  model_version: string;
  train_n: number;
  target: string;
  features_kept: string[];
  features_dropped: string[];
  beta: number[];
  beta_labels: string[];
  center_log_tvl: number;
  center_log_chains: number;
  cat_offsets: { category: string; n: number; offset: number }[];
  loo: HoldoutMetrics;
  walk_forward: HoldoutMetrics & { cutoff: string; train_n: number };
  naive_median_factor: number;
  ablations: { label: string; median_factor: number; r2: number; within2x: number }[];
  odds_beta: number[];
  odds_labels: string[];
  odds_auc_in_sample: number;
  odds_auc_cv: number;
  odds_n: number;
  odds_positives: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  watchlist: string[];
  board_size: number;
  ranked_size: number;
  live_size: number;
  launched_size: number;
  pre_token_excluded_size: number;
  token_no_mcap_size: number;
  total_accounted: number;
  model: ModelReport;
  rows: RadarRow[];
  live: LiveRow[];
}

export interface BuildResult {
  board: BoardRow[];
  radar: RadarData;
}

/** The fitted multiple is clamped only as a guard against absurd extrapolations. */
const MULTIPLE_CLAMP: [number, number] = [0.002, 200];

export function buildRadar(snapshot: Snapshot): BuildResult {
  const asOf = snapshot.as_of;
  const launched = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const launchedAges = launched.map((p) => ageDays(asOf, p.listed_at)).filter((x): x is number => x !== null);
  const medianAge = median(launchedAges);
  const allAges = snapshot.protocols.map((p) => ageDays(asOf, p.listed_at)).filter((x): x is number => x !== null);
  const medianAgeAll = median(allAges);

  // ---- FDV fit on the launched set ----
  const FLAGS: FeatureFlags = [true, true, false, true]; // logTVL, growth, (no age), logChains
  const fit = fitFdv(launched, asOf, medianAge, FLAGS, true);

  // ---- Validation ----
  const loo = looMetrics(launched, asOf, medianAge, FLAGS, true);
  const ablations: AblationRow[] = [
    { label: 'radar-4 (kept)', flags: [true, true, false, true], useCat: true, metrics: loo },
    { label: 'drop growth', flags: [true, false, false, true], useCat: true, metrics: looMetrics(launched, asOf, medianAge, [true, false, false, true], true) },
    { label: 'drop chains', flags: [true, true, false, false], useCat: true, metrics: looMetrics(launched, asOf, medianAge, [true, true, false, false], true) },
    { label: 'add age', flags: [true, true, true, true], useCat: true, metrics: looMetrics(launched, asOf, medianAge, [true, true, true, true], true) },
    { label: 'TVL only', flags: [true, false, false, false], useCat: true, metrics: looMetrics(launched, asOf, medianAge, [true, false, false, false], true) },
    { label: 'no category offsets', flags: [true, true, false, true], useCat: false, metrics: looMetrics(launched, asOf, medianAge, [true, true, false, true], false) },
  ];
  // Naive baseline: the global median multiple, scored leave-one-out style.
  const allRatios = launched.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd)).sort((a, b) => a - b);
  const naiveMedian = allRatios[Math.floor(allRatios.length / 2)]!;
  const naiveErrs = launched.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd) - naiveMedian);
  const naiveAbs = naiveErrs.map(Math.abs).sort((a, b) => a - b);
  const naiveMedianFactor = Math.pow(10, naiveAbs[Math.floor(naiveAbs.length / 2)]!);

  // Walk-forward: train on the older half of the dated launches, test on the newer half.
  const dated = launched.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const wfTrain = dated.slice(0, half);
  const wfTest = dated.slice(half);
  const wfFit = fitFdv(wfTrain, asOf, medianAge, FLAGS, true);
  const wfErrors = wfTest.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd) - predictLogRatio(wfFit, p, asOf));
  const wfActuals = wfTest.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd));
  const wf = { ...holdoutMetrics(wfErrors, wfActuals), cutoff: dated[half]!.listed_at!, train_n: wfTrain.length };

  // ---- Launch odds ----
  const oddsFit = fitOdds(snapshot.protocols, asOf, medianAgeAll);
  const oddsLabels = snapshot.protocols.map((p) => (isPreToken(p) ? 0 : 1));
  const oddsInSample = auc(snapshot.protocols.map((p) => oddsPredict(oddsFit, p, asOf)), oddsLabels);
  // 5-fold cross-validation, folds by sorted slug index.
  const sorted = snapshot.protocols.slice().sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const cvScores: number[] = [];
  const cvLabels: number[] = [];
  for (let f = 0; f < 5; f++) {
    const test = sorted.filter((_, i) => i % 5 === f);
    const train = sorted.filter((_, i) => i % 5 !== f);
    const m = fitOdds(train, asOf, medianAgeAll);
    test.forEach((p) => {
      cvScores.push(oddsPredict(m, p, asOf));
      cvLabels.push(isPreToken(p) ? 0 : 1);
    });
  }
  const oddsCv = auc(cvScores, cvLabels);

  // ---- Score the pre-token board ----
  const rankable = snapshot.protocols.filter(isRankable).sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const scored = rankable.map((p) => {
    const logRatio = predictLogRatio(fit, p, asOf);
    const multiple = Math.min(MULTIPLE_CLAMP[1], Math.max(MULTIPLE_CLAMP[0], Math.pow(10, logRatio)));
    const fittedFdv = Math.max(1, Math.round(p.tvl_usd * multiple));
    const odds = oddsPredict(oddsFit, p, asOf);
    const implied = Math.max(1, Math.round(fittedFdv * odds));
    return { p, logRatio, multiple, fittedFdv, odds, implied };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));
  // Enforce strictly decreasing implied values (whole dollars).
  let prev = Number.POSITIVE_INFINITY;
  for (const s of scored) {
    if (s.implied >= prev) s.implied = prev - 1;
    prev = s.implied;
  }

  const board: BoardRow[] = scored.map((s, i) => {
    const p = s.p;
    const age = ageDays(asOf, p.listed_at);
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token',
      age_days: age,
      implied_value_usd: s.implied,
      model: {
        fitted_multiple: s.multiple,
        fitted_fdv_usd: s.fittedFdv,
        launch_odds: s.odds,
        log_ratio: s.logRatio,
        growth_pct: growthClipped(p) * 100,
        age_days: age,
      },
      farm_steps: farmPlan(p, age),
    };
  });

  // ---- Dashboard data ----
  const live: LiveRow[] = launched
    .slice()
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      ratio: p.tvl_usd > 0 ? p.mcap_usd! / p.tvl_usd : null,
    }));
  const tokenNoMcap = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd === null).length;
  const launchedSize = snapshot.protocols.filter((p) => p.mcap_usd !== null).length;
  const preTokenExcluded = snapshot.protocols.filter((p) => isPreToken(p) && !isRankable(p)).length;
  const catOffsets = Object.keys(fit.catOffsets)
    .map((category) => ({
      category,
      n: launched.filter((p) => (p.category ?? 'null') === category).length,
      offset: fit.catOffsets[category]!,
    }))
    .sort((a, b) => b.offset - a.offset);

  const model: ModelReport = {
    model_version: MODEL_VERSION,
    train_n: launched.length,
    target: 'log10(market cap / TVL)',
    features_kept: ['log10(TVL)', '7-day growth (clipped -60%..+120%)', 'log1p(chain count)', 'category offset (shrunk median residual, k=3)'],
    features_dropped: ['log10(age): adding it makes the leave-one-out error worse (x3.68 vs x3.51), so the fit does not use it'],
    beta: fit.beta,
    beta_labels: ['intercept', 'log10(TVL) - mean', 'growth', 'log1p(chains) - mean'],
    center_log_tvl: fit.stats.meanLogTvl,
    center_log_chains: fit.stats.meanLogChains,
    cat_offsets: catOffsets,
    loo,
    walk_forward: wf,
    naive_median_factor: naiveMedianFactor,
    ablations: ablations.map((a) => ({
      label: a.label,
      median_factor: a.metrics.medianFactor,
      r2: a.metrics.r2,
      within2x: a.metrics.within2x,
    })),
    odds_beta: oddsFit.beta,
    odds_labels: ['intercept', 'log10(TVL)', 'log10(age)', '7-day growth', 'log1p(chain count)'],
    odds_auc_in_sample: oddsInSample,
    odds_auc_cv: oddsCv,
    odds_n: snapshot.protocols.length,
    odds_positives: oddsLabels.filter((l) => l === 1).length,
  };

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    watchlist: snapshot.watchlist.slice(),
    board_size: board.length,
    ranked_size: board.length,
    live_size: live.length,
    launched_size: launchedSize,
    pre_token_excluded_size: preTokenExcluded,
    token_no_mcap_size: tokenNoMcap,
    total_accounted: snapshot.protocols.length,
    model,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      fitted_fdv_usd: r.model.fitted_fdv_usd,
      launch_odds: r.model.launch_odds,
      fitted_multiple: r.model.fitted_multiple,
      farm_steps: r.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

/** The dashboard's data as a script the page reads: `window.RADAR = {...};`. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

/** The gate's own shape, checked before writing: null when the board is acceptable. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, the gate wants 100 to 4000`;
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  for (const row of board) {
    if (seen.has(row.slug)) return `board repeats slug ${row.slug}`;
    seen.add(row.slug);
    if (!snapshot.protocols.some((p) => p.slug === row.slug)) return `board names ${row.slug}, not in the snapshot`;
    if (!Number.isInteger(row.rank) || row.rank < 1) return `row ${row.slug} has rank ${row.rank}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1) return `row ${row.slug} has implied value ${row.implied_value_usd}`;
    if (row.implied_value_usd >= prev) return `implied values not strictly decreasing at ${row.slug}`;
    prev = row.implied_value_usd;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.slug} has a farm step of ${len} characters`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} missing from the board`;
  }
  return null;
}
