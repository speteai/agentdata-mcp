#!/usr/bin/env node
/**
 * AgentData MCP Server
 *
 * Exposes the AgentData API catalogue as MCP tools for Claude Desktop, Cursor,
 * and other MCP clients.
 *
 * Payment handling: The client (Claude Desktop, etc.) must provide its own
 * x402-capable HTTP client if they want to auto-pay. This server supports two modes:
 *
 *   1. PROXY mode (default): forwards requests, returns 402 info if unpaid
 *   2. AUTH mode: set AGENTDATA_BUYER_PRIVATE_KEY env var → auto-pays from that wallet
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createAutoPayFetch } from './x402-client.js';

const BASE_URL = process.env.AGENTDATA_BASE_URL || 'https://agentdata-api.com';
const BUYER_KEY = process.env.AGENTDATA_BUYER_PRIVATE_KEY;
const MAX_PAYMENT_USDC = process.env.AGENTDATA_MAX_PAYMENT_USDC || '0.05';
const SESSION_BUDGET_USDC = process.env.AGENTDATA_SESSION_BUDGET_USDC || '1.00';
const PACKAGE_VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

// ============ TOOL DEFINITIONS ============

export const TOOLS = [
  // Memecoin risk. Every assessment is filed as a claim and scored publicly at
  // /calibration after 7 days, so the record can be checked before trusting it.
  {
    name: 'get_memecoin_risk',
    description: 'Red-flag check for one memecoin on Solana, Base or Robinhood Chain ($0.005 USDC): real-asset liquidity, pool age, honeypot, sell tax, liquidity lock, holders (Solana from the chain); unknowns stay unknown. Context: wash trading, the creator\'s earlier tokens; on Robinhood also Pons curve progress, full creator launch history, first-minute buyers. One-line headline included. Use when assessing one specific new token. Not a buy or sell signal: most new tokens die within a week whatever the level.',
    inputSchema: { type: 'object', properties: {
      chain: { type: 'string', enum: ['solana', 'base'], description: 'Chain the token lives on' },
      token: { type: 'string', description: 'Mint address (Solana) or 0x contract address (Base)' },
    }, required: ['chain', 'token'] },
    endpoint: '/api/memecoin/risk',
  },
  {
    name: 'get_wallet_risk',
    description: 'Lending health of one wallet on Base ($0.005 USDC): Aave v3, Compound v3, Moonwell and every Morpho Blue market, read on-chain, with health factor, band and how far collateral may fall before liquidation, weakest first. Use before adding risk to a wallet you manage, or to check a position you are not watching. A snapshot, not a forecast; Fluid, Euler and other chains are not covered. To be woken when it falls, use watch_condition with signal=wallet-health.',
    inputSchema: { type: 'object', properties: { address: { type: 'string', description: '0x address of the wallet' } }, required: ['address'] },
    endpoint: '/api/wallet/risk',
  },
  // News and classification run on AI Power Grid (an open model on independent
  // GPU operators); the x402 search reads the service's daily census of the
  // Coinbase Bazaar. All three since 2026-11-15 in the service, 1.4.0 here.
  {
    name: 'get_crypto_news',
    description: 'Recent crypto headlines from The Defiant with links, each item already labelled with assets, sentiment (bullish/bearish/neutral), relevance and category, plus counts per sentiment and asset ($0.003 USDC). Use for questions like what is the news on BTC today, or to scan headlines without reading feeds. Filters: hours (1-72), asset, relevance. Labels say what the news claims, not where the price goes.',
    inputSchema: { type: 'object', properties: {
      hours: { type: 'integer', description: 'look-back window, 1-72', default: 24 },
      asset: { type: 'string', description: 'only items about this ticker, e.g. BTC' },
      relevance: { type: 'string', enum: ['high', 'medium', 'low'], description: 'minimum relevance' },
    }, required: [] },
    endpoint: '/api/news',
  },
  {
    name: 'classify_crypto_text',
    description: 'Label one crypto text you already have, up to 1,000 characters ($0.005 USDC): assets, sentiment, relevance and category from fixed vocabularies, never free text. Use for a post, message or headline that is not in get_crypto_news. Not for private text: independent GPU operators on AI Power Grid process it in plain text. Not charged when it fails.',
    inputSchema: { type: 'object', properties: {
      text: { type: 'string', description: 'the text to classify, 1-1000 characters' },
    }, required: ['text'] },
    endpoint: '/api/grid/classify',
  },
  {
    name: 'try_sentiment',
    description: 'FREE SAMPLE, no payment: the Fear & Greed component of market sentiment. Use once to test the connection or for a rough mood reading. Rate-limited to 30 requests/min. The paid get_sentiment returns the same index with yesterday and last week.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    endpoint: '/api/try/sentiment',
  },
  {
    name: 'watch_condition',
    description: 'Leave a condition on a wallet health factor and let this always-on server check it every 5 minutes ($0.010 USDC, up to 168h). Use when you will not be running at the moment it matters. Pass webhook= (signed POST) or ntfy= (push topic) to be woken when it fires; /watch/status?wallet=&token= stays free. For a wallet use signal=wallet-health&subject=<address>&op=below&threshold=1.3. Not for reading a value now.',
    inputSchema: { type: 'object', properties: {
      signal: { type: 'string', enum: ['wallet-health'], description: 'wallet-health (the only watchable signal)' },
      subject: { type: 'string', description: 'the 0x address whose lending health is watched' },
      op: { type: 'string', enum: ['above','below'] }, threshold: { type: 'number' }, hours: { type: 'number' },
      webhook: { type: 'string', description: 'public https URL that receives a signed POST when the watch fires' },
      ntfy: { type: 'string', description: 'ntfy.sh topic, 12-64 characters, that receives a push when the watch fires' },
    }, required: ['signal','op','threshold'] },
    endpoint: '/api/watch',
  },
  {
    name: 'get_signal_calibration',
    description: 'FREE. Track record of every signal here that makes a prediction, scored against a naive baseline: hit rate, error, whether it beats the baseline (beatsBaseRate, beatsNaive), and known weaknesses. Use before relying on any signal as a forecast, or to weight sources against each other. Every claim is recorded before its outcome exists.',
    inputSchema: { type: 'object', properties: { days: { type: 'number' } }, required: [] },
    endpoint: '/calibration',
  },  {
    name: 'get_tool_pricing',
    description: 'FREE. The price in USDC of every paid tool here, in one call, and how payment works. Use to plan a budget before a loop of calls. Prices are fixed: the 402 reply to a call is the binding quote, and nothing is charged unless data is delivered.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    endpoint: '/pricing',
  },


  // On-Chain
  {
    name: 'get_dex_prices',
    description: 'ETH and BTC prices in USDC read on-chain from the deepest Uniswap v3 pool on Base ($0.002 USDC): spot and 30-minute average, pool and USDC depth. Use when you need a price you can verify on Base yourself. Not an exchange price, quoted in USDC.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    endpoint: '/api/dex-prices',
  },
  {
    name: 'get_stablecoin_peg',
    description: 'Peg of USDT, DAI and USDbC against USDC from their Uniswap v3 pools on Base ($0.002 USDC): deviation in percent, a flag at 0.5%, thin pools marked. Use before relying on a stablecoin for payment or collateral. Cannot see a depeg of USDC itself.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    endpoint: '/api/stablecoin-peg',
  },
  {
    name: 'get_perp_funding',
    description: 'Perpetual funding and borrowing rates on GMX v2 (Arbitrum) read from the protocol contracts ($0.002 USDC): open interest per side, which side pays, net rate per hour and per year. Use to compare the cost of holding a long or a short.',
    inputSchema: { type: 'object', properties: { asset: { type: 'string', description: 'e.g. ETH, BTC, SOL; default all' }, limit: { type: 'integer', description: '1-150, default 25' } }, required: [] },
    endpoint: '/api/perp-funding',
  },
  {
    name: 'get_perp_positioning',
    description: 'Perp positioning on GMX v2 (Arbitrum) per asset, read from the protocol contracts ($0.003 USDC): open interest long and short, long share, and how open interest and the long share changed over 1 hour, 24 hours and 7 days from our own recorded reads. Use to see whether traders are adding longs or shorts.',
    inputSchema: { type: 'object', properties: { asset: { type: 'string', description: 'e.g. ETH, BTC, SOL; default all' }, limit: { type: 'integer', description: '1-50, default 20' } }, required: [] },
    endpoint: '/api/perp-positioning',
  },
  {
    name: 'get_chain_balances',
    description: 'Balances of one address on Base, Arbitrum or Robinhood Chain read from the chain ($0.002 USDC): native ETH and the main tokens, USD values where priced, block and its age. Use before sending from or to an address.',
    inputSchema: { type: 'object', properties: { chain: { type: 'string', description: 'base, arbitrum or robinhood' }, address: { type: 'string', description: '0x address' } }, required: ['chain', 'address'] },
    endpoint: '/api/chain/balances',
  },
  {
    name: 'get_chain_account',
    description: 'What an address is on Base, Arbitrum or Robinhood Chain ($0.002 USDC): plain wallet, wallet with an EIP-7702 delegation and to which contract, or contract (proxy implementation, ERC-20 symbol); transaction count and native balance. Use before trusting or paying an address.',
    inputSchema: { type: 'object', properties: { chain: { type: 'string', description: 'base, arbitrum or robinhood' }, address: { type: 'string', description: '0x address' } }, required: ['chain', 'address'] },
    endpoint: '/api/chain/account',
  },
  {
    name: 'get_chain_tx',
    description: 'One transaction on Base, Arbitrum or Robinhood Chain decoded ($0.002 USDC): status, fee, method, every token transfer and approval with symbol and amount, x402 authorisations; cross-checked through a second RPC. Use to confirm what a transaction did.',
    inputSchema: { type: 'object', properties: { chain: { type: 'string', description: 'base, arbitrum or robinhood' }, hash: { type: 'string', description: 'transaction hash (0x + 64 hex)' } }, required: ['chain', 'hash'] },
    endpoint: '/api/chain/tx',
  },
  {
    name: 'get_chain_token',
    description: 'One token contract on Base, Arbitrum or Robinhood Chain ($0.002 USDC): name, symbol, decimals, total supply, proxy implementation, whether it is a main token we know; supply cross-checked through a second RPC. Use before handling an unfamiliar token.',
    inputSchema: { type: 'object', properties: { chain: { type: 'string', description: 'base, arbitrum or robinhood' }, address: { type: 'string', description: 'token contract address (0x…)' } }, required: ['chain', 'address'] },
    endpoint: '/api/chain/token',
  },
  {
    name: 'get_liquidations',
    description: 'Liquidations in Base lending (Aave v3, Compound v3, Moonwell, Morpho Blue) over 1-168 hours from the protocols\' own events ($0.003 USDC): count and USD per protocol, collateral and debt asset, bad debt, largest liquidations, hourly series; no borrower addresses. Use to gauge forced selling and lending stress on Base.',
    inputSchema: { type: 'object', properties: { hours: { type: 'integer', description: '1-168, default 24' }, limit: { type: 'integer', description: '1-25, default 10' } }, required: [] },
    endpoint: '/api/liquidations',
  },
  {
    name: 'get_gas_advice',
    description: 'Send now or wait? Gas advice for Base, Ethereum or Arbitrum One from our own fee samples and 7 days of history ($0.002 USDC): recommendation with reason, ready EIP-1559 fee fields in wei, the week percentile, cheapest UTC hours, cost of a transfer, token transfer and swap in ETH and USD. Use before sending a transaction.',
    inputSchema: { type: 'object', properties: { chain: { type: 'string', description: 'base (default), ethereum or arbitrum' } }, required: [] },
    endpoint: '/api/gas-advice',
  },
  {
    name: 'get_dex_candles',
    description: 'Hourly candles of liquid Base pairs (ETH, BTC, cbETH, wstETH, EURC, USDT, AERO, VIRTUAL, DEGEN, BRETT) from our own reads of every Uniswap v3 swap ($0.003 USDC): OHLC, volume, buys and sells up to 7 days, 24-hour change, last close checked against a second pool. Use for a verifiable on-chain price history.',
    inputSchema: { type: 'object', properties: { pair: { type: 'string', description: 'e.g. ETH-USDC, BTC-USDC, AERO-ETH' }, hours: { type: 'integer', description: '1-168, default 24' } }, required: ['pair'] },
    endpoint: '/api/dex-candles',
  },
  {
    name: 'get_robinhood_price',
    description: 'Price of one token on Robinhood Chain from our own index of its swaps ($0.003 USDC): price in ETH or USDG and in USD, change over 1 and 24 hours, 24-hour volume and trades, hourly candles up to 7 days. Use for tokens on Robinhood Chain; covers Uniswap v4, v3 and v2-style pools.',
    inputSchema: { type: 'object', properties: { token: { type: 'string', description: 'token address on Robinhood Chain (0x…)' }, hours: { type: 'integer', description: 'candles, 1-168, default 24' } }, required: ['token'] },
    endpoint: '/api/robinhood/price',
  },
  {
    name: 'get_robinhood_movers',
    description: 'Most traded tokens on Robinhood Chain, or the largest risers or fallers, over 1-72 hours from our own swap index (Uniswap v4, v3, v2-style; $0.003 USDC): USD price, change, volume, trades. Thin tokens and volume from a few huge trades are left out. Use to see what trades on Robinhood Chain.',
    inputSchema: { type: 'object', properties: { sort: { type: 'string', description: 'volume, gainers or losers' }, hours: { type: 'integer', description: '1-72, default 24' }, limit: { type: 'integer', description: '1-50, default 25' } }, required: [] },
    endpoint: '/api/robinhood/movers',
  },
  {
    name: 'get_wallet_profile',
    description: 'Profile of one wallet on Base from the chain ($0.010 USDC): account type and Basename, first and last transaction, holdings of the main Base tokens, 7 days of USDC flows and top counterparties, x402 payments, sanctions lists, lending health. Use before trusting, paying or following a wallet. No profit and loss, no labels.',
    inputSchema: { type: 'object', properties: { address: { type: 'string', description: 'wallet address on Base (0x…)' } }, required: ['address'] },
    endpoint: '/api/wallet/profile',
  },
  {
    name: 'check_x402_payee',
    description: 'Check an x402 recipient before paying it ($0.005 USDC): sanctions lists and USDC block list, wallet or contract, and its gasless USDC payment history on Base over 30 days. Use before paying a service you do not know, with the payTo address of its 402 reply.',
    inputSchema: { type: 'object', properties: { address: { type: 'string', description: 'payTo address (0x…)' } }, required: ['address'] },
    endpoint: '/api/x402/payee',
  },
  {
    name: 'get_base_launches',
    description: 'New token launches on Base from the factories\' creation events, each assessed once with the memecoin checks and kept from $10,000 real-asset liquidity ($0.010 USDC). Use to see what just launched on Base. Not a buy signal: most new tokens die within days.',
    inputSchema: { type: 'object', properties: { hours: { type: 'integer', description: '1-72, default 24' } }, required: [] },
    endpoint: '/api/memecoin/launches',
  },
  {
    name: 'get_x402_market',
    description: 'The x402 payment market on Base per day, measured from the chain ($0.005 USDC): gasless USDC authorizations, distinct payers, Coinbase facilitator share, median amount, receiver concentration. Use to size or track the agent payment economy. Aggregates only.',
    inputSchema: { type: 'object', properties: { days: { type: 'integer', description: '1-30, default 7' } }, required: [] },
    endpoint: '/api/x402/market',
  },
  {
    name: 'get_gas_prices',
    description: 'Gas prices on Base and Ethereum in gwei, plus Solana priority fees ($0.002 USDC). Use before sending a transaction, to estimate its cost or to pick a chain.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    endpoint: '/api/gas-prices',
  },
  {
    name: 'get_base_activity',
    description: 'Base network activity: latest block, transactions per second, block gas use ($0.003 USDC). Use to check whether Base is congested before sending.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    endpoint: '/api/base-activity',
  },



  // Sentiment
  {
    name: 'get_sentiment',
    description: 'Market sentiment from three readings side by side ($0.002 USDC): the Crypto Fear & Greed Index by alternative.me with yesterday and last week, BTC and ETH long/short open interest and who pays funding on GMX v2, and the 24 h tone of labelled crypto news; plus whether they agree. Use for the mood of the market right now. Not a forecast, and no combined score.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    endpoint: '/api/sentiment',
  },

];

/** Free tools say so first in their description; README pricing reads the same mark. */
export const isFree = (tool) => /^FREE\b/.test(tool.description);

/**
 * MCP tool annotations: what a client may assume before calling.
 *
 * Free tools only read public data, so clients may run them without asking.
 * Paid tools are deliberately NOT read-only: with AGENTDATA_BUYER_PRIVATE_KEY set,
 * a call pays from that wallet, and a client trusting readOnlyHint would let an
 * agent spend without anyone approving it. Each paid call pays again, so they are
 * not idempotent either. Nothing deletes or overwrites anything (not destructive);
 * all of them reach agentdata-api.com (openWorld). Same rule as the hosted MCP
 * (mcp-http.js in the service); check-catalogue compares the two.
 */
export function toolAnnotations(tool) {
  return isFree(tool)
    ? { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    : { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
}

// ============ X402 CLIENT (optional auto-pay) ============

let x402Fetch = null;

function initX402Client() {
  if (!BUYER_KEY) return null;
  return createAutoPayFetch({
    buyerKey: BUYER_KEY,
    maxPaymentUsdc: MAX_PAYMENT_USDC,
    sessionBudgetUsdc: SESSION_BUDGET_USDC,
  });
}

// ============ MCP SERVER ============

async function main() {
  x402Fetch = initX402Client();

  const server = new Server(
    { name: 'agentdata-mcp', version: PACKAGE_VERSION },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map(t => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      annotations: toolAnnotations(t),
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    const tool = TOOLS.find(t => t.name === name);
    if (!tool) throw new Error(`Unknown tool: ${name}`);

    // Build URL with query params
    const url = new URL(BASE_URL + tool.endpoint);
    for (const [k, v] of Object.entries(args)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }

    try {
      const fetcher = x402Fetch || fetch;
      const res = await fetcher(url.toString(), { signal: AbortSignal.timeout(60_000) });

      if (res.status === 402) {
        const header = res.headers.get('payment-required');
        let paymentInfo = {};
        if (header) {
          try { paymentInfo = JSON.parse(Buffer.from(header, 'base64').toString('utf8')); } catch {}
        }
        return {
          content: [{
            type: 'text',
            text: `Payment required. To use this endpoint, either:\n1. Set AGENTDATA_BUYER_PRIVATE_KEY env var for auto-pay\n2. Or manually pay: ${JSON.stringify(paymentInfo.accepts?.[0] || {}, null, 2)}`,
          }],
          isError: true,
        };
      }

      if (!res.ok) {
        return {
          content: [{ type: 'text', text: `Request failed: HTTP ${res.status}` }],
          isError: true,
        };
      }

      const data = await res.json();
      // Paid answers carry a signed receipt in headers (X-AgentData-Receipt);
      // an MCP client never sees headers, so it is handed over with the data.
      // bodySha256 covers the compact JSON of the data: JSON.stringify(data).
      const signed = res.headers.get('x-agentdata-receipt');
      const sig = res.headers.get('x-agentdata-receipt-signature');
      const parts = [JSON.stringify(data, null, 2)];
      if (signed && sig) parts.push(`Signed receipt: ${signed}\nReceipt signature: ${sig}\nVerify free: GET ${BASE_URL}/receipts/verify?receipt=<receipt>&signature=<signature>. bodySha256 is the SHA-256 of the compact JSON of the data above; signer at ${BASE_URL}/.well-known/agentdata-receipts.json.`);
      return {
        content: [{ type: 'text', text: parts.join('\n\n') }],
      };
    } catch (e) {
      return {
        content: [{ type: 'text', text: `Error: ${e.message}` }],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  const mode = x402Fetch
    ? `auto-pay enabled for ${x402Fetch.walletAddress}, cap ${x402Fetch.maxPaymentUsdc} USDC/call, session budget ${x402Fetch.sessionBudgetUsdc} USDC`
    : 'proxy mode';
  console.error(`AgentData MCP server ${PACKAGE_VERSION} running with ${TOOLS.length} tools (${mode})`);
}

// npx and every MCP client config launch this through the .bin symlink, so
// argv[1] is the symlink while import.meta.url is the file it points at.
// Comparing them unresolved silently skipped main(): the process exited 0,
// printed nothing, and the client saw a server that never spoke. Resolve first.
const invokedAs = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : null;
if (invokedAs === import.meta.url) {
  main().catch(error => { console.error(error); process.exit(1); });
}
