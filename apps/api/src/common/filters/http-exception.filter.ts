import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

export interface StandardApiError {
  success: false;
  statusCode: number;
  error: {
    code: string;
    message: string;
    details?: any;
  };
  timestamp: string;
  path: string;
  correlationId?: string;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let errorCode = 'INTERNAL_SERVER_ERROR';
    let errorMessage = 'Terjadi kesalahan internal pada server';
    let details: any = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();

      if (typeof res === 'string') {
        errorMessage = res;
      } else if (typeof res === 'object' && res !== null) {
        const obj = res as Record<string, any>;
        errorMessage = obj.message || obj.error || exception.message;
        errorCode = obj.error || this.mapStatusToErrorCode(status);
        if (Array.isArray(obj.message)) {
          // Class-validator error array
          details = obj.message;
          errorMessage = obj.message[0] || 'Validasi masukan gagal';
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        `[Unhandled Error] ${exception.message}`,
        exception.stack,
        request.url,
      );
    }

    const correlationId =
      (request.headers['x-correlation-id'] as string) ||
      (request as any).correlationId;

    const formattedMessage = Array.isArray(errorMessage) ? errorMessage.join(', ') : errorMessage;

    const errorPayload = {
      success: false,
      statusCode: status,
      message: formattedMessage,
      error: {
        code: errorCode,
        message: formattedMessage,
        ...(details ? { details } : {}),
      },
      timestamp: new Date().toISOString(),
      path: request.url,
      ...(correlationId ? { correlationId } : {}),
    };

    response.status(status).json(errorPayload);
  }

  private mapStatusToErrorCode(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'BAD_REQUEST';
      case HttpStatus.UNAUTHORIZED:
        return 'UNAUTHORIZED';
      case HttpStatus.FORBIDDEN:
        return 'FORBIDDEN';
      case HttpStatus.NOT_FOUND:
        return 'NOT_FOUND';
      case HttpStatus.CONFLICT:
        return 'CONFLICT';
      case HttpStatus.UNPROCESSABLE_ENTITY:
        return 'UNPROCESSABLE_ENTITY';
      case HttpStatus.TOO_MANY_REQUESTS:
        return 'TOO_MANY_REQUESTS';
      default:
        return 'SERVER_ERROR';
    }
  }
}
