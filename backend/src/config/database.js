// One Prisma client per process. Created lazily so tests and tooling can run
// without a database, and disconnected once on shutdown.
import { PrismaClient } from '@prisma/client';

let client;

export function getPrismaClient(config) {
  if (!client) {
    client = new PrismaClient({
      datasources: { db: { url: config.databaseUrl } },
      log: [],
    });
  }
  return client;
}

export async function disconnectPrisma() {
  if (client) {
    const current = client;
    client = undefined;
    await current.$disconnect();
  }
}
