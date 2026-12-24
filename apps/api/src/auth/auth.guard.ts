import type { Role } from '@family/shared';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { type Actor, hasRole } from '../common/actor.js';
import { PARTIAL_SESSION, PUBLIC, ROLES_KEY, SIGNED } from '../common/decorators.js';
import { AuthService } from './auth.service.js';

export const SESSION_COOKIE = 'family_session';

/**
 * Runs before every route. A route is closed unless it is marked @Public();
 * @Roles() narrows it further.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { actor?: Actor }>();
    const targets = [context.getHandler(), context.getClass()];

    if (this.reflector.getAllAndOverride<boolean>(SIGNED, targets)) return true;
    // Another website cannot add this header, so it cannot act through a signed-in browser.
    if (!['GET', 'HEAD'].includes(request.method) && !request.headers['x-requested-with']) {
      throw new ForbiddenException('This request did not come from the family website');
    }
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;

    const token: unknown = request.cookies?.[SESSION_COOKIE];
    const actor = typeof token === 'string' ? await this.auth.resolve(token, request.ip ?? null) : null;
    if (!actor) throw new UnauthorizedException('Please sign in');
    request.actor = actor;

    if (actor.stage !== 'FULL' && !this.reflector.getAllAndOverride<boolean>(PARTIAL_SESSION, targets)) {
      throw new UnauthorizedException('Finish signing in with your two-factor code');
    }
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    if (roles && !hasRole(actor, ...roles)) {
      throw new ForbiddenException('Your role does not allow this');
    }
    return true;
  }
}
