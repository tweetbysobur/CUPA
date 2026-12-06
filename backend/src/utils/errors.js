// Application error classes. `expose` marks messages that are safe to return
// to clients. Anything else is reported as a generic internal error.

export class AppError extends Error {
  constructor(message, { status = 500, code = 'INTERNAL_ERROR', category = 'internal', expose = false, details, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    this.category = category;
    this.expose = expose;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message = 'The request is invalid.', details) {
    super(message, { status: 400, code: 'VALIDATION_ERROR', category: 'validation', expose: true, details });
  }
}

export class AuthenticationRequiredError extends AppError {
  constructor(message = 'Authentication is required.') {
    super(message, { status: 401, code: 'AUTHENTICATION_REQUIRED', category: 'authentication', expose: true });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have access to this resource.') {
    super(message, { status: 403, code: 'FORBIDDEN', category: 'authorization', expose: true });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'The requested resource was not found.') {
    super(message, { status: 404, code: 'NOT_FOUND', category: 'not_found', expose: true });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'A required service is unavailable.', details) {
    super(message, { status: 503, code: 'SERVICE_UNAVAILABLE', category: 'dependency', expose: true, details });
  }
}
