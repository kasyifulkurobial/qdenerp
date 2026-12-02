import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { randomUUID } from 'crypto';
import { Request, Response } from 'express';

export const CORRELATION_ID_HEADER = 'x-correlation-id';

@Injectable()
export class CorrelationIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    // A caller's id is kept only when it is a short plain token: an unbounded value would land in the response header and every log line
    const incomingId = req.headers[CORRELATION_ID_HEADER] as string;
    const correlationId = typeof incomingId === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(incomingId) ? incomingId : randomUUID();

    (req as any).correlationId = correlationId;
    res.setHeader(CORRELATION_ID_HEADER, correlationId);

    return next.handle();
  }
}
