// Tests de la clôture automatique : seules les réservations confirmées dont le départ est passé
// sont terminées, et la récompense de parrainage est déclenchée une fois par client.
jest.mock('../common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../modules/referrals/referrals.service', () => ({
  referralsService: { triggerReward: jest.fn(async () => undefined) },
}));
jest.mock('../config/env.config', () => ({ env: { FRONTEND_URL: 'https://app.primeo.ci' } }));
const mockNotify = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('../modules/notifications/notifications.service', () => ({
  notificationsService: { notify: (...a: unknown[]) => mockNotify(...a) },
}));
const mockPrisma: Record<string, any> = {
  booking: { findMany: jest.fn(), updateMany: jest.fn() },
  notification: { findFirst: jest.fn() },
};
jest.mock('../database/prisma.service', () => ({ prisma: mockPrisma }));

import { runBookingCompletion, sendReviewInvitations } from './booking-completion.job';
import { referralsService } from '../modules/referrals/referrals.service';

beforeEach(() => jest.clearAllMocks());

describe('runBookingCompletion', () => {
  it('termine les réservations confirmées dont le départ est antérieur à aujourd\'hui', async () => {
    mockPrisma.booking.findMany.mockResolvedValue([
      { id: 'b1', clientId: 'c1' }, { id: 'b2', clientId: 'c1' }, { id: 'b3', clientId: 'c2' },
    ]);
    mockPrisma.booking.updateMany.mockResolvedValue({ count: 3 });

    const res = await runBookingCompletion(new Date('2026-07-10T12:00:00Z'));

    expect(res).toEqual({ completed: 3 });
    const where = mockPrisma.booking.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('confirmed');
    expect(where.endDate.lt).toEqual(new Date('2026-07-10T00:00:00Z'));
    expect(mockPrisma.booking.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['b1', 'b2', 'b3'] }, status: 'confirmed' },
      data: { status: 'completed' },
    });
    expect(referralsService.triggerReward).toHaveBeenCalledTimes(2); // une fois par client
  });

  it('ne fait rien quand aucune réservation n\'est échue', async () => {
    mockPrisma.booking.findMany.mockResolvedValue([]);
    expect(await runBookingCompletion()).toEqual({ completed: 0 });
    expect(mockPrisma.booking.updateMany).not.toHaveBeenCalled();
  });
});

describe('sendReviewInvitations — email d’invitation à laisser un avis', () => {
  const b = (id: string, type = 'residence') => ({
    id, clientId: 'c1', propertyId: 'p1', endDate: new Date('2026-07-09T00:00:00Z'),
    property: { title: 'Studio Marcory', propertyType: type },
  });

  it('séjours terminés, départ passé, sans avis : une invitation avec lien direct vers le formulaire', async () => {
    mockPrisma.booking.findMany.mockResolvedValue([b('b1')]);
    mockPrisma.notification.findFirst.mockResolvedValue(null);
    const n = await sendReviewInvitations(new Date('2026-07-10T03:30:00Z'));
    expect(n).toBe(1);
    const where = mockPrisma.booking.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ status: 'completed', review: null });
    expect(where.endDate.lt).toEqual(new Date('2026-07-10T00:00:00Z'));
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({
      type: 'review_request', recipientId: 'c1',
      data: expect.objectContaining({ bookingId: 'b1', reviewUrl: 'https://app.primeo.ci/bookings/b1/review', kind: 'stay' }),
    }));
  });

  it('jamais deux invitations pour la même réservation', async () => {
    mockPrisma.booking.findMany.mockResolvedValue([b('b1')]);
    mockPrisma.notification.findFirst.mockResolvedValue({ id: 'n1' });
    expect(await sendReviewInvitations(new Date('2026-07-10T03:30:00Z'))).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('restaurant : libellé « repas »', async () => {
    mockPrisma.booking.findMany.mockResolvedValue([b('b2', 'restaurant')]);
    mockPrisma.notification.findFirst.mockResolvedValue(null);
    await sendReviewInvitations(new Date('2026-07-10T03:30:00Z'));
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ kind: 'restaurant' }) }));
  });

  it('une seule invitation par client et par passage (séjour le plus récent)', async () => {
    mockPrisma.booking.findMany.mockResolvedValue([b('b1'), b('b2'), { ...b('b3'), clientId: 'c2' }]);
    mockPrisma.notification.findFirst.mockResolvedValue(null);
    expect(await sendReviewInvitations(new Date('2026-07-10T03:30:00Z'))).toBe(2);
    expect(mockNotify.mock.calls.map((c: any[]) => c[0].data.bookingId)).toEqual(['b1', 'b3']);
    expect(mockPrisma.booking.findMany.mock.calls[0][0].orderBy).toEqual({ endDate: 'desc' });
  });
});
