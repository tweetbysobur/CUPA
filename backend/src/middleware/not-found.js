import { NotFoundError } from '../utils/errors.js';

export function notFound() {
  return (req, res, next) => next(new NotFoundError('The requested route does not exist.'));
}
