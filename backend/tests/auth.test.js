import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { assertOwnership, requireAuthenticatedUser, resolveIdentity } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestId } from '../src/middleware/request-id.js';
import { AuthenticationRequiredError, ForbiddenError } from '../src/utils/errors.js';
import { memoryLogger } from './helpers/fixtures.js';

test('protected routes fail closed while no authentication method exists (D-9)', async () => {
  const { logger } = memoryLogger();
  const app = express();
  app.use(requestId(), resolveIdentity());
  app.get('/protected', requireAuthenticatedUser(), (req, res) => res.json({ reached: true }));
  app.use(errorHandler(logger, { isProduction: true }));
  const res = await request(app).get('/protected').set('X-User-Id', 'someone').expect(401);
  assert.equal(res.body.error.code, 'AUTHENTICATION_REQUIRED');
});

test('ownership check rejects missing identity and other users', () => {
  assert.throws(() => assertOwnership(null, 'u1'), AuthenticationRequiredError);
  assert.throws(() => assertOwnership({ userId: 'u2' }, 'u1'), ForbiddenError);
  assert.throws(() => assertOwnership({ userId: 'u1' }, undefined), ForbiddenError);
  assert.doesNotThrow(() => assertOwnership({ userId: 'u1' }, 'u1'));
});
