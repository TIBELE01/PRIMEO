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

jest.mock('../../config/env.config', () => ({ env: { FRONTEND_URL: 'https://app.primeo.ci', BACKEND_URL: 'https://api.primeo.ci' } }));
import { directionsLink } from './location-privacy';
import { renderLocalTemplate } from '../../common/email/templates';

describe('Email de confirmation — bouton itinéraire', () => {
  it('libellé par secteur', () => {
    const base = { latitude: 5.36, longitude: -3.95 };
    expect(directionsLink({ ...base, propertyType: 'residence' })!.directionsLabel).toBe('Localiser ma résidence');
    expect(directionsLink({ ...base, propertyType: 'hotel' })!.directionsLabel).toBe('Localiser mon hôtel');
    expect(directionsLink({ ...base, propertyType: 'immobilier_achat' })!.directionsLabel).toBe('Localiser mon bien');
    expect(directionsLink({ ...base, propertyType: 'restaurant' })!.directionsLabel).toBe('Localiser mon restaurant');
  });

  it('lien Google Maps itinéraire : coordonnées exactes, sinon adresse', () => {
    expect(directionsLink({ propertyType: 'hotel', latitude: 6.82, longitude: -5.276 })!.directionsUrl)
      .toBe('https://www.google.com/maps/dir/?api=1&destination=6.82%2C-5.276');
    expect(directionsLink({ propertyType: 'hotel', street: 'Rue 12', city: 'Daloa' })!.directionsUrl)
      .toContain('destination=Rue%2012%2C%20Daloa%2C%20C%C3%B4te%20d\'Ivoire');
    expect(directionsLink({ propertyType: 'hotel' })).toBeNull();
  });

  it('template 3 : bouton présent avec le bon libellé, adresse échappée', () => {
    const d = directionsLink({ propertyType: 'residence', latitude: 5.3, longitude: -3.9, street: 'Rue <b>1</b>', city: 'Abidjan' })!;
    const { html } = renderLocalTemplate(3, { firstName: 'Awa', propertyTitle: 'Studio', bookingId: 'abc', ...d });
    expect(html).toContain('📍 Localiser ma résidence');
    expect(html).toContain('https://www.google.com/maps/dir/?api=1&amp;destination=5.3%2C-3.9');
    expect(html).toContain('Rue &lt;b&gt;1&lt;/b&gt;, Abidjan');
  });

  it("adresse : la ville n'est pas répétée si la rue la contient déjà", () => {
    expect(directionsLink({ propertyType: 'hotel', latitude: 1, longitude: 1, street: 'Avenue X, Yamoussoukro', city: 'Yamoussoukro' })!.address)
      .toBe('Avenue X, Yamoussoukro');
  });

  it('template 3 demande immobilière : objet et titre « Demande acceptée »', () => {
    const r = renderLocalTemplate(3, { propertyTitle: 'Villa', mode: 'interest' });
    expect(r.subject).toBe('Demande acceptée — Villa');
    expect(r.html).toContain('Votre demande est acceptée');
  });

  it('template 3 sans itinéraire (ou lien non Google) : pas de bouton', () => {
    expect(renderLocalTemplate(3, { propertyTitle: 'S' }).html).not.toContain('Localiser');
    expect(renderLocalTemplate(3, { propertyTitle: 'S', directionsUrl: 'https://evil.example', directionsLabel: 'Localiser' }).html).not.toContain('evil.example');
  });
});
