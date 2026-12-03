import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../common/public.decorator.js';
import { REQUIRED_PERMISSIONS_KEY } from '../common/permissions.decorator.js';
import type { RequestActor } from '../common/request-context.js';

function hasPermission(granted: string[], required: string): boolean {
  if (granted.includes(required)) {
    return true;
  }
  const [resource] = required.split(':');
  if (resource && granted.includes(`${resource}:manage`)) {
    return true;
  }
  return false;
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const required =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    if (required.length === 0) {
      return true;
    }

    // Guards run before RequestContextInterceptor — read passport user from the request.
    const request = context.switchToHttp().getRequest<{ user?: RequestActor }>();
    const actor = request.user;
    if (!actor) {
      throw new UnauthorizedException('Authentication context is missing');
    }

    const missing = required.filter((code) => !hasPermission(actor.permissions, code));
    if (missing.length > 0) {
      throw new ForbiddenException({
        message: 'Insufficient permissions',
        missing,
      });
    }

    return true;
  }
}
