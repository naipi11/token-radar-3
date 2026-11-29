// Farm plans for Token Radar 3 (radar-4).
//
// Every plan is six concrete steps with what they cost and how long they
// take, written from the protocol's own category and chains — no slogans.
// The wording varies deterministically by slug so two protocols never get
// byte-identical plans. Node 22, standard library only.

import type { SnapshotProtocol } from './model.ts';

/** A small deterministic hash of a string, for picking phrasing variants. */
function hashSlug(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return h;
}

/** Gas/fees hint for the protocol's main chain. */
function gasHint(chains: string[]): string {
  const main = chains[0] ?? 'Ethereum';
  if (main === 'Ethereum') return '$5–$20 of ETH for gas per transaction';
  if (main === 'Solana') return 'under $0.10 of SOL for fees per transaction';
  if (main === 'Base' || main === 'Arbitrum' || main === 'Optimism' || main === 'Polygon' || main === 'Linea' || main === 'Blast') {
    return '$0.50–$3 for gas per transaction';
  }
  return '$1–$5 for gas per transaction';
}

function money(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n}`;
}

/** The three middle steps, chosen by the protocol's category. */
function categorySteps(p: SnapshotProtocol, h: number): string[] {
  const name = p.name;
  const chain = p.chains[0] ?? 'Ethereum';
  const cat = p.category ?? 'DeFi';
  const tvl = money(p.tvl_usd);
  switch (cat) {
    case 'Lending':
    case 'Uncollateralized Lending':
    case 'CDP':
    case 'CDP Manager':
    case 'Collateral Markets':
    case 'Collateral Management':
    case 'Interest Rate Derivatives':
      return [
        `Supply $100–$500 of a blue-chip asset (ETH or a major stablecoin) to ${name}'s lending market on ${chain} and confirm the deposit receipt. Cost: ${gasHint(p.chains)} plus the deposit. Time: 15–30 min.`,
        `Borrow $20–$50 against the supply at under 60% loan-to-value, then repay it the same week so the position never nears liquidation. Cost: borrow interest under $1 for the week plus gas. Time: 20 min to open, 10 min to close.`,
        `Repeat the supply-borrow-repay loop once a week for four weeks, varying the supplied asset, and keep the health factor above 2.0 throughout. Cost: gas each week. Time: 20 min a week.`,
      ];
    case 'Dexs':
    case 'Liquidity Manager':
    case 'Leveraged Farming':
    case 'Farm':
    case 'Options Vault':
      return [
        `Swap $50–$200 into the pool's assets on ${name} on ${chain} and add them as liquidity in a $50–$150 range position. Cost: swap fee 0.05–0.3% plus ${gasHint(p.chains)}. Time: 20–30 min.`,
        `Hold the position through at least one full fee-accrual week, then collect the fees and re-add half of them to the same pool. Cost: gas for two transactions. Time: 15 min a week.`,
        `Run a second, smaller position in a different pair on ${name} so the wallet shows activity in two pools, and exit both before any announced snapshot date passes. Cost: gas per action. Time: 20 min.`,
      ];
    case 'Yield':
    case 'Yield Aggregator':
    case 'Basis Trading':
    case 'Onchain Capital Allocator':
      return [
        `Deposit $100–$300 of stablecoins into ${name}'s highest-TVL vault on ${chain} (TVL ${tvl}) and save the vault receipt. Cost: deposit gas, ${gasHint(p.chains)}. Time: 15–25 min.`,
        `Leave the deposit compounding for at least 14 days, then harvest the yield and redeposit it rather than withdrawing to the wallet. Cost: harvest gas. Time: 10 min.`,
        `Split a second $50 deposit into another ${name} vault or strategy so the wallet holds two distinct positions, and rebalance monthly. Cost: gas per move. Time: 15 min a month.`,
      ];
    case 'Risk Curators':
      return [
        `Allocate $100–$300 to a curator vault on ${name} on ${chain}, choosing a vault whose curator has a public track record, and keep the allocation receipt. Cost: ${gasHint(p.chains)} plus the vault's fee. Time: 20–30 min.`,
        `After two weeks, compare the vault's realised yield with the other vaults on ${name} and move half the allocation to the better one if the gap is over 2% annualised. Cost: gas for the move. Time: 20 min.`,
        `Keep the allocation in place for at least a month and withdraw only a test amount ($10) first to confirm the exit path works before moving the rest. Cost: exit gas. Time: 15 min.`,
      ];
    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Restaking':
    case 'Restaked BTC':
    case 'Staking Pool':
    case 'Anchor BTC':
    case 'Decentralized BTC':
      return [
        `Stake $100–$300 of the base asset through ${name} on ${chain} and hold the liquid staking token it issues; do not sell it. Cost: ${gasHint(p.chains)}. Time: 15–25 min.`,
        `Use the staking token once in a low-risk way — supply it as collateral or in a stable pair — then return it to the wallet within a week. Cost: gas per action. Time: 20 min.`,
        `Restake or top up the position by $50 after 30 days and keep the stake unbroken for the whole period so the wallet's staking history is continuous. Cost: gas. Time: 15 min.`,
      ];
    case 'Bridge':
    case 'Cross Chain Bridge':
    case 'Canonical Bridge':
      return [
        `Bridge $50–$200 from ${chain} to a second chain through ${name}'s own bridge (not a third-party aggregator) and confirm the arrival on the destination chain. Cost: bridge fee $2–$10 plus gas. Time: 10–40 min.`,
        `Bridge half of it back a week later through the same route, so the wallet shows a round trip on ${name} rather than a single one-way move. Cost: bridge fee $2–$10 plus gas. Time: 10–40 min.`,
        `Repeat the round trip monthly with a different destination chain each time, keeping every transfer between $50 and $200 to stay in the retail band. Cost: fees per trip. Time: 20 min a month.`,
      ];
    case 'RWA':
    case 'Token Locker':
    case 'Stablecoin Issuer':
    case 'Algo-Stables':
    case 'Dual-Token Stablecoin':
    case 'Stablecoin Wrapper':
    case 'Reserve Currency':
    case 'Payments':
    case 'Crypto Card Issuer':
      return [
        `Mint or buy $100–$300 of ${name}'s stable or RWA product on ${chain} from its official app and hold it for at least 14 days. Cost: mint fee under 0.5% plus ${gasHint(p.chains)}. Time: 20–30 min.`,
        `Use the position once — pay, transfer or redeem a $25 test amount — to prove the full loop works, then restore the balance. Cost: transfer gas. Time: 15 min.`,
        `Keep the balance above $100 for a month and check the issuer's reserve or attestation page weekly so the position is live when any eligibility snapshot is taken. Cost: $0. Time: 5 min a week.`,
      ];
    case 'Derivatives':
    case 'Synthetics':
    case 'Options':
    case 'Privacy':
    case 'Prediction Market':
    case 'Launchpad':
    case 'Indexes':
    case 'DOR':
    case 'Governance Incentives':
    case 'NFT Marketplace':
    case 'AI Agents':
    case 'Decentralized AI':
    case 'OTC Marketplace':
    case 'Insurance':
    case 'Chain':
    case 'CeDeFi':
    case 'Yield Aggregator':
      return [
        `Open a $50–$150 position on ${name} on ${chain} — a trade, a prediction or a stake, whichever the app's front page offers — and close half of it after a week. Cost: trading fees 0.05–0.2% plus ${gasHint(p.chains)}. Time: 20–30 min.`,
        `Return the next week with a second $50 position in a different market or pool on ${name} so the wallet's history spans two products, not one. Cost: fees per trade. Time: 20 min.`,
        `Hold at least one open position through the month and settle it before any announced snapshot, keeping the total exposure under $300. Cost: exit fees. Time: 15 min.`,
      ];
    default: {
      const variants: string[][] = [
        [
          `Use ${name}'s app on ${chain} with $100–$300: make a first deposit, swap or stake, and confirm the transaction receipt in the wallet. Cost: ${gasHint(p.chains)} plus the deposit. Time: 20–30 min.`,
          `Return after a week and do a second, different action in the same app — a second deposit, a swap or a claim — so the wallet shows repeated use. Cost: gas per action. Time: 20 min.`,
          `Keep at least $100 in the position for 30 days, check the app weekly for quests or points, and complete any that cost under $5 in gas. Cost: gas per quest. Time: 10 min a week.`,
        ],
        [
          `Deposit $100–$300 into ${name} on ${chain} through its official front end and save the position receipt. Cost: ${gasHint(p.chains)}. Time: 20 min.`,
          `After 14 days, add a $50 top-up and interact once more with a different feature of the app (swap, claim or vote). Cost: gas per action. Time: 20 min.`,
          `Stay active monthly — one transaction a month for three months — and keep the balance above $50 so the wallet reads as a retained user, not a one-off. Cost: gas monthly. Time: 15 min a month.`,
        ],
      ];
      return variants[h % variants.length]!;
    }
  }
}

/** Six farm steps for one protocol: setup, funding, three category actions, tracking. */
export function farmPlan(p: SnapshotProtocol, age: number | null): string[] {
  const h = hashSlug(p.slug);
  const chain = p.chains[0] ?? 'Ethereum';
  const others = p.chains.slice(1, 3);
  const ageText = age === null ? 'an unlisted age' : `${age} days since DefiLlama first tracked it`;
  const step1 = `Create a fresh wallet (Rabby or MetaMask) and fund it with $200–$400 of ETH plus gas money; keep the seed phrase offline and never paste it anywhere. Cost: $0 to create the wallet. Time: 15 min.`;
  const step2 =
    others.length > 0
      ? `Bridge $100–$300 to ${chain} with the official ${chain} bridge or an audited aggregator, then confirm the balance on ${chain} before touching ${p.name} (${p.name} also runs on ${others.join(' and ')}). Cost: bridge fee $2–$10 plus gas. Time: 10–30 min.`
      : `Move $100–$300 onto ${chain} through its official bridge or an exchange withdrawal, then confirm the balance before touching ${p.name}. Cost: bridge or withdrawal fee $2–$10. Time: 10–30 min.`;
  const middle = categorySteps(p, h);
  const step6 = `Log every wallet, amount and date in a sheet and check ${p.name}'s docs and announcements weekly for points or eligibility snapshots (${ageText}). Revoke token approvals after each session. Cost: $0. Time: 10 min a week.`;
  return [step1, step2, ...middle, step6];
}
