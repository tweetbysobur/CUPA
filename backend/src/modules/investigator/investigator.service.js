// Investigator API service. Creates and reads investigations. It never runs a model or a tool:
// the worker does that. Ownership is enforced on every read.
import { AuthenticationRequiredError, NotFoundError, TooManyRequestsError, ValidationError } from '../../utils/errors.js';
import { enqueueInvestigation } from './jobs.js';
import { secretReason } from './safety.js';
import { renderInvestigationPdf, reportFilename } from './report-pdf.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ACTIVE = 3;
// A worker that stops mid-run leaves a row queued or running. After this long it is shown as failed
// and no longer counts toward the active limit. The API cannot update rows, so this is a read-time rule.
export const STALE_MS = 15 * 60 * 1000;
const iso = (d) => d?.toISOString() ?? null;

export function investigationDto(i, toolCalls = null, now = new Date()) {
  const stale = (i.status === 'queued' || i.status === 'running') && now.getTime() - i.createdAt.getTime() > STALE_MS;
  if (stale) i = { ...i, status: 'failed', failureReason: 'The investigation did not finish. The worker may have stopped. Ask again.' };
  return {
    id: i.id,
    parentInvestigationId: i.parentInvestigationId,
    question: i.question,
    status: i.status,
    entities: i.entities,
    modelProvider: i.modelProvider,
    modelName: i.modelName,
    report: i.report ?? null,
    explanation: i.explanation,
    guardNotes: i.guardNotes ?? [],
    failureReason: i.failureReason,
    createdAt: iso(i.createdAt),
    startedAt: iso(i.startedAt),
    completedAt: iso(i.completedAt),
    ...(toolCalls ? { toolCalls: toolCalls.map((c) => ({ seq: c.seq, tool: c.tool, input: c.input, status: c.status, error: c.error, result: c.result ?? null, startedAt: iso(c.startedAt), finishedAt: iso(c.finishedAt) })) } : {}),
  };
}

function requireUser(auth) {
  if (!auth?.userId) throw new AuthenticationRequiredError();
  return auth.userId;
}

export function createInvestigatorService({ prisma, queue }) {
  return {
    // notify 'telegram': the worker also sends the answer to the user's linked Telegram chat.
    async create(auth, body, { notify = null } = {}) {
      const userId = requireUser(auth);
      const extra = Object.keys(body ?? {}).filter((k) => !['question', 'parentInvestigationId'].includes(k));
      if (extra.length) throw new ValidationError('The request contains unsupported fields.', extra.map((field) => ({ field, code: 'UNSUPPORTED_FIELD' })));
      const question = typeof body?.question === 'string' ? body.question.trim() : '';
      if (question.length < 3 || question.length > 2000) throw new ValidationError('Ask a question of 3 to 2000 characters.', [{ field: 'question', code: 'INVALID_LENGTH' }]);
      const secret = secretReason(question);
      if (secret) throw new ValidationError(secret, [{ field: 'question', code: 'SECRET_DETECTED' }]);
      let parentId = null;
      if (body.parentInvestigationId !== undefined) {
        if (typeof body.parentInvestigationId !== 'string' || !UUID_RE.test(body.parentInvestigationId)) throw new ValidationError('Invalid investigation id.', [{ field: 'parentInvestigationId', code: 'INVALID_ID' }]);
        const parent = await prisma.investigation.findFirst({ where: { id: body.parentInvestigationId, userId }, select: { id: true } });
        if (!parent) throw new NotFoundError('Investigation not found.');
        parentId = parent.id;
      }
      const active = await prisma.investigation.count({ where: { userId, status: { in: ['queued', 'running'] }, createdAt: { gt: new Date(Date.now() - STALE_MS) } } });
      if (active >= MAX_ACTIVE) throw new TooManyRequestsError('Wait for your running investigations to finish.');
      const row = await prisma.investigation.create({ data: { userId, question, parentInvestigationId: parentId } });
      await enqueueInvestigation(queue, row.id, { notify });
      return investigationDto(row);
    },

    async list(auth) {
      const userId = requireUser(auth);
      const rows = await prisma.investigation.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 30 });
      return { items: rows.map((r) => ({ id: r.id, question: r.question, status: investigationDto(r).status, parentInvestigationId: r.parentInvestigationId, createdAt: iso(r.createdAt), completedAt: iso(r.completedAt) })) };
    },

    async get(auth, id) {
      const userId = requireUser(auth);
      if (!UUID_RE.test(id)) throw new NotFoundError('Investigation not found.');
      const row = await prisma.investigation.findFirst({ where: { id, userId } });
      if (!row) throw new NotFoundError('Investigation not found.');
      const calls = await prisma.investigationToolCall.findMany({ where: { investigationId: row.id }, orderBy: { seq: 'asc' } });
      return investigationDto(row, calls);
    },

    // The conversation up to and including this investigation, oldest first, as a PDF.
    async reportPdf(auth, id, { now = new Date() } = {}) {
      const userId = requireUser(auth);
      if (!UUID_RE.test(id)) throw new NotFoundError('Investigation not found.');
      const chain = [];
      let next = id;
      while (next && chain.length < 20) {
        const row = await prisma.investigation.findFirst({ where: { id: next, userId } });
        if (!row) break;
        chain.unshift(row);
        next = row.parentInvestigationId;
      }
      if (!chain.length) throw new NotFoundError('Investigation not found.');
      const last = investigationDto(chain[chain.length - 1], null, now);
      if (last.status === 'queued' || last.status === 'running') throw new ValidationError('The answer is still being written. Download the report when it finishes.', [{ field: 'id', code: 'NOT_FINISHED' }]);
      const calls = await prisma.investigationToolCall.findMany({ where: { investigationId: { in: chain.map((c) => c.id) } }, orderBy: [{ investigationId: 'asc' }, { seq: 'asc' }] });
      const turns = chain.map((r) => {
        const d = investigationDto(r, calls.filter((c) => c.investigationId === r.id), now);
        return { ...d, createdAt: r.createdAt };
      });
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
      const buffer = await renderInvestigationPdf({ turns, user, generatedAt: now });
      return { filename: reportFilename(chain[0], now), buffer };
    },
  };
}
