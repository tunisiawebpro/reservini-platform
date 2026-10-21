import { AppError } from './AppError.js';
import { isUuid } from './validate.js';

export const notFoundError = () => new AppError(404, 'not_found', 'Not found');

export function idParam(req, name = 'id') {
  if (!isUuid(req.params[name])) throw notFoundError();
  return req.params[name];
}

export const handler = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err.code === '23505') {
      return next(
        new AppError(409, 'conflict', 'A record with the same unique value already exists')
      );
    }
    if (err.code === '23503') {
      return next(new AppError(409, 'conflict', 'Record is referenced by other data'));
    }
    if (err.code === '23514') {
      return next(new AppError(400, 'validation_error', 'Value violates a validation rule'));
    }
    next(err);
  }
};
