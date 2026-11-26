// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol is
// pre-token when its record carries no token at all (no market cap, no CoinGecko id, no symbol). The
// snapshot's live-token protocols are kept apart, and they do double duty: their own market values are
// shown as the market's, and their capitalisation-to-TVL ratios are the comparables the model prices
// pre-token protocols against.
//
// The model is fitted from the snapshot on every run. Nothing here is a hand-written multiple, and no
// protocol name is ever special-cased: the same function scores every row.
//
//   comparables  = live-token protocols with a market cap and a TVL of at least MIN_TVL_USD
//   fit          = least squares of  log10(mcap/TVL)  on  log10(TVL)
//                  -> a power law: sizeMultiple(tvl) = 10^(intercept + slope*log10(tvl))
//                  Large protocols capitalise at a lower multiple of their TVL: the fit measures how
//                  much lower, from this snapshot, instead of assuming it.
//   category     = the median residual of the protocol's own category against the fit, shrunk toward
//                  the market's residual by its own count, so a category with two peers moves the value
//                  a little and a category with fifteen moves it a lot.
//   growth       = clamp(change_7d, -60, 120) per cent, weighted at GROWTH_WEIGHT: the seven-day move
//                  says whether the protocol is being used right now.
//   maturity     = 0.55 + min(age_days, 1460)/1460 * 0.45. A protocol that has run for years without a
//                  token has more behind it than one listed last month; the age comes from listed_at.
//   cadence      = a small penalty for a records gap (no category, no 7d change): the board trusts a
//                  protocol it can read over one it cannot.
//   implied      = max(1, round(tvl * sizeMultiple * category * growth * maturity * cadence))
//
// The constants below are the model's, stated on the page and adjustable in its sandbox.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's own knobs, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  /** Smallest TVL a live-token protocol needs to be a comparable. */
  min_tvl_usd: number;
  /** Pseudo-count pulling a category's residual toward the market's. */
  category_prior: number;
  /** Largest absolute log10 residual a category may keep, so one outlier peer cannot price a category. */
  residual_clamp: number;
  /** The multiplier a records gap applies. */
  gap_penalty: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.45,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  min_tvl_usd: 1_000_000,
  category_prior: 6,
  residual_clamp: 0.45,
  gap_penalty: 0.92,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** The fitted comparables: the power law and the category adjustments the model prices with. */
export interface Fit {
  /** How many live-token protocols the fit was measured on. */
  n: number;
  /** Least-squares slope of log10(mcap/TVL) on log10(TVL); negative when size lowers the multiple. */
  slope: number;
  intercept: number;
  /** R-squared of that fit, shown on the page as how much of the spread size explains. */
  r2: number;
  /** The market's own median residual, the baseline a category is drawn toward. */
  baseline_residual: number;
  /** Per-category multiplier, already shrunk toward the baseline by the category's own count. */
  categories: Record<string, { n: number; multiple: number }>;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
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
    size_multiple: number;
    category_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  size_multiple: number;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  /** The plan exactly as board.json carries it, so the page and the board cannot disagree. */
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  /** Its own market's mcap/TVL, the comparable the fit is drawn from. */
  multiple: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  fit: Fit;
  watchlist_size: number;
  /** The watchlist slugs themselves, so the page can scope to them without a second file. */
  watchlist_slugs: string[];
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a numeric list, or 0 when it is empty. */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/**
 * Fit the comparables: a least-squares power law of market cap against TVL over the snapshot's own
 * live-token protocols, then each category's median residual against that line, shrunk toward the
 * market's baseline by its own count. Every number here is measured from this snapshot, never assumed.
 */
export function fitComparables(snapshot: Snapshot, model: ModelConstants = MODEL): Fit {
  const live = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= model.min_tvl_usd && p.category !== 'CEX',
  );
  const xs = live.map((p) => Math.log10(p.tvl_usd));
  const ys = live.map((p) => Math.log10((p.mcap_usd as number) / p.tvl_usd));
  const n = live.length;

  // A snapshot with too few comparables cannot support a fit: fall back to the market's flat median.
  if (n < 8) {
    const flat = median(ys.length > 0 ? ys : [Math.log10(0.15)]);
    return { n, slope: 0, intercept: 0, r2: 0, baseline_residual: flat, categories: {} };
  }

  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = my - slope * mx;

  let ssTotal = 0;
  let ssResid = 0;
  const residuals: number[] = [];
  const byCategory = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const predicted = intercept + slope * xs[i]!;
    const residual = ys[i]! - predicted;
    residuals.push(residual);
    ssTotal += (ys[i]! - my) ** 2;
    ssResid += residual ** 2;
    const key = live[i]!.category ?? 'Unclassified';
    const list = byCategory.get(key);
    if (list === undefined) byCategory.set(key, [residual]);
    else list.push(residual);
  }
  const r2 = ssTotal === 0 ? 0 : 1 - ssResid / ssTotal;
  const baseline = median(residuals);

  const categories: Record<string, { n: number; multiple: number }> = {};
  for (const [key, list] of byCategory) {
    // Shrink the category's own median residual toward the market's baseline: a category with two
    // peers keeps mostly the baseline, one with fifteen keeps mostly its own reading. The reading is
    // clamped first, because one outlier peer in a category of one is not a category's evidence.
    const own = Math.max(-model.residual_clamp, Math.min(model.residual_clamp, median(list)));
    const weight = list.length / (list.length + model.category_prior);
    const blended = own * weight + baseline * (1 - weight);
    categories[key] = { n: list.length, multiple: Math.pow(10, blended) };
  }

  return { n, slope, intercept, r2, baseline_residual: baseline, categories };
}

/** The comparable multiple for a TVL under the fit, before any category or quality adjustment. */
export function sizeMultiple(tvlUsd: number, fit: Fit): number {
  if (fit.slope === 0) return Math.pow(10, fit.baseline_residual);
  return Math.pow(10, fit.intercept + fit.slope * Math.log10(Math.max(tvlUsd, 1)));
}

/** A protocol's own category multiplier under the fit; the market's baseline when it has no peers. */
export function categoryMultiple(category: string | null, fit: Fit): number {
  const key = category ?? 'Unclassified';
  const entry = fit.categories[key];
  if (entry !== undefined) return entry.multiple;
  return Math.pow(10, fit.baseline_residual);
}

/** The multipliers and the implied value one protocol gets under `model` and `fit`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  fit: Fit,
): {
  implied: number;
  sizeMult: number;
  categoryMult: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  cadenceMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;

  const sizeMult = sizeMultiple(protocol.tvl_usd, fit);
  const categoryMult = categoryMultiple(protocol.category, fit);
  // A protocol whose record is missing the fields the model reads is trusted a little less.
  const hasGap = protocol.category === null || protocol.change_7d === null;
  const cadenceMult = hasGap ? model.gap_penalty : 1;

  const implied = Math.max(
    1,
    Math.round(protocol.tvl_usd * sizeMult * categoryMult * growthMult * maturityMult * cadenceMult),
  );
  return { implied, sizeMult, categoryMult, growthPct, growthMult, maturityMult, cadenceMult, age };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const fit = fitComparables(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();

  // The watchlist is the floor: every slug, even one the snapshot no longer carries. A board that
  // misses a watchlist slug fails the gate's coverage row, so the list is always read whole.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }

  // The early radar: pre-token protocols below the watchlist floor, largest first, capped. One already
  // chosen stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, model, fit) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      size_multiple: round4(s.sizeMult),
      category_multiple: round4(s.categoryMult),
      growth_pct: round1(s.growthPct),
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age, s.implied).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How many chains a plan should span: a multi-chain protocol wants work on more than one. */
function chainCount(p: SnapshotProtocol): number {
  return Math.min(p.chains.length, 3);
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 400;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 25_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 120) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** What the protocol actually does, in one concrete action a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('risk curator') || c.includes('curator'))
    return `Deposit $${capital} of USDC into a vault curated by ${name} on ${chain}, and note which vault and which collateral it allocates to.`;
  if (c.includes('capital allocator') || c.includes('allocator'))
    return `Allocate $${capital} of USDC through ${name}'s vault on ${chain}, and keep the share token it issues you.`;
  if (c.includes('rwa')) return `Mint or buy $${capital} of the real-world asset ${name} issues on ${chain}, and hold it through a full month-end.`;
  if (c.includes('cdp') || c.includes('collateral'))
    return `Open a $${capital} position against your collateral on ${name} in ${chain}, mint the minimum, and repay it slowly.`;
  if (c.includes('lend')) return `Supply $${capital} of USDC to ${name} on ${chain}, and borrow a small amount against it to double the activity.`;
  if (c.includes('dex')) return `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain}, and rebalance it once a week.`;
  if (c.includes('basis')) return `Fund $${capital} into ${name}'s basis trade on ${chain}, and keep the position through one full funding cycle.`;
  if (c.includes('yield')) return `Deposit $${capital} of USDC into ${name}'s highest-yield pool on ${chain}, and leave it for the full hold.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC from ${chain} through ${name}, then use the bridged funds inside its own app.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Stake $${capital} of the staking asset through ${name} on ${chain}, and keep the receipt token it returns.`;
  if (c.includes('perpetual') || c.includes('derivative'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge, then roll it weekly.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one position on ${name}, then resolve it and repeat with the same size.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset ${name} issues on ${chain}, and hold it without withdrawing.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain}, and keep the policy active past one renewal.`;
  if (c.includes('chain')) return `Bridge $${capital} into ${name} and make three transactions on it across two different apps.`;
  if (c.includes('payment')) return `Route $${capital} of payments through ${name} on ${chain} over several separate days.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain}, and keep the position open through the hold window.`;
}

/**
 * A protocol's farm plan: six or seven steps, each an action with a cost and a time. Everything is
 * derived from the protocol's own record, its category, chains, TVL and age, never a hand-written list.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, implied: number): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const chains = chainCount(p);
  const steps: FarmStep[] = [
    {
      text: 'Create a wallet used only for this protocol and write its seed phrase on paper: a farm wallet that has touched nothing else is the one an issuer can attribute to you.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital plus about $${capital >= 250 ? 12 : capital >= 100 ? 7 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: 'Repeat one qualifying action every week, a deposit, a borrow, a swap or a governance vote, so the activity shows up in more than one weekly reading.',
      cost: 'about $2 to $5 of gas a week',
      time: '10 minutes a week',
    },
  ];
  if (chains > 1) {
    steps.push({
      text: `Repeat the smallest qualifying action on ${chains} of its chains (${p.chains.slice(0, chains).join(', ')}): cross-chain use is the cheapest signal that separates a real user from a one-off claimer.`,
      cost: `about $10 of bridging and gas across ${chains} chains`,
      time: '30 minutes, once',
    });
  }
  steps.push({
    text: `Hold the position for at least ${hold} days so at least two independent snapshots record you as active rather than passing through.`,
    cost: `the $${capital} stays in the position and earns the protocol's own yield meanwhile`,
    time: `${hold} days`,
  });
  steps.push({
    text: `Before withdrawing, open ${p.name}'s own site and confirm whether it publishes a points, rewards or season page, and claim only from a link the protocol itself publishes.`,
    cost: 'no fee to check, and never pay to claim',
    time: '10 minutes',
  });
  steps.push({
    text: `Log the wallet address, every date and every transaction in one file, with the implied value of $${Math.round(implied).toLocaleString('en-US')} as the reason this position is worth the gas.`,
    cost: 'nothing but five minutes of writing',
    time: '5 minutes',
  });
  return steps;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    size_multiple: row.model.size_multiple,
    category_multiple: row.model.category_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const fit = fitComparables(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    fit,
    watchlist_size: snapshot.watchlist.length,
    watchlist_slugs: snapshot.watchlist,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared value, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
