import { simulateFee, parseAmountInput, formatPercent } from '../src/utils/transactionFees';

describe('simulateFee', () => {
  it('exemple de référence : 10 000 FCFA par Wave (2,5 % + 100) → 350 de frais, 9 650 net', () => {
    expect(simulateFee(10_000, 2.5, 100)).toEqual({
      grossAmount: 10_000, percent: 2.5, fixedFee: 100, percentPart: 250, totalFee: 350, netAmount: 9_650,
    });
  });
  it.each([
    [10_000, 4.5, 100, 550, 9_450],
    [10_000, 6, 100, 700, 9_300],
    [150_000, 6, 100, 9_100, 140_900],
  ])('%i à %s %% + %i → %i / %i', (a, p, f, fee, net) => {
    const r = simulateFee(a, p, f);
    expect(r.totalFee).toBe(fee);
    expect(r.netAmount).toBe(net);
  });
  it('montant nul → aucun frais ; frais plafonnés au montant', () => {
    expect(simulateFee(0, 2.5, 100).totalFee).toBe(0);
    expect(simulateFee(50, 2.5, 100)).toMatchObject({ totalFee: 50, netAmount: 0 });
  });
});

describe('parseAmountInput / formatPercent', () => {
  it('accepte les séparateurs et le texte', () => {
    expect(parseAmountInput('10 000')).toBe(10000);
    expect(parseAmountInput('10.000 FCFA')).toBe(10000);
    expect(parseAmountInput('')).toBe(0);
  });
  it('formate le taux à la française', () => {
    expect(formatPercent(2.5).replace(/\s/g, ' ')).toBe('2,5 %');
  });
});
