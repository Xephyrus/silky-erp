import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { RequestActor } from './request-context.js';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestActor => {
    const request = ctx.switchToHttp().getRequest<{ user: RequestActor }>();
    return request.user;
  },
);
