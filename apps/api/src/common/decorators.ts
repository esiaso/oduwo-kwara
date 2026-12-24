import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { isRealDate, parseDate, today } from './dates.js';
import type { Role } from '@family/shared';
import { Transform } from 'class-transformer';
import { registerDecorator, type ValidationOptions } from 'class-validator';
import type { Actor } from './actor.js';

export const PUBLIC = 'route:public';
/** Anyone may call this route without signing in. */
export const Public = () => SetMetadata(PUBLIC, true);

export const PARTIAL_SESSION = 'route:partial-session';
/** Allowed after the password but before the two-factor code. */
export const AllowPartialSession = () => SetMetadata(PARTIAL_SESSION, true);

export const ROLES_KEY = 'route:roles';
/** The user needs at least one of these roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentActor = createParamDecorator(
  (_: unknown, context: ExecutionContext): Actor => context.switchToHttp().getRequest().actor,
);

/** Removes spaces around text and turns empty text into null. */
export const Trim = () =>
  Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim().replace(/[ \t]+/g, ' ');
    return trimmed === '' ? null : trimmed;
  });

/** A real calendar date written YYYY-MM-DD, not before 1800. */
export function IsCalendarDate(options: { notFuture?: boolean } = {}, validation?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isCalendarDate',
      target: target.constructor,
      propertyName,
      options: {
        message: options.notFuture ? 'Enter a real date that is not in the future' : 'Enter a real date',
        ...validation,
      },
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' &&
          isRealDate(value) &&
          value >= '1800-01-01' &&
          (!options.notFuture || parseDate(value) <= today()),
      },
    });
}

export const SIGNED = 'signed';
/** Called by another company's server. The route itself must check that company's signature. */
export const Signed = () => SetMetadata(SIGNED, true);
