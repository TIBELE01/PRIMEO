// Frais de transaction — espace professionnel (lecture de ses propres données uniquement).
import { Router } from 'express';
import { authenticate } from '../../common/middleware/jwt-auth.middleware';
import { authorize } from '../../common/middleware/roles.middleware';
import { getProFeeOverview, getProFeeHistory } from './transaction-fees.controller';

export const transactionFeesRouter = Router();

transactionFeesRouter.use(authenticate);
transactionFeesRouter.use(authorize('professional_hebergement', 'professional_hotel', 'professional_immobilier', 'restaurateur'));

transactionFeesRouter.get('/me', getProFeeOverview);
transactionFeesRouter.get('/me/history', getProFeeHistory);
