// Properties routes — search, CRUD, media, geo autocomplete, admin moderation
// IMPORTANT: specific paths must be registered BEFORE /:id to avoid shadowing
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { HttpError } from '../../common/handlers/http-error.handler';
import { restaurantRouter } from '../restaurant/restaurant.router';
import multer from 'multer';
import {
  listProperties,
  getProperty,
  recordPropertyEvent,
  createProperty,
  updateProperty,
  deleteProperty,
  publishProperty,
  getMyProperties,
  addressAutocomplete,
  signUpload,
  addMedia,
  deleteMedia,
  uploadMediaFile,
  setMediaType,
  list3dScenes,
  upload3dScene,
  updateScene3d,
  delete3dScene,
  duplicateProperty,
  suspendProperty,
  getPropertyStats,
  approveProperty,
  rejectProperty,
  expressPropertyInterest,
} from './properties.controller';

// Multer : mémoire tampon (pas de disque), 100 Mo max (vidéos)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });
// Multer dédié aux photos 360° : 10 Mo max après compression
const upload360 = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
// Photo / vidéo trop lourde : 413 explicite au lieu d'une erreur 500 générique
const uploadMedia: RequestHandler = (req, res, next) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return next(new HttpError(413, 'Fichier trop lourd (100 Mo maximum). Pour une vidéo, exportez-la en MP4 1080p puis réessayez.'));
    }
    return next(err as Error | undefined);
  });
};
// Photo 360° trop lourde : message explicite (413) au lieu d'une erreur 500 générique
const uploadScene360: RequestHandler = (req, res, next) => {
  upload360.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return next(new HttpError(413, 'Photo 360° trop lourde (10 Mo maximum). Exportez-la en JPEG 4096×2048 puis réessayez.'));
    }
    return next(err as Error | undefined);
  });
};
import { authenticate, optionalAuthenticate } from '../../common/middleware/jwt-auth.middleware';
import { authorize } from '../../common/middleware/roles.middleware';
import { requireKycApproved } from '../professional/middlewares/professional.middleware';
import { validate } from '../../common/validators/validation.middleware';
import { parseId } from '../../common/validators/parse-id.middleware';
import { PROFESSIONAL_ROLES } from '../../common/constants/roles';
import {
  CreatePropertyBody,
  UpdatePropertyDto,
  SearchPropertiesDto,
  AddMediaDto,
  RejectPropertyDto,
} from './dto/property.dto';

export const propertiesRouter = Router();

// ── Public routes ────────────────────────────────────────────────────────────

// Address autocomplete via Geoapify (API key stays on the server)
propertiesRouter.get('/autocomplete', addressAutocomplete);
// List / search
propertiesRouter.get('/', validate(SearchPropertiesDto, 'query'), listProperties);

// ── Authenticated routes ─────────────────────────────────────────────────────

// My listings (must be BEFORE /:id to avoid being caught by it)
propertiesRouter.get('/my/listings', authenticate, getMyProperties);

// Cloudinary signed upload (any authenticated user owning a property)
propertiesRouter.get('/media/sign', authenticate, signUpload);

// Create listing (professionals only)
propertiesRouter.post(
  '/',
  authenticate,
  authorize('professional_hebergement', 'professional_hotel', 'professional_immobilier', 'restaurateur'),
  requireKycApproved,
  validate(CreatePropertyBody),
  createProperty
);

// ── Admin moderation routes (before /:id to avoid shadowing) ─────────────────

propertiesRouter.post(
  '/:id/approve',
  authenticate,
  authorize('admin'),
  parseId,
  approveProperty
);
propertiesRouter.post(
  '/:id/reject',
  authenticate,
  authorize('admin'),
  parseId,
  validate(RejectPropertyDto),
  rejectProperty
);

// ── Property detail and mutations ────────────────────────────────────────────

// Public detail
// Fiche publique : authentification facultative (le propriétaire ou un admin voit aussi une
// annonce en attente / suspendue ; un visiteur n'accède qu'aux annonces actives)
propertiesRouter.get('/:id', parseId, optionalAuthenticate, getProperty);
// Statistiques d'annonce : vue de la fiche ou clic depuis une liste (public, auth facultative)
propertiesRouter.post(
  '/:id/events',
  parseId,
  optionalAuthenticate,
  validate(z.object({ type: z.enum(['view', 'click']), source: z.string().max(30).optional() })),
  recordPropertyEvent,
);

// Statistiques d'une annonce (propriétaire uniquement)
propertiesRouter.get('/:id/stats', authenticate, authorize(...PROFESSIONAL_ROLES), requireKycApproved, parseId, getPropertyStats);

// Immobilier : exprimer son intérêt pour un bien (client authentifié)
propertiesRouter.post('/:id/interest', authenticate, parseId, expressPropertyInterest);

// Propriétaire : suspendre une annonce active (professionnels uniquement)
propertiesRouter.post(
  '/:id/suspend',
  authenticate,
  authorize(...PROFESSIONAL_ROLES),
  requireKycApproved,
  parseId,
  suspendProperty
);

// Media management (owner only — professionnels)
// Upload fichier → Cloudinary (dossier primeo/properties/<propertyId>)
propertiesRouter.post('/:id/media/upload', authenticate, authorize(...PROFESSIONAL_ROLES), requireKycApproved, parseId, uploadMedia, uploadMediaFile);
// Type de média exclusif du bien — photos | video | threed (purge les autres types)
propertiesRouter.put('/:id/media-type', authenticate, authorize(...PROFESSIONAL_ROLES), requireKycApproved, parseId, setMediaType);
propertiesRouter.post('/:id/media', authenticate, authorize(...PROFESSIONAL_ROLES), requireKycApproved, parseId, validate(AddMediaDto), addMedia);
propertiesRouter.delete('/:id/media/:mediaId', authenticate, authorize(...PROFESSIONAL_ROLES), requireKycApproved, parseId, deleteMedia);

// Visite 3D — scènes panoramiques 360° (lecture publique, écriture Entreprise)
propertiesRouter.get('/:id/3d-scenes', parseId, list3dScenes);
propertiesRouter.post('/:id/3d-scenes', authenticate, authorize(...PROFESSIONAL_ROLES), requireKycApproved, parseId, uploadScene360, upload3dScene);
propertiesRouter.patch('/:id/3d-scenes/:sceneId', authenticate, authorize(...PROFESSIONAL_ROLES), requireKycApproved, parseId, updateScene3d);
propertiesRouter.delete('/:id/3d-scenes/:sceneId', authenticate, authorize(...PROFESSIONAL_ROLES), requireKycApproved, parseId, delete3dScene);

// Duplication d'annonce (brouillon)
propertiesRouter.post('/:id/duplicate', authenticate, authorize(...PROFESSIONAL_ROLES), requireKycApproved, parseId, duplicateProperty);

// Owner submits draft for review
propertiesRouter.post(
  '/:id/publish',
  authenticate,
  authorize('professional_hebergement', 'professional_hotel', 'professional_immobilier', 'restaurateur'),
  requireKycApproved,
  parseId,
  publishProperty
);

// Update (owner or admin)
propertiesRouter.patch(
  '/:id',
  authenticate,
  authorize('professional_hebergement', 'professional_hotel', 'professional_immobilier', 'restaurateur', 'admin'),
  requireKycApproved,
  parseId,
  validate(UpdatePropertyDto),
  updateProperty
);

// Logical delete (owner or admin)
propertiesRouter.delete(
  '/:id',
  authenticate,
  authorize('professional_hebergement', 'professional_hotel', 'professional_immobilier', 'restaurateur', 'admin'),
  requireKycApproved,
  parseId,
  deleteProperty
);

// ── Restaurant sub-routes (:id maps to :propertyId via mergeParams) ──────────
propertiesRouter.use('/:propertyId', restaurantRouter);
