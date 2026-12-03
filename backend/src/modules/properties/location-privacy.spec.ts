import { applyLocationPrivacy, publicDistrict } from './location-privacy';
import { UpdatePropertyDto, CreatePropertyBody } from './dto/property.dto';

const villa = { id: 'p1', propertyType: 'residence', street: 'Rue M 21, Riviera 3, Cocody', district: null, city: 'Abidjan', latitude: 5.36023, longitude: -3.95127 };

describe('Localisation — confidentialité', () => {
  it('public : rue retirée, coordonnées arrondies (≈ 1 km), quartier conservé', () => {
    const r = applyLocationPrivacy(villa, false) as any;
    expect(r.street).toBeNull();
    expect(r.latitude).toBe(5.36);
    expect(r.longitude).toBe(-3.95);
    expect(r.district).toBe('Riviera 3, Cocody');
    expect(r.locationPrecision).toBe('approximate');
    expect(r.approximateRadius).toBeGreaterThanOrEqual(800);
  });

  it('réservation confirmée / propriétaire : adresse exacte', () => {
    const r = applyLocationPrivacy(villa, true) as any;
    expect(r.street).toBe(villa.street);
    expect(r.latitude).toBe(villa.latitude);
    expect(r.locationPrecision).toBe('exact');
  });

  it('restaurant : toujours exact (lieu ouvert au public)', () => {
    expect((applyLocationPrivacy({ ...villa, propertyType: 'restaurant' }, false) as any).locationPrecision).toBe('exact');
  });

  it('quartier saisi prioritaire ; rue sans virgule → pas de quartier déduit', () => {
    expect(publicDistrict({ district: 'Zone 4', street: 'x, y' })).toBe('Zone 4');
    expect(publicDistrict({ street: 'Tazibouo 2' })).toBeNull();
  });
});

describe('Modification d’un bien — données renvoyées par le formulaire', () => {
  it('surface en texte et champs null acceptés (bug « modification impossible »)', () => {
    const r = UpdatePropertyDto.safeParse({ title: 'Studio', surface: '80', cuisineType: null, yearBuilt: null, street: null, latitude: '5.36', longitude: -3.95 });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.surface).toBe(80);
      expect(r.data.latitude).toBe(5.36);
      expect('cuisineType' in r.data).toBe(false);
    }
  });

  it('valeur non numérique toujours refusée', () => {
    expect(UpdatePropertyDto.safeParse({ surface: 'grande' }).success).toBe(false);
  });

  it('création : même normalisation, règle de prix conservée', () => {
    const base = { title: 'Studio', propertyType: 'residence', description: 'Beau studio meublé', city: 'Abidjan', paymentOptions: ['zero_online'], cuisineType: null };
    expect(CreatePropertyBody.safeParse({ ...base, pricePerNight: '25000' }).success).toBe(true);
    expect(CreatePropertyBody.safeParse(base).success).toBe(false);
  });
});
