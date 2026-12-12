// Tests — frais de transaction enregistrés à la validation d'un paiement Genius Pay :
// instantané figé (catégorie, payeur, moyen, frais, net), écrit une seule fois.

jest.mock('../../../common/utils/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../../../common/utils/mailer', () => ({
  sendBookingConfirmationEmail: jest.fn(async () => undefined),
  sendTemplateEmail: jest.fn(async () => undefined),
  sendBookingInvoiceEmail: jest.fn(async () => undefined),
}));
jest.mock('../../../common/utils/push', () => ({ sendPushNotification: jest.fn(async () => undefined) }));
jest.mock('../../../common/utils/sms', () => ({ sendSms: jest.fn(async () => undefined) }));
jest.mock('../../../config/brevo.config', () => ({ brevoConfig: { templates: { bookingConfirmation: 3, bookingCancellation: 4, bookingConfirmationPro: 5 } } }));
jest.mock('../../../config/env.config', () => ({ env: { FRONTEND_URL: 'http://app.test' } }));
jest.mock('../../boosts/boosts.service', () => ({ boostsService: { activatePaidBoost: jest.fn(async () => undefined) } }));
jest.mock('../../subscriptions/subscriptions.service', () => ({ subscriptionsService: { applyPaidPlanChange: jest.fn(async () => undefined), activatePurchasedSlots: jest.fn(async () => undefined), applyRenewalPayment: jest.fn(async () => undefined) } }));
jest.mock('../../referrals/referrals.service', () => ({ referralsService: { triggerReward: jest.fn(async () => undefined) } }));
jest.mock('../../analytics/analytics.service', () => ({ analyticsService: { generateMarketReport: jest.fn() } }));
jest.mock('../../../common/utils/invoice', () => ({ generateAndUploadBookingInvoice: jest.fn(async () => 'https://cdn/i.pdf'), formatBookingInvoiceRef: jest.fn(() => 'FAC-TEST') }));
jest.mock('../../messaging/messaging.service', () => ({ messagingService: { saveAutoBookingMessage: jest.fn(async () => ({})) } }));

const mockReleaseCredits = jest.fn(async () => ({ walletRefunded: 0, promoReleased: false }));
jest.mock('../../bookings/services/booking-credits.service', () => ({
  bookingCreditsService: { release: (...a: unknown[]) => mockReleaseCredits(...(a as [])) },
}));
const mockWalletCredit = jest.fn(async () => 0);
jest.mock('../../wallets/wallets.service', () => ({
  walletService: { credit: (...a: unknown[]) => mockWalletCredit(...(a as [])) },
}));
const mockFindOverlapping = jest.fn();
const mockLock = jest.fn(async () => undefined);
jest.mock('../../../database/repositories/booking.repository', () => ({
  bookingRepository: {
    findOverlapping: (...a: unknown[]) => mockFindOverlapping(...a),
    lockPropertyCalendar: (...a: unknown[]) => mockLock(...(a as [])),
  },
}));

// Client transactionnel simulé
let bookingStatus = 'pending_payment';
let propertyType = 'residence';
let claimCount = 1;
const txClient = {
  transaction: {
    updateMany: jest.fn(async () => ({ count: claimCount })),
    create: jest.fn(async () => ({})),
  },
  booking: {
    findUnique: jest.fn(async ({ select }: { select: Record<string, unknown> }) =>
      'status' in select
        ? { status: bookingStatus }
        : {
            clientId: 'c1', propertyId: 'p1',
            startDate: new Date('2026-09-01'), endDate: new Date('2026-09-04'),
            property: { propertyType },
          }),
    update: jest.fn(async () => ({})),
  },
  property: { update: jest.fn(async () => ({})) },
};
const RATES = [
  { code: 'wave', label: 'Wave', percent: 2.5, fixedFee: 100, matchKeys: ['wave'], isActive: true, isDefault: false, sortOrder: 1 },
  { code: 'paystack_momo', label: 'MTN / Orange', percent: 4.5, fixedFee: 100, matchKeys: ['mtn', 'orange_money', 'paystack'], isActive: true, isDefault: false, sortOrder: 2 },
  { code: 'card_stripe', label: 'Carte Stripe', percent: 6, fixedFee: 100, matchKeys: ['card:stripe'], isActive: true, isDefault: false, sortOrder: 3 },
];
const CATEGORIES = [
  ['abonnement', 'primeo'], ['renouvellement', 'primeo'], ['boost', 'primeo'], ['publication_supplementaire', 'primeo'],
  ['reservation_hotel', 'professional'], ['reservation_logement', 'professional'],
  ['reservation_restaurant', 'professional'], ['reservation_immobilier', 'professional'],
].map(([code, bearer], i) => ({ code, bearer, sortOrder: i }));

const mockPrisma: Record<string, any> = {
  transactionFeeRate: { findMany: jest.fn(async () => RATES) },
  transactionFeeCategory: { findMany: jest.fn(async () => CATEGORIES) },
  booking: {
    findUnique: jest.fn(async ({ select }: { select: Record<string, unknown> }) =>
      select && 'property' in select && !('clientId' in select) ? { property: { propertyType } } : null),
    update: jest.fn(async () => ({})),
  },
  notification: { create: jest.fn(async () => ({})) },
  availability: { upsert: jest.fn(async () => ({})) },
  $transaction: jest.fn(async (cb: any) => cb(txClient)),
};
jest.mock('../../../database/prisma.service', () => ({ prisma: mockPrisma }));

import { processSuccessfulPayment, handlePaymentSuccess } from './genius-pay.handler';

const tx = (over: Record<string, unknown> = {}) =>
  ({ id: 'tx-1', status: 'initiated', type: 'client_payment', bookingId: 'bk-1', amount: 10000,
     geniusPayTransactionId: 'MTX-1', webhookReceived: false, notes: null, ...over }) as never;

const claimData = () => (txClient.transaction.updateMany.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;

beforeEach(() => {
  jest.clearAllMocks();
  bookingStatus = 'pending_payment';
  propertyType = 'hotel';
  claimCount = 1;
  mockFindOverlapping.mockResolvedValue([]);
});

describe('Frais de transaction à la validation du paiement', () => {
  it('réservation d’hôtel, Wave, frais réels communiqués par Genius Pay → instantané « geniuspay », payeur professionnel', async () => {
    await processSuccessfulPayment(tx(), 10000, {
      reference: 'MTX-1', amount: 10000, fees: 350, net_amount: 9650, payment_method: 'mobile_money', provider: 'wave',
    });
    expect(claimData()).toMatchObject({
      status: 'success', feeCategory: 'reservation_hotel', feeBearer: 'professional', processingMethod: 'wave',
      processingFee: 350, processingNet: 9650, processingFeeSource: 'geniuspay', processingRawMethod: 'mobile_money/wave',
    });
    expect(claimData()['processingFeeAt']).toBeInstanceOf(Date);
  });

  it('réservation de restaurant, Orange Money, sans frais communiqués → estimation par la grille', async () => {
    propertyType = 'restaurant';
    await processSuccessfulPayment(tx({ amount: 20000 }), 20000, undefined, { paymentMethod: 'mobile_money', provider: 'orange_money' });
    expect(claimData()).toMatchObject({ feeCategory: 'reservation_restaurant', feeBearer: 'professional', processingFee: 1000, processingNet: 19000, processingFeeSource: 'grille' });
  });

  it('réservation immobilière, carte Stripe → professionnel', async () => {
    propertyType = 'immobilier_location';
    await processSuccessfulPayment(tx({ amount: 150000 }), 150000, { reference: 'MTX-1', payment_method: 'card', provider: 'stripe' });
    expect(claimData()).toMatchObject({ feeCategory: 'reservation_immobilier', feeBearer: 'professional', processingMethod: 'card_stripe', processingFee: 9100, processingNet: 140900 });
  });

  it('abonnement payé par Wave → frais à la charge de Primeo, aucun montant client modifié', async () => {
    await processSuccessfulPayment(tx({ type: 'subscription_payment', bookingId: null, notes: 'upgrade:business:full' }), 10000, { reference: 'MTX-1', provider: 'wave' });
    expect(claimData()).toMatchObject({ feeCategory: 'abonnement', feeBearer: 'primeo', processingFee: 350 });
    expect(claimData()).not.toHaveProperty('amount');
  });

  it('boost payé par MTN → Primeo', async () => {
    await processSuccessfulPayment(tx({ type: 'boost_purchase', bookingId: null, amount: 2000, notes: 'prop-1' }), 2000, { reference: 'MTX-1', provider: 'mtn' });
    expect(claimData()).toMatchObject({ feeCategory: 'boost', feeBearer: 'primeo', processingFee: 190, processingNet: 1810 });
  });

  it('publication supplémentaire → Primeo', async () => {
    await processSuccessfulPayment(tx({ type: 'subscription_payment', bookingId: null, amount: 1500, notes: 'extra_slots:3' }), 1500, { reference: 'MTX-1', provider: 'wave' });
    expect(claimData()).toMatchObject({ feeCategory: 'publication_supplementaire', feeBearer: 'primeo', processingFee: 138 });
  });

  it('webhook (handlePaymentSuccess) : le moyen de paiement et les frais du corps sont utilisés', async () => {
    mockPrisma.transaction = { findFirst: jest.fn(async () => tx()) };
    await handlePaymentSuccess({ reference: 'MTX-1', amount: '10000.00', fees: '350.00', payment_method: 'mobile_money', provider: 'wave' });
    expect(claimData()).toMatchObject({ processingFee: 350, processingFeeSource: 'geniuspay' });
  });

  it('pas de double comptage : un paiement déjà validé n’est ni repris ni recalculé', async () => {
    await processSuccessfulPayment(tx({ status: 'success' }), 10000, { reference: 'MTX-1', provider: 'wave' });
    expect(txClient.transaction.updateMany).not.toHaveBeenCalled();
    claimCount = 0; // appel concurrent : la prise échoue → aucun effet
    await processSuccessfulPayment(tx(), 10000, { reference: 'MTX-1', provider: 'wave' });
    expect(txClient.booking.update).not.toHaveBeenCalled();
  });

  it('configuration des frais indisponible → le paiement est quand même validé (sans instantané)', async () => {
    mockPrisma.transactionFeeRate.findMany.mockRejectedValueOnce(new Error('db'));
    await processSuccessfulPayment(tx({ id: 'tx-2' }), 10000);
    expect(claimData()).toMatchObject({ status: 'success' });
  });
});
