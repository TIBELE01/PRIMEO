// Contrôleurs des frais de transaction (espace pro + administration).
import type { Request, Response, NextFunction } from 'express';
import { AccountType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../database/prisma.service';
import { HttpError } from '../../common/handlers/http-error.handler';
import { transactionFeesService } from './transaction-fees.service';

function paging(req: Request, def = 20) {
  const page = Math.max(1, parseInt(String(req.query['page'] ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query['limit'] ?? String(def)), 10) || def));
  return { page, limit };
}

const wrap = (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

// Seul un Super Admin modifie les tarifs et la répartition des frais.
async function assertSuperAdmin(req: Request): Promise<string> {
  const me = await prisma.user.findUnique({ where: { id: req.user!.sub }, select: { accountType: true, adminRole: true } });
  if (!me || me.accountType !== AccountType.admin) throw new HttpError(403, 'Accès réservé aux administrateurs');
  if ((me.adminRole ?? 'super_admin') !== 'super_admin') throw new HttpError(403, 'Action réservée au Super Admin');
  return req.user!.sub;
}

const reason = z.string().trim().min(5, 'Indiquez le motif de la modification (5 caractères minimum)').max(500);
const percent = z.number().min(0).max(50);
const fixedFee = z.number().int().min(0).max(100_000);
const matchKeys = z.array(z.string().trim().min(1).max(60)).max(30);

export const CreateFeeRateDto = z.object({
  code: z.string().trim().min(2).max(40),
  label: z.string().trim().min(2).max(80),
  provider: z.string().trim().min(2).max(60),
  methodType: z.enum(['mobile_money', 'card', 'other']),
  percent,
  fixedFee,
  matchKeys: matchKeys.optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  verified: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
  reason,
});

export const UpdateFeeRateDto = CreateFeeRateDto.omit({ code: true }).partial().extend({ reason });

export const UpdateFeeCategoryDto = z.object({ bearer: z.enum(['primeo', 'professional']), reason });

// ── Pro ──────────────────────────────────────────────────────────────────────
export const getProFeeOverview = wrap(async (req, res) => {
  const [grid, summary] = await Promise.all([
    transactionFeesService.publicGrid(),
    transactionFeesService.proSummary(req.user!.sub),
  ]);
  res.json({ data: { ...grid, summary } });
});

export const getProFeeHistory = wrap(async (req, res) => {
  const { page, limit } = paging(req);
  res.json(await transactionFeesService.proHistory(req.user!.sub, page, limit));
});

// ── Admin ────────────────────────────────────────────────────────────────────
export const adminGetFeeOverview = wrap(async (_req, res) => {
  res.json({ data: await transactionFeesService.adminOverview() });
});

export const adminGetFeeTransactions = wrap(async (req, res) => {
  const { page, limit } = paging(req, 30);
  res.json(await transactionFeesService.adminTransactions(page, limit));
});

export const adminGetFeeHistory = wrap(async (req, res) => {
  const { page, limit } = paging(req, 30);
  res.json(await transactionFeesService.history(page, limit));
});

export const adminCreateFeeRate = wrap(async (req, res) => {
  const adminId = await assertSuperAdmin(req);
  res.status(201).json({ data: await transactionFeesService.createRate(req.body, adminId) });
});

export const adminUpdateFeeRate = wrap(async (req, res) => {
  const adminId = await assertSuperAdmin(req);
  res.json({ data: await transactionFeesService.updateRate(req.params['id']!, req.body, adminId) });
});

export const adminUpdateFeeCategory = wrap(async (req, res) => {
  const adminId = await assertSuperAdmin(req);
  res.json({ data: await transactionFeesService.updateCategory(req.params['code']!, req.body, adminId) });
});
