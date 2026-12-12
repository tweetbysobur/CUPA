// Builds the tool registry from the same services the API uses, so the Investigator can
// reach nothing the user could not already reach through the product.
import { Prisma } from '@prisma/client';
import { createPortfolioService } from '../portfolio/portfolio.service.js';
import { createSecurityService } from '../security/security.service.js';
import { createTokenIntelService } from '../token-intel/token-intel.service.js';
import { createSafeTradeService } from '../safe-trade/safe-trade.service.js';
import { createProtectionService } from '../protection/protection.service.js';
import { createTxLookupService } from './tx-lookup.js';
import { createToolRegistry } from './tools.js';

const UNSAVED_ID = '00000000-0000-0000-0000-000000000000';

// The worker role may only SELECT from approval (grants_protective_actions.sql). The Guardian read stores what it
// read. For the Investigator the same read must not store anything, so writes become in-memory merges and every
// other table passes through unchanged. Any other approval write throws.
const asRow = (r) => (r && typeof r.amountRaw === 'string' ? { ...r, amountRaw: new Prisma.Decimal(r.amountRaw) } : r);

export function readOnlyApprovals(prisma) {
  const approval = {
    findMany: (a) => prisma.approval.findMany(a),
    findUnique: (a) => prisma.approval.findUnique(a),
    async upsert({ where, create, update }) {
      const existing = await prisma.approval.findUnique({ where });
      return asRow(existing ? { ...existing, ...update } : { id: UNSAVED_ID, ...create });
    },
    async update({ where, data }) {
      const existing = await prisma.approval.findUnique({ where });
      return asRow({ ...existing, ...data });
    },
  };
  return new Proxy(prisma, { get: (t, k) => (k === 'approval' ? approval : t[k]) });
}

export function createInvestigatorTools({ prisma, retrieval, queue, assessor = null }) {
  return createToolRegistry({
    prisma,
    portfolio: createPortfolioService({ prisma, retrieval }),
    security: createSecurityService({ prisma, queue }),
    protection: createProtectionService({ prisma: readOnlyApprovals(prisma), retrieval }),
    tokenIntel: createTokenIntelService({ prisma, retrieval }),
    safeTrade: createSafeTradeService({ prisma, retrieval }),
    txLookup: createTxLookupService({ prisma, retrieval }),
    assessor,
  });
}
