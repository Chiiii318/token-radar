// The Meridian model: a token launch radar scored from the snapshot's own figures.
//
// The board ranks every protocol in the sealed snapshot that records no token and is not a wrapped,
// staked, bridged or versioned product of one that already trades: the snapshot's watchlist (the
// floor) plus every protocol below that floor passing the same test (the early radar). Protocols
// whose token already trades are set aside and shown at the market's own values, never ranked.
//
// Implied value is calibrated, not asserted. The snapshot's launched protocols are the comparables:
// each one's market cap over its TVL is what the market actually paid per dollar of TVL for a
// protocol of its kind. A pre-token protocol's implied value is its TVL times its category's
// comparable multiple, adjusted for its seven-day TVL growth and for how long it has run with no
// token:
//
//   multiple(cat) = the category's median mcap/TVL over the snapshot's launched protocols in that
//                   category, each multiple winsorized to [0.02, 2.0] and the median shrunk toward
//                   the global median with a prior weight of 6 comparable protocols, so a category
//                   priced off one or two launches leans on the whole market (a category with no
//                   comparables uses the global median)
//   growthMult    = 1 + clamp(change_7d, -60, 120) / 100 x 0.5     (no reported change: 0)
//   maturityMult  = 0.6 + min(age_days, 1095) / 1095 x 0.4         (unknown age: 365 days)
//   implied       = max(1, round(tvl_usd x multiple x growthMult x maturityMult))
//
// The multiple a row carries is the exact one its implied value was multiplied by, and the growth
// and age figures a row carries are the model's own inputs, so the dashboard recomputes the board's
// exact number from the row's published figures. No protocol name is ever special-cased: one
// function scores every row, and the comparables are read from the same snapshot the board is
// built from.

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

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  mult_floor: number;
  mult_cap: number;
  prior_weight: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  mult_floor: 0.02,
  mult_cap: 2.0,
  prior_weight: 6,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the board's rows carry it. */
export const MODEL_VERSION = 'comps-1';

/** How many live-token protocols the comparables view carries, by market cap. */
export const LIVE_ROWS = 40;

/** A farm step before it is flattened to the board's string form. */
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
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    multiple: number;
    comps: number;
    global_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one board row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  multiple: number;
  comps: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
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
  multiple: number | null;
}

/** One category's calibration: how many comparables, and the multiple they give. */
export interface CategoryCal {
  category: string;
  comps: number;
  multiple: number;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  comp_count: number;
  categories: CategoryCal[];
  total_protocols: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  set_aside_size: number;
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

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const bySlugAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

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

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word wrapped, staked or staking anywhere in the name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** The exchanges whose name at the head of a name marks their own product, not a launch candidate. */
const EXCHANGE_HEADS = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Categories that are a wrapped, staked or bridged product of another protocol, or an exchange. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * Whether a protocol is a launch candidate the board may rank: it records no token, and it is not a
 * wrapped, staked or bridged product of a protocol whose token already trades, nor a versioned pool
 * of another protocol. The test is the watchlist's own rule, applied to every row alike.
 */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  for (const head of EXCHANGE_HEADS) if (p.name.startsWith(head)) return false;
  return true;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The calibration the snapshot's launched protocols give: one global multiple, one per category. */
export interface Calibration {
  globalMultiple: number;
  compCount: number;
  byCategory: Map<string, { comps: number; multiple: number }>;
}

/**
 * Read the comparables off the snapshot: every protocol whose token already trades, with a market
 * cap and a TVL, outside the exchange category. Each multiple is winsorized to the model's band so
 * one runaway token cannot set a category's price; each category's median is then shrunk toward
 * the global median by the prior weight, so a category with two comparables leans on the market
 * and one with twenty stands mostly on its own.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const winsor = (m: number): number => Math.min(model.mult_cap, Math.max(model.mult_floor, m));
  const all: number[] = [];
  const perCategory = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.category === 'CEX') continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const m = winsor(p.mcap_usd / p.tvl_usd);
    all.push(m);
    if (p.category !== null) {
      const list = perCategory.get(p.category) ?? [];
      list.push(m);
      perCategory.set(p.category, list);
    }
  }
  const globalMultiple = round4(all.length > 0 ? median(all) : 0.2);
  const byCategory = new Map<string, { comps: number; multiple: number }>();
  for (const category of [...perCategory.keys()].sort(bySlugAsc)) {
    const list = perCategory.get(category)!;
    const shrunk = (list.length * median(list) + model.prior_weight * globalMultiple) / (list.length + model.prior_weight);
    byCategory.set(category, { comps: list.length, multiple: round4(shrunk) });
  }
  return { globalMultiple, compCount: all.length, byCategory };
}

/** The multiple one protocol is scored with, and how many comparables stand behind it. */
function multipleFor(p: SnapshotProtocol, cal: Calibration): { multiple: number; comps: number } {
  if (p.category !== null) {
    const entry = cal.byCategory.get(p.category);
    if (entry !== undefined) return entry;
  }
  return { multiple: cal.globalMultiple, comps: cal.compCount };
}

/** The factors and the implied value one protocol gets under `model` and `cal`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  cal: Calibration,
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; comps: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const { multiple, comps } = multipleFor(protocol, cal);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult));
  return { implied, multiple, comps, growthPct, growthMult: round4(growthMult), maturityMult: round4(maturityMult), age };
}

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

/** Gas for one transaction on a chain: mainnet is dear, rollups and Solana are cheap. */
function gasFor(chain: string): { setup: number; weekly: number } {
  if (chain === 'Ethereum') return { setup: 12, weekly: 6 };
  if (chain === 'Solana') return { setup: 1, weekly: 1 };
  if (chain === 'Bitcoin') return { setup: 4, weekly: 2 };
  return { setup: 2, weekly: 1 };
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= 20_000_000) return 75;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's two qualifying actions, in words a farmer can follow: [main position, second action]. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): [string, string] {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return [
      `Supply $${capital} of USDC to ${name} on ${chain} and leave the supply open.`,
      `Borrow about $${Math.round(capital / 3)} of USDC against that supply, hold it a week, then repay in full so the borrow counts without liquidation risk.`,
    ];
  }
  if (c.includes('dex') || c.includes('liquidity')) {
    return [
      `Provide $${capital} of liquidity, half USDC and half the pool's other asset, to ${name}'s most-used pool on ${chain}.`,
      `Route one small swap a week through ${name} itself rather than an aggregator, and vote in its gauge or governance if it runs one.`,
    ];
  }
  if (c.includes('derivative') || c.includes('perpetual')) {
    return [
      `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position, long and short the same asset, so price moves do not decide the farm.`,
      `Trade a little each week, about $${Math.round(capital / 2)} of volume, and keep one position open across the weekly snapshot.`,
    ];
  }
  if (c.includes('curator') || c.includes('allocator')) {
    return [
      `Deposit $${capital} into the largest ${name} vault on ${chain} and keep the vault shares in the same wallet.`,
      `After the first week, add a second, smaller deposit of about $${Math.round(capital / 2)} into another ${name} vault, so two vaults record the wallet.`,
    ];
  }
  if (c.includes('yield') || c.includes('farm') || c.includes('basis')) {
    return [
      `Deposit $${capital} of USDC into ${name}'s flagship vault on ${chain} and keep the receipt shares.`,
      `Claim and re-deposit the vault's rewards once a week instead of withdrawing them, so the position compounds on the record.`,
    ];
  }
  if (c.includes('rwa')) {
    return [
      `Subscribe $${capital} to ${name}'s yield asset on ${chain}, completing the onboarding its app asks for, and hold the asset.`,
      `Where ${name} offers its own staking or vault for that asset, move the position there and leave it staked.`,
    ];
  }
  if (c === 'chain') {
    return [
      `Bridge $${capital} of USDC to ${name} and keep the funds on the network rather than bridging back.`,
      `Use two of the network's own apps each week, one swap and one deposit, from the same wallet.`,
    ];
  }
  if (c.includes('prediction')) {
    return [
      `Fund the wallet with $${capital} and take a position in one liquid market on ${name}.`,
      `Take a second position in a different market each week and let both settle rather than selling early.`,
    ];
  }
  if (c.includes('insurance')) {
    return [
      `Buy about $${capital} of cover from ${name} on ${chain} for a position you actually hold, and keep the policy to expiry.`,
      `If ${name} lets members stake into its underwriting pool, stake a small amount and leave it through one full cover period.`,
    ];
  }
  if (c.includes('staking') || c.includes('restak')) {
    return [
      `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the same wallet.`,
      `Delegate or vote with the staked position where ${name} offers it, and claim rewards back into the same wallet.`,
    ];
  }
  if (c.includes('stable')) {
    return [
      `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold the minted balance.`,
      `Provide the stable asset to ${name}'s own pool or vault, so the wallet shows both a mint and a deposit.`,
    ];
  }
  if (c.includes('payment') || c.includes('card')) {
    return [
      `Open an account with ${name}, complete the identity check its app requires, and load $${capital}.`,
      `Make one real payment a week with it, and keep the account active rather than draining it after the first use.`,
    ];
  }
  if (c.includes('index')) {
    return [
      `Mint $${capital} of ${name}'s index token on ${chain} and hold it in the wallet.`,
      `Add a small second mint of about $${Math.round(capital / 4)} after a month, so the holding is not a single day's act.`,
    ];
  }
  return [
    `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`,
    `Make a second, smaller deposit of about $${Math.round(capital / 2)} after the first week, so the wallet's activity spans more than one snapshot.`,
  ];
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names: the category picks the two qualifying actions, the first chain sets the gas, the TVL sets
 * the capital and the age sets the hold.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const [main, second] = actionsFor(p, capital, chain);
  return [
    {
      text: `Set up a fresh wallet that holds only the funds for this farm, write its seed phrase on paper and keep it offline.`,
      cost: `no fee to create; about $${gas.setup} of gas to fund it on ${chain}`,
      time: '10 minutes',
    },
    {
      text: main,
      cost: `$${capital} of capital and about $${gas.setup} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: second,
      cost: `about $${gas.weekly} of gas, plus any amount the step itself names`,
      time: '10 minutes',
    },
    {
      text: `Repeat one qualifying action every week for the whole hold: a deposit, a swap, a vote or a claim on ${p.name} itself, never through a third-party bot.`,
      cost: `about $${gas.weekly} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days, so the wallet appears in more than one weekly snapshot of the protocol.`,
      cost: `the $${capital} stays in the position and moves with the market`,
      time: `${hold} days`,
    },
    {
      text: `Check ${p.name}'s own points or rewards page once a week and claim only from the link the protocol itself publishes; a real claim never asks for a fee or a seed phrase.`,
      cost: 'no fee to check, and never pay to claim',
      time: '5 minutes a week',
    },
    {
      text: `Keep a farm log with the wallet, the dates and the transaction hashes, and re-check the position monthly: if the protocol's TVL halves or its app goes quiet, withdraw and move on.`,
      cost: 'nothing but the log',
      time: '5 minutes a month',
    },
  ];
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, cal: Calibration, model: ModelConstants = MODEL): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => watchlist.has(p.slug) || isLaunchCandidate(p));
  const scored = chosen.map((p) => ({ p, ...impliedValue(p, snapshot.as_of, cal, model) }));
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || bySlugAsc(a.p.slug, b.p.slug));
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
    token_status: 'pre-token',
    on_watchlist: watchlist.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      multiple: s.multiple,
      comps: s.comps,
      global_multiple: cal.globalMultiple,
      growth_pct: s.growthPct,
      growth_multiplier: s.growthMult,
      maturity_multiplier: s.maturityMult,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's comparables view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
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

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    on_watchlist: row.on_watchlist,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    multiple: row.model.multiple,
    comps: row.model.comps,
    growth_pct: row.model.growth_pct,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const cal = calibrate(snapshot, model);
  const board = buildBoard(snapshot, cal, model);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const liveCount = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const boardSlugs = new Set(board.map((r) => r.slug));
  const setAside = snapshot.protocols.filter((p) => isPreToken(p) && !boardSlugs.has(p.slug)).length;
  const categories: CategoryCal[] = [...cal.byCategory.entries()]
    .map(([category, v]) => ({ category, comps: v.comps, multiple: v.multiple }))
    .sort((a, b) => bySlugAsc(a.category, b.category));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: cal.globalMultiple,
    comp_count: cal.compCount,
    categories,
    total_protocols: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watchlist.has(r.slug)).length,
    live_size: liveCount,
    set_aside_size: setAside,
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, values, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows, under the 100 the gate requires`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board holds a slug twice';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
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
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
