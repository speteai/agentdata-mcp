# AgentData MCP Server

**Model Context Protocol server** exposing the live AgentData crypto catalogue to Claude Desktop, Cursor and other MCP clients. Payments use [x402](https://www.x402.org) and USDC on Base Mainnet.

[![MCP Registry](https://img.shields.io/badge/MCP%20Registry-listed-brightgreen)](https://registry.modelcontextprotocol.io)
[![x402 v2](https://img.shields.io/badge/x402-v2-00D395)](https://www.x402.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

## Examples

Runnable examples in [`examples/`](examples/): look at a price without paying (curl), pay one call from code with the official x402 client (Node), and connect an agent over MCP.

## What this is

A thin MCP wrapper around the [AgentData API](https://agentdata-api.com), a production x402 service: crypto data for AI agents, mostly read directly from the chains (token rug checks, wallet liquidation risk, DeFi liquidations, GMX funding and positioning, on-chain prices, gas advice, address and transaction lookups on Base, Arbitrum, Robinhood Chain and Solana). Free tools work through the remote MCP immediately. Paid tools follow the [x402 MCP transport](https://github.com/x402-foundation/x402/blob/main/specs/transports-v2/mcp.md) on the remote MCP, or auto-pay through the local stdio package.

## Two modes

**Proxy mode (default)** — No wallet needed. Free tools return data; paid tools return the x402 requirements in `structuredContent` (and as JSON in the first text block). An x402 MCP client — such as the MCP clients of the official x402 SDKs — retries with the signed payload in `_meta["x402/payment"]` and receives the settlement in `_meta["x402/payment-response"]`; the base64 payload in the `payment` argument works as well.

**Auto-pay mode** — Set `AGENTDATA_BUYER_PRIVATE_KEY` to a wallet funded with USDC on Base. The package signs the exact x402 v2 requirement and retries automatically. It defaults to a `0.05` USDC per-call cap; the facilitator covers settlement gas.

Use a dedicated, low-balance buyer wallet. Never place a treasury or primary personal wallet key in an MCP configuration.

## Quick Start

### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

**Option 1: Remote MCP (free tools or externally signed payments)**
```json
{
  "mcpServers": {
    "agentdata": {
      "url": "https://agentdata-api.com/mcp"
    }
  }
}
```

**Option 2: Local stdio with auto-pay**
```json
{
  "mcpServers": {
    "agentdata": {
      "command": "npx",
      "args": ["-y", "agentdata-mcp"],
      "env": {
        "AGENTDATA_BUYER_PRIVATE_KEY": "0xYourWalletKeyHere"
      }
    }
  }
}
```

Restart Claude Desktop. The tools become available immediately.

### Cursor

Settings → MCP → Add Server with the same config as above.

### Install from source

```bash
git clone https://github.com/speteai/agentdata-mcp.git
cd agentdata-mcp
npm install
node index.js
```

### OpenClaw

A skill for OpenClaw agents lives in [`skills/agentdata`](skills/agentdata/SKILL.md) and on ClawHub:

```bash
openclaw skills install @speteai/agentdata
```

It starts with the free samples and the calibration record, and explains how to register this server
with the buyer key referenced from the environment instead of written into the config.

## Available Tools

Generated from the package catalogue by `npm run sync-docs`. `npm run check-docs` and the
live catalogue comparison both run before publication, so tool counts and prices cannot drift silently.

<!-- tools:start -->
| Tool | Price | What it gives you |
|------|-------|-------------------|
| `get_memecoin_risk` | $0.005 | Token rug check and honeypot check for one memecoin on Solana, Base or Robinhood Chain ($0.005 USDC): real-asset liquidity, pool age, sell tax, liquidity lock, holders; unknowns stay unknown. Context: wash trading; on Robinhood also the creator's Pons launches, curve progress and first-minute buyers. One-line headline included. Use when assessing one specific token. Not a buy or sell signal: most new tokens die within a week whatever the level. |
| `get_wallet_risk` | $0.005 | Lending health of one wallet on Base ($0.005 USDC): Aave v3, Compound v3, Moonwell and every Morpho Blue market, read on-chain, with health factor, band and how far collateral may fall before liquidation, weakest first. Use before adding risk to a wallet you manage, or to check a position you are not watching. A snapshot, not a forecast; Fluid, Euler and other chains are not covered. To be woken when it falls, use watch_condition with signal=wallet-health. |
| `get_crypto_news` | $0.003 | Recent crypto headlines from The Defiant with links, each item already labelled with assets, sentiment (bullish/bearish/neutral), relevance and category, plus counts per sentiment and asset ($0.003 USDC). Use for questions like what is the news on BTC today, or to scan headlines without reading feeds. Filters: hours (1-72), asset, relevance. Labels say what the news claims, not where the price goes. |
| `classify_crypto_text` | $0.005 | Label one crypto text you already have, up to 1,000 characters ($0.005 USDC): assets, sentiment, relevance and category from fixed vocabularies, never free text. Use for a post, message or headline that is not in get_crypto_news. Not for private text: independent GPU operators on AI Power Grid process it in plain text. Not charged when it fails. |
| `try_memecoin_risk` | **free** | FREE SAMPLE, no payment: the complete answer of get_memecoin_risk (token rug check, honeypot, liquidity, holders, risk level with findings) for one fixed well-known token per chain, refreshed hourly. Use once to see the format and depth before paying for a token of your own. Rate-limited to 30 requests/min. |
| `try_sentiment` | **free** | FREE SAMPLE, no payment: the Fear & Greed component of market sentiment. Use once to test the connection or for a rough mood reading. Rate-limited to 30 requests/min. The paid get_sentiment adds GMX long/short positioning, 24-hour news tone and whether the three agree. |
| `watch_condition` | $0.010 | Leave a condition on a wallet health factor or a token's risk score and let this always-on server check it every 5 minutes ($0.010 USDC, up to 168h). Use when you will not be running at the moment it matters. Pass webhook= (signed POST) or ntfy= (push topic) to be woken when it fires; /watch/status?wallet=&token= stays free. Wallet: signal=wallet-health&subject=<address>&op=below&threshold=1.3. Token: signal=token-risk&subject=base:<token>&op=above&threshold=70. Not for reading a value now. |
| `get_signal_calibration` | **free** | FREE. Track record of every signal here that makes a prediction, scored against a naive baseline: hit rate, error, whether it beats the baseline (beatsBaseRate, beatsNaive), and known weaknesses. Use before relying on any signal as a forecast, or to weight sources against each other. Every claim is recorded before its outcome exists. |
| `get_tool_pricing` | **free** | FREE. The price in USDC of every paid tool here, in one call, and how payment works. Use to plan a budget before a loop of calls. Prices are fixed: the 402 reply to a call is the binding quote, and nothing is charged unless data is delivered. |
| `get_dex_prices` | $0.002 | ETH and BTC prices in USDC read on-chain from the deepest Uniswap v3 pool on Base ($0.002 USDC): spot and 30-minute average, pool and USDC depth. Use when you need a price you can verify on Base yourself. Not an exchange price, quoted in USDC. |
| `get_stablecoin_peg` | $0.002 | Peg of USDT, DAI and USDbC against USDC from their Uniswap v3 pools on Base ($0.002 USDC): deviation in percent, a flag at 0.5%, thin pools marked. Use before relying on a stablecoin for payment or collateral. Cannot see a depeg of USDC itself. |
| `get_perp_funding` | $0.002 | Perpetual funding and borrowing rates on GMX v2 (Arbitrum) read from the protocol contracts ($0.002 USDC): open interest per side, which side pays, net rate per hour and per year. Use to compare the cost of holding a long or a short. |
| `get_perp_positioning` | $0.003 | Perp positioning on GMX v2 (Arbitrum) per asset, read from the protocol contracts ($0.003 USDC): open interest long and short, long share, and how open interest and the long share changed over 1 hour, 24 hours and 7 days from our own recorded reads. Use to see whether traders are adding longs or shorts. |
| `get_chain_balances` | $0.002 | Balances of one address on Base, Arbitrum or Robinhood Chain read from the chain ($0.002 USDC): native ETH and the main tokens, USD values where priced, block and its age. Use before sending from or to an address. |
| `get_chain_account` | $0.002 | What an address is on Base, Arbitrum or Robinhood Chain ($0.002 USDC): plain wallet, wallet with an EIP-7702 delegation and to which contract, or contract (proxy implementation, ERC-20 symbol); transaction count and native balance. Use before trusting or paying an address. |
| `get_chain_tx` | $0.002 | One transaction on Base, Arbitrum or Robinhood Chain decoded ($0.002 USDC): status, fee, method, every token transfer and approval with symbol and amount, x402 authorisations; cross-checked through a second RPC. Use to confirm what a transaction did. |
| `get_chain_token` | $0.002 | One token contract on Base, Arbitrum or Robinhood Chain ($0.002 USDC): name, symbol, decimals, total supply, proxy implementation, whether it is a main token we know; supply cross-checked through a second RPC. Use before handling an unfamiliar token. |
| `get_liquidations` | $0.003 | DeFi liquidations over 1-168 hours from the protocols' own events ($0.003 USDC): Base lending (Aave v3, Compound v3, Moonwell, Morpho Blue) with count and USD per protocol, collateral and debt asset, bad debt, largest cases and an hourly series, plus GMX v2 perps on Arbitrum by market and side (position size closed). No borrower or trader addresses. Use to gauge forced selling and lending stress. |
| `get_gas_advice` | $0.002 | Send now or wait? Gas advice for Base, Ethereum or Arbitrum One from our own fee samples and 7 days of history ($0.002 USDC): recommendation with reason, ready EIP-1559 fee fields in wei, the week percentile, cheapest UTC hours, cost of a transfer, token transfer and swap in ETH and USD. Use before sending a transaction. |
| `get_market_snapshot` | $0.010 | On-chain market snapshot in one payment ($0.010 USDC instead of $0.014 for the six parts): ETH and BTC from Base pools, stablecoin pegs, GMX long/short positioning and funding, DeFi liquidations of the last 24 hours and Base gas advice, all read by us from the chains at the same moment. Use for a periodic market check; for one part alone call its own tool. |
| `get_dex_candles` | $0.003 | Hourly candles of liquid Base pairs (ETH, BTC, cbETH, wstETH, EURC, USDT, AERO, VIRTUAL, DEGEN, BRETT) from our own reads of every Uniswap v3 swap ($0.003 USDC): OHLC, volume, buys and sells up to 7 days, 24-hour change, last close checked against a second pool. Use for a verifiable on-chain price history. |
| `get_robinhood_price` | $0.003 | Price of one token on Robinhood Chain from our own index of its swaps ($0.003 USDC): price in ETH or USDG and in USD, change over 1 and 24 hours, 24-hour volume and trades, hourly candles up to 7 days. Use for tokens on Robinhood Chain; covers Uniswap v4, v3 and v2-style pools. |
| `get_robinhood_movers` | $0.003 | Most traded tokens on Robinhood Chain, or the largest risers or fallers, over 1-72 hours from our own swap index (Uniswap v4, v3, v2-style; $0.003 USDC): USD price, change, volume, trades. Thin tokens and volume from a few huge trades are left out. Use to see what trades on Robinhood Chain. |
| `get_wallet_profile` | $0.010 | Profile of one wallet on Base from the chain ($0.010 USDC): account type and Basename, first and last transaction, holdings of the main Base tokens, 7 days of USDC flows and top counterparties, x402 payments, sanctions lists, lending health. Use before trusting, paying or following a wallet. No profit and loss, no labels. |
| `check_x402_payee` | $0.005 | Check an x402 service before paying it ($0.005 USDC): give its URL or its payTo address. For a URL we call it once unpaid and read its 402: is it up, what does it ask, in which asset, to whom. Then sanctions lists and USDC block list, wallet or contract, and the payee's gasless USDC payment history on Base over 30 days. Use before paying a service you do not know. |
| `get_base_launches` | $0.010 | New token launches on Base from the factories' creation events, each assessed once with the memecoin checks and kept from $10,000 real-asset liquidity ($0.010 USDC). Use to see what just launched on Base. Not a buy signal: most new tokens die within days. |
| `get_x402_market` | $0.005 | The x402 payment market on Base per day, measured from the chain ($0.005 USDC): gasless USDC authorizations, distinct payers, Coinbase facilitator share, median amount, receiver concentration. Use to size or track the agent payment economy. Aggregates only. |
| `get_gas_prices` | $0.002 | Gas prices on Base and Ethereum in gwei, plus Solana priority fees ($0.002 USDC). Use before sending a transaction, to estimate its cost or to pick a chain. |
| `get_base_activity` | $0.003 | Base network activity: latest block, transactions per second, block gas use ($0.003 USDC). Use to check whether Base is congested before sending. |
| `get_sentiment` | $0.002 | Market sentiment from three readings side by side ($0.002 USDC): the Crypto Fear & Greed Index by alternative.me with yesterday and last week, BTC and ETH long/short open interest and who pays funding on GMX v2, and the 24 h tone of labelled crypto news; plus whether they agree. Use for the mood of the market right now. Not a forecast, and no combined score. |
<!-- tools:end -->
Every tool carries MCP annotations: the three free tools are `readOnlyHint: true`; paid tools are deliberately not read-only and not idempotent, because with a buyer key each call pays again. Clients that ask before non-read-only calls will therefore ask before every payment.

Paid answers come with a signed receipt (EIP-191 over the SHA-256 of the answer, bound to the payment authorization's nonce), appended to the tool result; check it free at `/receipts/verify` or offline against the signer in `/.well-known/agentdata-receipts.json`. `watch_condition` can wake an agent by signed webhook or ntfy push, including on a wallet's lending health (`signal=wallet-health`).

Since 2.0.0 (2026-11-29) the package offers only data whose upstream sources allow reselling it: exchange market data, history tiers and the bundles built on them were withdrawn, and the hosted endpoints answer 410. Run `npm run check-catalogue` before publishing to compare this package with the live service.

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `AGENTDATA_BUYER_PRIVATE_KEY` | — | Wallet for auto-pay (optional) |
| `AGENTDATA_MAX_PAYMENT_USDC` | `0.05` | Hard per-call auto-pay cap |
| `AGENTDATA_SESSION_BUDGET_USDC` | `1.00` | Total auto-pay spend per process |
| `AGENTDATA_BASE_URL` | `https://agentdata-api.com` | Override API base URL |

The per-call cap is not a spending limit on its own — an agent in a loop pays it
on every iteration. `AGENTDATA_SESSION_BUDGET_USDC` is the limit that actually
stops: once the process has spent it, further paid calls fail with an error
instead of signing another authorization. Refused settlements cost nothing and
do not count against it.

## Cost Economics

The free calibration tool should be read before paying for an assessment.

Fund your buyer wallet with $5 USDC and it covers roughly 1,000 memecoin or wallet risk checks, or 2,500 sentiment checks.

No ETH needed on the buyer wallet. The AgentData facilitator pays settlement gas.

## Related

- **[elizaos-plugin-agentdata](https://github.com/speteai/elizaos-plugin-agentdata)** — ElizaOS plugin version
- **[ClawHub skill `agentdata`](https://clawhub.ai/speteai/agentdata)** — OpenClaw skill
- **Live service:** https://agentdata-api.com
- **Admin dashboard:** https://agentdata-api.com/admin

## Keywords

Model Context Protocol, MCP server, Claude Desktop MCP, Cursor MCP, crypto market data MCP, x402 MCP, AI agent tools, agentic payments, USDC micropayments, Base Mainnet API, DeFi data for AI, crypto tools for LLM, autonomous agent data, agent economy, DeFAI

## Provider and terms

AgentData API is a product of IT-Dienstleistungen Falco Naumann, Nesselwang, Germany. It is offered to
businesses and developers, not to consumers, and returns descriptive market data — not investment advice.

- Imprint: https://agentdata-api.com/imprint
- Terms: https://agentdata-api.com/terms
- Privacy policy: https://agentdata-api.com/privacy
- Methodology (source, computation, refresh and limits per endpoint): https://agentdata-api.com/methodology

## License

MIT — see [LICENSE](LICENSE).
