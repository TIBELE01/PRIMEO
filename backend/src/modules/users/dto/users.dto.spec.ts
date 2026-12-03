import { UpdateProfileDto } from './users.dto';

describe('Profil — validation de la modification', () => {
  const base = { firstName: 'Awa', lastName: 'Koné' };
  it('téléphone vide (compte Google) : ignoré, pas d’erreur', () => {
    const r = UpdateProfileDto.safeParse({ ...base, phone: '' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.phone).toBeUndefined();
  });
  it('date de naissance AAAA-MM-JJ (format de l’application) acceptée', () => {
    expect(UpdateProfileDto.safeParse({ ...base, birthDate: '1995-04-12' }).success).toBe(true);
    expect(UpdateProfileDto.safeParse({ ...base, birthDate: '1995-04-12T00:00:00.000Z' }).success).toBe(true);
  });
  it('dates impossibles ou futures refusées', () => {
    expect(UpdateProfileDto.safeParse({ ...base, birthDate: '1995-02-30' }).success).toBe(false);
    expect(UpdateProfileDto.safeParse({ ...base, birthDate: '2999-01-01' }).success).toBe(false);
    expect(UpdateProfileDto.safeParse({ ...base, birthDate: '12/04/1995' }).success).toBe(false);
  });
  it('téléphone invalide toujours refusé, format avec espaces accepté', () => {
    expect(UpdateProfileDto.safeParse({ ...base, phone: 'abc' }).success).toBe(false);
    const r = UpdateProfileDto.safeParse({ ...base, phone: '+225 07 01 02 03 04' });
    expect(r.success && r.data.phone).toBe('+2250701020304');
  });
});
