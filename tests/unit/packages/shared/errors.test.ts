import { runInNewContext } from 'node:vm';
import { AppError, badRequest, getErrorMessage } from '@snaglet/shared/utils/errors';
import { ErrorCode } from '@snaglet/shared/types/error';

describe('getErrorMessage', () => {
  it('should extract message from Error instance', () => {
    expect(getErrorMessage(new Error('oops'))).toBe('oops');
  });

  it('should return the string itself when thrown as a string', () => {
    expect(getErrorMessage('network failure')).toBe('network failure');
  });

  it('should return the fallback for non-Error objects', () => {
    expect(getErrorMessage({ code: 42 }, 'Unknown')).toBe('Unknown');
  });

  it('should return the fallback for null', () => {
    expect(getErrorMessage(null, 'Something went wrong')).toBe('Something went wrong');
  });

  it('should return the fallback for undefined', () => {
    expect(getErrorMessage(undefined, 'fail')).toBe('fail');
  });

  it('should use default fallback when none provided', () => {
    expect(getErrorMessage(42)).toBe('An unexpected error occurred');
  });
});

describe('cross-realm and empty messages', () => {
  it('reads cross-realm Error', () =>
    expect(getErrorMessage(runInNewContext("new Error('remote')"))).toBe('remote'));
  it('reads serialized error', () =>
    expect(getErrorMessage({ message: 'serialized' })).toBe('serialized'));
  it('falls back for empty Error', () =>
    expect(getErrorMessage(new Error(''), 'fallback')).toBe('fallback'));
  it('falls back for empty object message', () =>
    expect(getErrorMessage({ message: '' }, 'fallback')).toBe('fallback'));
});

describe('badRequest', () => {
  it('returns an AppError with the validation code and 400 status', () => {
    const error = badRequest('name is required');
    expect(error).toBeInstanceOf(AppError);
    expect(error.message).toBe('name is required');
    expect(error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(error.statusCode).toBe(400);
    expect(error.isOperational).toBe(true);
  });

  it('keeps distinct messages distinct', () => {
    expect(badRequest('a').message).toBe('a');
    expect(badRequest('b').message).toBe('b');
  });
});
