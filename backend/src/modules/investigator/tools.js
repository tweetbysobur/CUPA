// Approved Investigator tools. Every tool is read-only and deterministic. The model can only
// choose a tool by name and give inputs that pass the schema. Ownership comes from the
// authenticated user in the context, never from model input.
import { AppError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { accountOverview } from './account.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function check(schema, input) {
  const props = schema.properties;
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('Tool input must be an object.');
  for (const k of Object.keys(input)) if (!(k in props)) throw new ValidationError(`Unsupported input: ${k}`);
  for (const k of schema.required ?? []) if (input[k] === undefined) throw new ValidationError(`Missing input: ${k}`);
  for (const [k, def] of Object.entries(props)) {
    if (input[k] === undefined) continue;
    if (typeof input[k] !== 'string') throw new ValidationError(`${k} must be a string.`);
    if (input[k].length > (def.maxLength ?? 200)) throw new ValidationError(`${k} is too long.`);
    if (def.uuid && !UUID.test(input[k])) throw new ValidationError(`${k} must be an id.`);
  }
}

export function createToolRegistry({ prisma, portfolio, security, tokenIntel, safeTrade, txLookup, protection }) {
  const tools = [
    {
      name: 'account_overview',
      description: 'Everything CUPA holds about the signed-in user in one read: wallets (connected or watch-only) and their networks, monitoring status, the latest stored risk score per network, open findings, the latest stored balance snapshot with top holdings, recent observed activity, alerts and contract checks. From CUPA records, no live provider read.',
      schema: { type: 'object', properties: {}, required: [] },
      run: ({ userId }) => accountOverview(prisma, userId),
    },
    {
      name: 'list_my_wallets',
      description: 'List the wallets the signed-in user watches, with ids, addresses and networks.',
      schema: { type: 'object', properties: {}, required: [] },
      async run({ userId }) {
        const rows = await prisma.wallet.findMany({
          where: { userId, removedAt: null },
          include: { walletNetworks: { include: { network: true } } },
          orderBy: { createdAt: 'asc' },
          take: 50,
        });
        return rows.map((w) => ({ walletId: w.id, label: w.label, address: w.address, networks: w.walletNetworks.map((n) => n.networkId) }));
      },
    },
    {
      name: 'wallet_security',
      description: 'Latest deterministic security assessment, findings and unavailable checks for one of the user\'s wallets.',
      schema: { type: 'object', properties: { walletId: { type: 'string', uuid: true } }, required: ['walletId'] },
      run: ({ auth }, i) => security.walletSecurity(auth, i.walletId),
    },
    {
      name: 'wallet_portfolio',
      description: 'Valued holdings and concentration for one of the user\'s wallets, read from providers now.',
      schema: { type: 'object', properties: { walletId: { type: 'string', uuid: true } }, required: ['walletId'] },
      run: ({ auth }, i) => portfolio.portfolio(auth, { walletId: i.walletId }),
    },
    ...(protection ? [{
      name: 'wallet_approvals',
      description: 'Token approvals and Solana delegates for one of the user\'s wallets, each allowance read on-chain now. Read-only. Reports unavailable reads as such.',
      schema: { type: 'object', properties: { walletId: { type: 'string', uuid: true } }, required: ['walletId'] },
      run: ({ auth }, i) => protection.approvals(auth, i.walletId),
    }] : []),
    {
      name: 'token_lookup',
      description: 'Security evidence for a token or contract on one network: provider data plus an on-chain read.',
      schema: { type: 'object', properties: { networkId: { type: 'string', maxLength: 40 }, address: { type: 'string', maxLength: 100 } }, required: ['networkId', 'address'] },
      run: ({ auth }, i) => tokenIntel.lookup(auth, i.networkId, i.address),
    },
    {
      name: 'finding_detail',
      description: 'One stored finding with its evidence, owned by the user.',
      schema: { type: 'object', properties: { findingId: { type: 'string', uuid: true } }, required: ['findingId'] },
      run: ({ auth }, i) => security.finding(auth, i.findingId),
    },
    ...(txLookup ? [{
      name: 'lookup_transaction',
      description: 'Look up one mined transaction by hash (EVM) or signature (Solana) on a named network. Reports execution status, sender, target and decoded calldata. Not found and provider failures are reported as such.',
      schema: { type: 'object', properties: { networkId: { type: 'string', maxLength: 40 }, hash: { type: 'string', maxLength: 100 } }, required: ['networkId', 'hash'] },
      run: ({ auth }, i) => txLookup.lookup(auth, i),
    }] : []),
    {
      name: 'check_transaction',
      description: 'Decode and check a transaction. EVM: networkId, to, data, value and from (the sending wallet, needed to simulate). Solana: networkId and transaction. Simulation is reported unavailable when it cannot run.',
      schema: {
        type: 'object',
        properties: {
          networkId: { type: 'string', maxLength: 40 },
          to: { type: 'string', maxLength: 100 },
          from: { type: 'string', maxLength: 100 },
          value: { type: 'string', maxLength: 80 },
          data: { type: 'string', maxLength: 20000 },
          transaction: { type: 'string', maxLength: 20000 },
        },
        required: ['networkId'],
      },
      run: ({ auth }, i) => safeTrade.check(auth, i),
    },
  ];
  const byName = new Map(tools.map((t) => [t.name, t]));

  return {
    // The model sees only name, description and JSON schema.
    describe: () => tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: { type: 'object', properties: Object.fromEntries(Object.entries(t.schema.properties).map(([k, d]) => [k, { type: 'string', ...(d.maxLength ? { maxLength: d.maxLength } : {}) }])), required: t.schema.required ?? [] },
    })),
    has: (name) => byName.has(name),
    // Always resolves to { status, result, error }. A tool never throws into the loop.
    async execute(name, input, ctx) {
      const tool = byName.get(name);
      if (!tool) return { status: 'rejected', result: null, error: 'Unknown tool.' };
      try {
        check(tool.schema, input);
      } catch (err) {
        return { status: 'rejected', result: null, error: err.message };
      }
      try {
        const result = await tool.run(ctx, input);
        return { status: 'completed', result, error: null };
      } catch (err) {
        if (err instanceof NotFoundError || err instanceof ValidationError) return { status: 'rejected', result: null, error: err.message };
        if (err instanceof AppError) return { status: 'unavailable', result: null, error: err.message };
        return { status: 'failed', result: null, error: 'The tool failed.' };
      }
    },
  };
}
