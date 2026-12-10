// Pay for one AgentData call with the official x402 client (Node 20+).
//
//   npm i @x402/core @x402/evm viem
//   BUYER_PRIVATE_KEY=0x... node pay-with-x402.mjs                       # gas advice for Base
//   BUYER_PRIVATE_KEY=0x... URL='https://agentdata-api.com/api/robinhood/movers?sort=volume' node pay-with-x402.mjs
//
// Use a dedicated wallet with a few USDC on Base. The script refuses to pay more
// than MAX_USDC (default 0.01). An error answer (4xx/5xx) is never charged.
import { createPublicClient, http } from 'viem';
import { base } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import { x402Client, x402HTTPClient } from '@x402/core/client';
import { registerExactEvmScheme } from '@x402/evm/exact/client';
import { toClientEvmSigner } from '@x402/evm';

const url = process.env.URL || 'https://agentdata-api.com/api/gas-advice?chain=base';
const maxUsdc = Number(process.env.MAX_USDC || '0.01');
const account = privateKeyToAccount(process.env.BUYER_PRIVATE_KEY);
const signer = toClientEvmSigner(account, createPublicClient({ chain: base, transport: http() }));

const client = new x402Client();
registerExactEvmScheme(client, {
  signer,
  networks: ['eip155:8453'],
  // Only the plain USDC option, and never above the cap.
  policies: [(_v, reqs) => reqs.filter((r) => !r.extra?.assetTransferMethod && Number(r.amount) / 1e6 <= maxUsdc)],
});
const http402 = new x402HTTPClient(client);

// 1. Ask: a paid endpoint answers 402 with its price in the PAYMENT-REQUIRED header.
const first = await fetch(url);
if (first.status !== 402) { console.log(first.status, await first.text()); process.exit(1); }
const required = http402.getPaymentRequiredResponse((h) => first.headers.get(h), await first.json().catch(() => null));

// 2. Sign the payment locally (EIP-3009, nothing leaves the machine but the signature) and ask again.
const payment = await http402.createPaymentPayload(required);
const paid = await fetch(url, { headers: http402.encodePaymentSignatureHeader(payment) });
const settle = http402.getPaymentSettleResponse((h) => paid.headers.get(h));

console.log(`paid ${Number(payment.accepted.amount) / 1e6} USDC, settled: ${settle?.success}, tx ${settle?.transaction}`);
console.log(`signed receipt: ${paid.headers.get('x-agentdata-receipt') ? 'yes (verify free at https://agentdata-api.com/receipts/verify)' : 'no'}`);
console.log(JSON.stringify(await paid.json(), null, 2).slice(0, 2000));
