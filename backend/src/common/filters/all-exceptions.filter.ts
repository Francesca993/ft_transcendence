import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { ErrorResponse } from '../dto/error-response.dto.js';

// Every error leaves the API as { statusCode, code, message, details? }.
// A domain error carries its own code: throw new NotFoundException({ code: 'TASK_NOT_FOUND', message: '...' }).
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const body = this.toResponse(exception);
    if (body.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }
    host.switchToHttp().getResponse<Response>().status(body.statusCode).json(body);
  }

  private toResponse(exception: unknown): ErrorResponse {
    if (!(exception instanceof HttpException)) {
      const statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
      return { statusCode, code: HttpStatus[statusCode], message: 'Internal server error' };
    }
    const statusCode = exception.getStatus();
    const response = exception.getResponse();
    const custom: { code?: string; details?: string[] } = typeof response === 'object' ? response : {};
    return {
      statusCode,
      code: custom.code ?? HttpStatus[statusCode] ?? 'ERROR',
      message: exception.message,
      ...(custom.details && { details: custom.details }),
    };
  }
}
