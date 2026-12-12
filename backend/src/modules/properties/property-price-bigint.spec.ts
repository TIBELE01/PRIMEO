// Prix BIGINT : un prix de vente au-delà de la limite int32 (2 147 483 647 FCFA)
// est accepté par la validation, renvoyé en nombre par l'API et sérialisable en JSON.
jest.mock('../../common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import '../../common/utils/bigint-json';
import { bigIntToJson } from '../../common/utils/bigint-json';
import { normalizeBigIntPrices } from '../../common/utils/bigint-prices';
import { CreatePropertyDto, UpdatePropertyDto, MAX_PROPERTY_PRICE_FCFA } from './dto/property.dto';

const INT32_MAX = 2_147_483_647;
const PRICE = 2_500_000_000; // 2,5 milliards FCFA

describe('Prix des annonces en BIGINT', () => {
  it('accepte un prix de vente de 2,5 milliards FCFA à la création', () => {
    const r = CreatePropertyDto.safeParse({
      title: 'Immeuble de rapport à Cocody',
      description: 'Immeuble de six niveaux avec commerces au rez-de-chaussée et parkings.',
      propertyType: 'immobilier_achat',
      city: 'Abidjan',
      priceSale: PRICE,
    });
    if (!r.success) {
      // Les autres champs obligatoires ne concernent pas ce test : seule l'absence
      // d'erreur sur priceSale compte.
      expect(r.error.issues.filter((i) => i.path[0] === 'priceSale')).toEqual([]);
    } else {
      expect(r.data.priceSale).toBe(PRICE);
    }
    expect(PRICE).toBeGreaterThan(INT32_MAX);
  });

  it('accepte 2,5 milliards en modification et refuse au-delà du plafond', () => {
    const ok = UpdatePropertyDto.safeParse({ priceSale: PRICE });
    expect(ok.success).toBe(true);
    const tooHigh = UpdatePropertyDto.safeParse({ priceSale: MAX_PROPERTY_PRICE_FCFA + 1 });
    expect(tooHigh.success).toBe(false);
    const notInt = UpdatePropertyDto.safeParse({ priceSale: 1500.5 });
    expect(notInt.success).toBe(false);
  });

  it('convertit les prix BigInt lus en base en nombres, y compris dans les relations', () => {
    const row = {
      id: 'p1', priceSale: BigInt(PRICE), pricePerNight: null, pricePerMonth: BigInt(150_000),
      createdAt: new Date('2026-12-01T00:00:00Z'),
      owner: { properties: [{ id: 'p2', pricePerNight: BigInt(45_000) }] },
    };
    const out = normalizeBigIntPrices(row) as any;
    expect(out.priceSale).toBe(PRICE);
    expect(out.pricePerMonth).toBe(150_000);
    expect(out.pricePerNight).toBeNull();
    expect(out.createdAt).toBeInstanceOf(Date);
    expect(out.owner.properties[0].pricePerNight).toBe(45_000);
  });

  it('sérialise un BigInt en JSON sans erreur', () => {
    expect(JSON.stringify({ priceSale: BigInt(PRICE) })).toBe(`{"priceSale":${PRICE}}`);
    expect(bigIntToJson(BigInt('90071992547409930'))).toBe('90071992547409930');
  });
});
