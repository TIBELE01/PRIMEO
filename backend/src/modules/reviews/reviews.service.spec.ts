jest.mock('../../common/utils/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../notifications/notifications.service', () => ({ notificationsService: { notify: jest.fn(async () => undefined) } }));
jest.mock('../media/media.service', () => ({ mediaService: {} }));
const mockPrisma: Record<string, any> = {
  booking: { findUnique: jest.fn() },
  review: {
    findUnique: jest.fn(async () => null),
    create: jest.fn(async (a: any) => ({ id: 'r1', ...a.data, author: { id: 'c1', firstName: 'Awa', lastName: 'K' } })),
    aggregate: jest.fn(async () => ({ _avg: { rating: 5 }, _count: 1 })),
    findMany: jest.fn(async () => []),
    count: jest.fn(async () => 0),
  },
  property: { update: jest.fn() },
};
jest.mock('../../database/prisma.service', () => ({ prisma: mockPrisma }));

import { reviewsService } from './reviews.service';

const day = 86_400_000;
const booking = (over: Record<string, unknown> = {}) => ({
  id: 'b1', clientId: 'c1', propertyId: 'p1', status: 'completed', endDate: new Date(Date.now() - day),
  property: { id: 'p1', ownerId: 'o1', title: 'Studio' }, ...over,
});

beforeEach(() => jest.clearAllMocks());

describe('Avis — règles de création', () => {
  it('séjour terminé : avis publié, lié à la réservation et à l’annonce, notes par critère', async () => {
    mockPrisma.booking.findUnique.mockResolvedValueOnce(booking());
    const r = await reviewsService.create('c1', { bookingId: 'b1', rating: 5, cleanlinessRating: 4, comment: 'Très bien' } as any);
    expect(r.status).toBe('published');
    expect(mockPrisma.review.create.mock.calls[0][0].data).toMatchObject({ bookingId: 'b1', propertyId: 'p1', authorId: 'c1', cleanlinessRating: 4 });
    expect(mockPrisma.property.update).toHaveBeenCalled();
  });

  it('réservation non terminée → 400', async () => {
    mockPrisma.booking.findUnique.mockResolvedValueOnce(booking({ status: 'confirmed' }));
    await expect(reviewsService.create('c1', { bookingId: 'b1', rating: 5 } as any)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('plus de 30 jours après le départ → 400', async () => {
    mockPrisma.booking.findUnique.mockResolvedValueOnce(booking({ endDate: new Date(Date.now() - 32 * day) }));
    await expect(reviewsService.create('c1', { bookingId: 'b1', rating: 5 } as any)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('autre client → 403 ; avis déjà laissé → 409', async () => {
    mockPrisma.booking.findUnique.mockResolvedValueOnce(booking());
    await expect(reviewsService.create('x', { bookingId: 'b1', rating: 5 } as any)).rejects.toMatchObject({ statusCode: 403 });
    mockPrisma.booking.findUnique.mockResolvedValueOnce(booking());
    mockPrisma.review.findUnique.mockResolvedValueOnce({ id: 'r0' });
    await expect(reviewsService.create('c1', { bookingId: 'b1', rating: 5 } as any)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('Avis — reçus par le professionnel', () => {
  it('liste les avis publiés de toutes ses annonces, avec auteur, annonce et réponse', async () => {
    mockPrisma.review.findMany.mockResolvedValueOnce([
      { id: 'r1', rating: 5, comment: 'Top', createdAt: new Date(), responseFromProfessional: null,
        author: { id: 'c1', firstName: 'Awa', lastName: 'K' }, property: { id: 'p1', title: 'Studio' }, media: [] },
    ]);
    mockPrisma.review.count.mockResolvedValueOnce(1);
    const res = await reviewsService.listReceived('o1', {});
    expect(mockPrisma.review.findMany.mock.calls[0][0].where).toEqual({ status: 'published', property: { ownerId: 'o1' } });
    expect(res.total).toBe(1);
    expect(res.reviews[0]).toMatchObject({ reviewer: { firstName: 'Awa' }, propertyId: 'p1', propertyName: 'Studio', reply: null });
  });
});
