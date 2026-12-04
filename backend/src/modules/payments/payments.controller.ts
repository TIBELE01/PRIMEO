// Payments controller
import { Request, Response, NextFunction } from 'express';
import { paymentsService } from './payments.service';

export async function initiatePayment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await paymentsService.initiate(req.user!.sub, req.body);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function getPaymentStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await paymentsService.getStatus(req.params.transactionId);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

// Le payload brut du prestataire de paiement reste interne : jamais renvoyé au client
function stripWebhookPayload<T>(list: T[]): T[] {
  return list.map((t) => {
    if (!t || typeof t !== 'object') return t;
    const { webhookPayload: _omit, ...rest } = t as Record<string, unknown>;
    return rest as T;
  });
}

export async function listMyTransactions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await paymentsService.listForUser(req.user!.sub, req.query as never) as unknown as Record<string, unknown>;
    if (Array.isArray(result?.['transactions'])) result['transactions'] = stripWebhookPayload(result['transactions'] as unknown[]);
    if (Array.isArray(result?.['data'])) result['data'] = stripWebhookPayload(result['data'] as unknown[]);
    res.json(result);
  } catch (err) {
    next(err);
  }
}
