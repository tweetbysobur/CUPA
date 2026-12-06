// Consistent response envelope for every API response.

export function sendSuccess(res, data, status = 200) {
  return res.status(status).json({ success: true, data, requestId: res.locals.requestId });
}

export function sendError(res, status, error) {
  return res.status(status).json({ success: false, error, requestId: res.locals.requestId });
}
