import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { ErrorCode, SilkyError } from '@silky/common';

@Catch()
export class SilkyExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (exception instanceof SilkyError) {
      const status =
        exception.code === ErrorCode.INSUFFICIENT_STOCK
          ? HttpStatus.CONFLICT
          : HttpStatus.BAD_REQUEST;
      response.status(status).json({
        code: exception.code,
        message: exception.message,
        details: exception.details,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const message =
        typeof body === 'string'
          ? body
          : ((body as { message?: string | string[] }).message ?? exception.message);
      response.status(status).json({
        code: ErrorCode.VALIDATION_FAILED,
        message: Array.isArray(message) ? message.join('; ') : message,
      });
      return;
    }

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: ErrorCode.INTERNAL,
      message: 'Internal server error',
    });
  }
}
