import { Transform } from 'class-transformer';

/**
 * Null-safe numeric coercion for DTO properties (query strings and JSON bodies).
 * `@Type(() => Number)` turns null and '' into 0, which silently passes `@Min(0)` checks; this keeps them as they are so
 * `@IsNumber()` rejects them (or `@IsOptional()` skips null/undefined).
 */
export const ToNumber = () =>
  Transform(({ value }: { value: unknown }) => (value === null || value === undefined || value === '' || typeof value === 'number' ? value : Number(value)));
