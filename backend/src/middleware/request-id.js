import { randomUUID } from 'node:crypto';

const HEADER = 'x-request-id';
const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

// Reuse a well-formed incoming request id, otherwise generate one.
// The id is returned in the response header and used in every log line.
export function requestId() {
  return (req, res, next) => {
    const incoming = req.get(HEADER);
    const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
    req.id = id;
    res.locals.requestId = id;
    res.set('X-Request-Id', id);
    next();
  };
}
