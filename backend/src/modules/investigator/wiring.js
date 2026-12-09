// Builds the tool registry from the same services the API uses, so the Investigator can
// reach nothing the user could not already reach through the product.
import { createPortfolioService } from '../portfolio/portfolio.service.js';
import { createSecurityService } from '../security/security.service.js';
import { createTokenIntelService } from '../token-intel/token-intel.service.js';
import { createSafeTradeService } from '../safe-trade/safe-trade.service.js';
import { createProtectionService } from '../protection/protection.service.js';
import { createTxLookupService } from './tx-lookup.js';
import { createToolRegistry } from './tools.js';

export function createInvestigatorTools({ prisma, retrieval, queue }) {
  return createToolRegistry({
    prisma,
    portfolio: createPortfolioService({ prisma, retrieval }),
    security: createSecurityService({ prisma, queue }),
    protection: createProtectionService({ prisma, retrieval }),
    tokenIntel: createTokenIntelService({ prisma, retrieval }),
    safeTrade: createSafeTradeService({ prisma, retrieval }),
    txLookup: createTxLookupService({ prisma, retrieval }),
  });
}
