# Examples

Three ways to use AgentData, from looking to paying. Every paid endpoint first
answers `402` with its price; nothing is charged until your client signs, and an
error answer is never charged.

## 1. Look without paying (curl)

```bash
# A free sample in the same format as the paid sentiment answer
curl https://agentdata-api.com/api/try/sentiment

# The price and payment terms of a paid endpoint (HTTP 402, PAYMENT-REQUIRED header)
curl -i 'https://agentdata-api.com/api/gas-advice?chain=ethereum'

# Every endpoint and price in one call
curl https://agentdata-api.com/pricing
```

## 2. Pay from code with the official x402 client (Node)

[`pay-with-x402.mjs`](pay-with-x402.mjs) buys one call with `@x402/core` and
`@x402/evm`: it reads the 402, signs an EIP-3009 USDC payment locally and asks
again. It refuses to pay above `MAX_USDC` (default 0.01).

```bash
npm i @x402/core @x402/evm viem
BUYER_PRIVATE_KEY=0x... node pay-with-x402.mjs
BUYER_PRIVATE_KEY=0x... URL='https://agentdata-api.com/api/robinhood/movers?sort=volume' node pay-with-x402.mjs
```

Use a dedicated wallet holding a few USDC on Base. The answer carries a signed
receipt (`X-AgentData-Receipt`), checkable for free at
https://agentdata-api.com/receipts/verify.

## 3. Let your agent call it (MCP)

```bash
# Claude Code, paying by itself through a local server with a per-call cap and a session budget
claude mcp add agentdata -e AGENTDATA_BUYER_PRIVATE_KEY=0x... -e AGENTDATA_SESSION_BUDGET_USDC=0.50 -- npx -y agentdata-mcp

# Or the hosted server, nothing to install (free tools answer at once; paid ones return their terms)
claude mcp add --transport http agentdata https://agentdata-api.com/mcp
```

Setups for Claude Desktop, Cursor, VS Code, Windsurf, Codex and Gemini CLI:
https://agentdata-api.com/#setup
