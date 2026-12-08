// Reviews service — multi-criteria ratings, 7-day edit/delete window, professional replies
import { prisma } from '../../database/prisma.service';
import { HttpError } from '../../common/handlers/http-error.handler';
import { notificationsService } from '../notifications/notifications.service';
import { logger } from '../../common/utils/logger';
import { mediaService } from '../media/media.service';
import { cloudinaryPaths } from '../../config/cloudinary-paths';
import { CreateReviewInput, UpdateReviewInput } from './dto/review.dto';

const EDIT_WINDOW_DAYS = 7;
/** Délai pour laisser un avis après le départ (annoncé dans l'email d'invitation) */
export const REVIEW_WINDOW_DAYS = 30;

async function recalculatePropertyRating(propertyId: string): Promise<void> {
  const agg = await prisma.review.aggregate({
    where: { propertyId, status: 'published' },
    _avg: { rating: true },
    _count: true,
  });
  await prisma.property.update({
    where: { id: propertyId },
    data: {
      rating: agg._avg.rating ?? 0,
      reviewCount: agg._count,
    },
  });
}

export const reviewsService = {
  async create(authorId: string, input: CreateReviewInput) {
    const booking = await prisma.booking.findUnique({
      where: { id: input.bookingId },
      include: { property: { select: { id: true, ownerId: true, title: true } } },
    });
    if (!booking) throw new HttpError(404, 'Réservation introuvable');
    if (booking.clientId !== authorId) throw new HttpError(403, 'Vous n\'êtes pas l\'auteur de cette réservation');
    if (booking.status !== 'completed') throw new HttpError(400, 'Vous ne pouvez noter qu\'une réservation terminée');
    if (Date.now() - new Date(booking.endDate).getTime() > (REVIEW_WINDOW_DAYS + 1) * 86_400_000) {
      throw new HttpError(400, `Le délai pour laisser un avis (${REVIEW_WINDOW_DAYS} jours après le départ) est dépassé`);
    }

    const existing = await prisma.review.findUnique({ where: { bookingId: input.bookingId } });
    if (existing) throw new HttpError(409, 'Vous avez déjà soumis un avis pour cette réservation');

    const now = new Date();
    const review = await prisma.review.create({
      data: {
        bookingId: input.bookingId,
        propertyId: booking.propertyId,
        authorId,
        rating: input.rating,
        cleanlinessRating: input.cleanlinessRating,
        communicationRating: input.communicationRating,
        accuracyRating: input.accuracyRating,
        locationRating: input.locationRating,
        valueRating: input.valueRating,
        cuisineRating: input.cuisineRating,
        serviceRating: input.serviceRating,
        ambianceRating: input.ambianceRating,
        comment: input.comment,
        status: 'published',
        publishedAt: now,
      },
      include: {
        author: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } },
      },
    });

    await recalculatePropertyRating(booking.propertyId);

    notificationsService.notify({
      type: 'review_received',
      recipientId: booking.property.ownerId,
      data: {
        propertyTitle: booking.property.title,
        rating: input.rating,
        senderName: review.author.firstName + ' ' + review.author.lastName,
      },
    }).catch((err) => logger.warn('Notify review_received failed', err));

    return review;
  },

  async update(reviewId: string, authorId: string, input: UpdateReviewInput) {
    const review = await prisma.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new HttpError(404, 'Avis introuvable');
    if (review.authorId !== authorId) throw new HttpError(403, 'Vous n\'êtes pas l\'auteur de cet avis');

    const cutoff = new Date(review.createdAt.getTime() + EDIT_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    if (new Date() > cutoff) {
      throw new HttpError(400, 'La fenêtre de modification de 7 jours est écoulée');
    }

    const updated = await prisma.review.update({
      where: { id: reviewId },
      data: {
        ...(input.rating !== undefined && { rating: input.rating }),
        ...(input.cleanlinessRating !== undefined && { cleanlinessRating: input.cleanlinessRating }),
        ...(input.communicationRating !== undefined && { communicationRating: input.communicationRating }),
        ...(input.accuracyRating !== undefined && { accuracyRating: input.accuracyRating }),
        ...(input.locationRating !== undefined && { locationRating: input.locationRating }),
        ...(input.valueRating !== undefined && { valueRating: input.valueRating }),
        ...(input.cuisineRating !== undefined && { cuisineRating: input.cuisineRating }),
        ...(input.serviceRating !== undefined && { serviceRating: input.serviceRating }),
        ...(input.ambianceRating !== undefined && { ambianceRating: input.ambianceRating }),
        ...(input.comment !== undefined && { comment: input.comment }),
      },
      include: {
        author: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } },
      },
    });

    await recalculatePropertyRating(review.propertyId);
    return updated;
  },

  async delete(reviewId: string, authorId: string) {
    const review = await prisma.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new HttpError(404, 'Avis introuvable');
    if (review.authorId !== authorId) throw new HttpError(403, 'Vous n\'êtes pas l\'auteur de cet avis');

    const cutoff = new Date(review.createdAt.getTime() + EDIT_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    if (new Date() > cutoff) {
      throw new HttpError(400, 'La fenêtre de suppression de 7 jours est écoulée');
    }

    const propertyId = review.propertyId;
    await prisma.review.delete({ where: { id: reviewId } });
    await recalculatePropertyRating(propertyId);
  },

  async getForProperty(propertyId: string, query: { page?: string; limit?: string; rating?: string }) {
    const page = Math.max(1, parseInt(query.page ?? '1') || 1);
    const limit = Math.min(Math.max(1, parseInt(query.limit ?? '20') || 20), 50);
    // Filtre par note (1 à 5) ; ignoré si absent ou invalide
    const ratingFilter = Number(query.rating);
    const rating = Number.isInteger(ratingFilter) && ratingFilter >= 1 && ratingFilter <= 5 ? ratingFilter : undefined;
    const where = { propertyId, status: 'published' as const, ...(rating ? { rating } : {}) };

    const [reviews, total, byRating] = await Promise.all([
      prisma.review.findMany({
        where,
        include: {
          author: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } },
          media: true,
        },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { publishedAt: 'desc' },
      }),
      prisma.review.count({ where }),
      prisma.review.groupBy({
        by: ['rating'],
        where: { propertyId, status: 'published' },
        _count: { _all: true },
      }),
    ]);

    // Répartition des notes (toutes notes confondues) pour les filtres de l'app
    const distribution: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    let sum = 0;
    let count = 0;
    for (const g of byRating) {
      const n = g._count._all;
      const k = String(Math.round(Number(g.rating)));
      if (k in distribution) distribution[k] += n;
      sum += Number(g.rating) * n;
      count += n;
    }

    return {
      reviews: reviews.map((r) => ({
        ...r,
        // Mobile compatibility: map Prisma field names to API field names
        reviewer: r.author,
        reply: r.responseFromProfessional ?? null,
      })),
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
      rating: rating ?? null,
      distribution,
      average: count ? Math.round((sum / count) * 10) / 10 : 0,
      totalAll: count,
    };
  },

  /**
   * Avis publiés reçus sur toutes les annonces d'un professionnel (écran « Avis reçus »),
   * du plus récent au plus ancien, avec le titre de l'annonce concernée.
   */
  async listReceived(ownerId: string, query: { page?: string; limit?: string }) {
    const page = Math.max(1, parseInt(query.page ?? '1') || 1);
    const limit = Math.min(Math.max(1, parseInt(query.limit ?? '50') || 50), 100);
    const where = { status: 'published' as const, property: { ownerId } };

    const [reviews, total] = await Promise.all([
      prisma.review.findMany({
        where,
        include: {
          author: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } },
          property: { select: { id: true, title: true } },
          media: true,
        },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.review.count({ where }),
    ]);

    return {
      reviews: reviews.map((r) => ({
        ...r,
        reviewer: r.author,
        reply: r.responseFromProfessional ?? null,
        propertyId: r.property.id,
        propertyName: r.property.title,
      })),
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
    };
  },

  async listMine(authorId: string, query: { page?: string }) {
    const page = parseInt(query.page ?? '1');
    const limit = 20;

    const [reviews, total] = await Promise.all([
      prisma.review.findMany({
        where: { authorId },
        include: {
          property: { select: { id: true, title: true } },
        },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.review.count({ where: { authorId } }),
    ]);

    const now = new Date();
    return {
      reviews: reviews.map((r) => ({
        ...r,
        canEdit: now < new Date(r.createdAt.getTime() + EDIT_WINDOW_DAYS * 24 * 60 * 60 * 1000),
      })),
      total,
      page,
      limit,
    };
  },

  async uploadMedia(reviewId: string, authorId: string, file: Express.Multer.File) {
    const review = await prisma.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new HttpError(404, 'Avis introuvable');
    if (review.authorId !== authorId) throw new HttpError(403, 'Vous n\'êtes pas l\'auteur de cet avis');

    const count = await prisma.reviewMedia.count({ where: { reviewId } });
    if (count >= 3) throw new HttpError(400, 'Maximum 3 photos par avis');

    const result = await mediaService.upload(file, cloudinaryPaths.clientReviews(authorId));
    return prisma.reviewMedia.create({ data: { reviewId, url: result.optimizedUrl, publicId: result.publicId } });
  },

  async deleteMedia(mediaId: string, authorId: string) {
    const media = await prisma.reviewMedia.findUnique({
      where: { id: mediaId },
      include: { review: { select: { authorId: true } } },
    });
    if (!media) throw new HttpError(404, 'Média introuvable');
    if (media.review.authorId !== authorId) throw new HttpError(403, 'Vous n\'êtes pas l\'auteur de cet avis');

    if (media.publicId) await mediaService.delete(media.publicId).catch(() => null);
    await prisma.reviewMedia.delete({ where: { id: mediaId } });
    return { removed: true };
  },

  async adminHideReview(reviewId: string) {
    const review = await prisma.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new HttpError(404, 'Avis introuvable');
    await prisma.review.update({ where: { id: reviewId }, data: { status: 'hidden' } });
    await recalculatePropertyRating(review.propertyId);
    return { message: 'Avis masqué' };
  },

  async adminUnhideReview(reviewId: string) {
    const review = await prisma.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new HttpError(404, 'Avis introuvable');
    await prisma.review.update({ where: { id: reviewId }, data: { status: 'published' } });
    await recalculatePropertyRating(review.propertyId);
    return { message: 'Avis republié' };
  },

  async adminDeleteReview(reviewId: string) {
    const review = await prisma.review.findUnique({
      where: { id: reviewId },
      include: { media: true },
    });
    if (!review) throw new HttpError(404, 'Avis introuvable');
    const propertyId = review.propertyId;
    for (const m of review.media) {
      if (m.publicId) await mediaService.delete(m.publicId).catch(() => null);
    }
    await prisma.review.delete({ where: { id: reviewId } });
    await recalculatePropertyRating(propertyId);
    return { message: 'Avis supprimé' };
  },

  async addOwnerReply(reviewId: string, userId: string, reply: string) {
    const review = await prisma.review.findUnique({
      where: { id: reviewId },
      include: { property: true },
    });
    if (!review) throw new HttpError(404, 'Avis introuvable');
    if (review.property.ownerId !== userId) throw new HttpError(403, 'Vous n\'êtes pas le propriétaire de cette annonce');
    if (review.status !== 'published') throw new HttpError(400, 'Impossible de répondre à un avis non publié');

    const updated = await prisma.review.update({
      where: { id: reviewId },
      data: { responseFromProfessional: reply },
    });

    // Notifie l'auteur de l'avis que le professionnel a répondu.
    notificationsService.notify({
      type: 'review_reply',
      recipientId: review.authorId,
      data: {
        propertyTitle: review.property.title,
        replyText: reply,
      },
    }).catch((err) => logger.warn('Notify review_reply failed', err));

    return updated;
  },
};
