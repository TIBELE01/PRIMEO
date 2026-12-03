// Zod DTOs for user profile endpoints
import { z } from 'zod';

function isValidBirthDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})(T.*)?$/.exec(v);
  if (!m) return false;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${m[1]}-${m[2]}-${m[3]}`) return false;
  const year = d.getUTCFullYear();
  return year >= 1900 && d.getTime() <= Date.now();
}

export const UpdateProfileDto = z.object({
  firstName:   z.string().trim().min(2).max(50).optional(),
  lastName:    z.string().trim().min(2).max(50).optional(),
  // Numéro au format international (espaces, points et tirets tolérés), ex. +225 07 01 02 03 04
  // Champ laissé vide (compte Google sans numéro) : ignoré au lieu de refuser tout le formulaire.
  phone:       z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim()
      .transform((v) => v.replace(/[\s.-]/g, ''))
      .refine((v) => /^\+?[0-9]{8,15}$/.test(v), 'Numéro de téléphone invalide')
      .optional(),
  ),
  // L'application envoie AAAA-MM-JJ (champ date) ; les dates ISO complètes restent acceptées.
  birthDate:   z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim()
      .refine((v) => isValidBirthDate(v), 'Date de naissance invalide (format AAAA-MM-JJ)')
      .optional().nullable(),
  ),
  gender:      z.enum(['male', 'female', 'other']).optional().nullable(),
  avatarUrl:   z.string().url().optional().nullable(),
  // Champs professionnels (ignorés pour les clients)
  businessName:   z.string().max(150).optional(),
  rccm:           z.string().max(100).optional().nullable(),
  taxId:          z.string().max(100).optional().nullable(),
  touristLicense: z.string().max(100).optional().nullable(),
  description:    z.string().max(1000).optional().nullable(),
  website:        z.string().url().optional().nullable(),
  street:         z.string().max(200).optional().nullable(),
  city:           z.string().max(100).optional().nullable(),
}).strict();
export type UpdateProfileInput = z.infer<typeof UpdateProfileDto>;

export const ChangePasswordDto = z.object({
  currentPassword: z.string(),
  // Même exigence qu'à l'inscription et à la réinitialisation
  newPassword:     z.string().min(8).max(100)
    .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/, 'Le mot de passe doit contenir au moins une majuscule, une minuscule et un chiffre'),
});
export type ChangePasswordInput = z.infer<typeof ChangePasswordDto>;

export const DeactivateDto = z.object({
  duration: z.enum(['1_week', '1_month', 'indefinite']).default('indefinite'),
  reason:   z.string().max(500).optional(),
});
export type DeactivateInput = z.infer<typeof DeactivateDto>;

export const Confirm2faDto = z.object({
  token: z.string().length(6, 'Le code TOTP doit contenir exactement 6 chiffres'),
});

// Désactivation du 2FA : le code TOTP courant est exigé
export const Disable2faDto = z.object({
  token: z.string().length(6, 'Le code TOTP doit contenir exactement 6 chiffres'),
});

export const DeleteAccountDto = z.object({
  password: z.string(),
  reason:   z.string().max(500).optional(),
});
export type DeleteAccountInput = z.infer<typeof DeleteAccountDto>;
