import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { ErrorCode, SilkyError } from '@silky/common';
import {
  DEFAULT_LOCALE,
  ERROR_CODE_KEYS,
  isMessageKey,
  t,
  type Locale,
} from '@silky/i18n';
import { LocaleContext, type RequestWithLocale } from './locale-context.js';

@Catch()
export class SilkyExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithLocale>();
    const locale: Locale =
      request.silkyLocale ?? LocaleContext.currentLocale() ?? DEFAULT_LOCALE;

    if (exception instanceof SilkyError) {
      const status =
        exception.code === ErrorCode.INSUFFICIENT_STOCK
          ? HttpStatus.CONFLICT
          : HttpStatus.BAD_REQUEST;
      const key = ERROR_CODE_KEYS[exception.code] ?? 'errors.internal';
      response.status(status).json({
        code: exception.code,
        message: t(locale, key),
        details: exception.details,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const bodyObj =
        typeof body === 'object' && body !== null
          ? (body as {
              message?: string | string[];
              args?: Record<string, string | number>;
            })
          : null;
      const rawMessage =
        typeof body === 'string'
          ? body
          : (bodyObj?.message ?? exception.message);
      const args = bodyObj?.args;

      let message: string;
      if (Array.isArray(rawMessage)) {
        message = rawMessage.join('; ');
      } else if (typeof rawMessage === 'string' && isMessageKey(rawMessage)) {
        message = t(locale, rawMessage, args);
      } else if (status === HttpStatus.UNAUTHORIZED) {
        message = t(locale, 'errors.unauthorized');
      } else if (status === HttpStatus.FORBIDDEN) {
        message = t(locale, 'errors.forbidden');
      } else {
        message =
          typeof rawMessage === 'string' ? rawMessage : String(rawMessage);
      }

      response.status(status).json({
        code:
          status === HttpStatus.UNAUTHORIZED
            ? ErrorCode.UNAUTHORIZED
            : status === HttpStatus.FORBIDDEN
              ? ErrorCode.FORBIDDEN
              : ErrorCode.VALIDATION_FAILED,
        message,
      });
      return;
    }

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: ErrorCode.INTERNAL,
      message: t(locale, 'errors.internal'),
    });
  }
}
