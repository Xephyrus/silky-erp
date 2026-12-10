import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import { resolveLocale } from '@silky/i18n';
import { LocaleContext, type RequestWithLocale } from './locale-context.js';

@Injectable()
export class LocaleMiddleware implements NestMiddleware {
  use(req: RequestWithLocale, _res: Response, next: NextFunction): void {
    const header = req.headers['accept-language'];
    const raw = Array.isArray(header) ? header[0] : header;
    const locale = resolveLocale(raw);
    req.silkyLocale = locale;
    LocaleContext.enter(locale);
    next();
  }
}
