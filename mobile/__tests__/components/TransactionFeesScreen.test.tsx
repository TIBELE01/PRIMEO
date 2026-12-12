// Onglet pro « Frais de transaction » : explication, grille, simulateur, historique.
import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('../../src/components/layout/PageHeader', () => {
  const { Text } = require('react-native');
  return { PageHeader: ({ title }: { title: string }) => <Text>{title}</Text> };
});

const overview = {
  rates: [
    { code: 'wave', label: 'Wave', provider: 'Wave', methodType: 'mobile_money', percent: 2.5, fixedFee: 100, verified: false },
    { code: 'card_stripe', label: 'Carte bancaire via Stripe', provider: 'Stripe', methodType: 'card', percent: 6, fixedFee: 100, verified: false },
  ],
  categories: [
    { code: 'abonnement', label: 'Abonnements', scope: 'primeo_service', bearer: 'primeo' },
    { code: 'boost', label: 'Boosts', scope: 'primeo_service', bearer: 'primeo' },
    { code: 'reservation_hotel', label: 'Réservations hôtelières', scope: 'booking', bearer: 'professional' },
  ],
  summary: { bookingsCount: 1, grossTotal: 10000, feesTotal: 350, netTotal: 9650, primeoPurchasesCount: 1, primeoAbsorbedFees: 190 },
};
const history = {
  data: [
    { id: 't1', reference: 'MTX-1', date: '2026-12-12T10:00:00Z', kind: 'booking', category: 'reservation_hotel', label: 'Hôtel Lagune',
      grossAmount: 10000, method: 'Wave', feePercent: 2.5, feeFixed: 100, totalFee: 350, feeSource: 'geniuspay', bearer: 'professional', netAmount: 9650, status: 'success' },
    { id: 't2', reference: 'MTX-2', date: '2026-12-11T10:00:00Z', kind: 'primeo_service', category: 'boost', label: 'boost',
      grossAmount: 2000, method: 'MTN', feePercent: 4.5, feeFixed: 100, totalFee: 190, feeSource: 'grille', bearer: 'primeo', netAmount: null, status: 'success' },
  ],
  total: 2, page: 1, pages: 1, limit: 20,
};
jest.mock('../../src/services/api/endpoints/transactionFees', () => ({
  transactionFeesApi: {
    getOverview: jest.fn(async () => ({ data: { data: overview } })),
    getHistory: jest.fn(async () => ({ data: history })),
  },
}));

import TransactionFeesScreen from '../../src/screens/pro/TransactionFees/TransactionFeesScreen';

const norm = (s: string) => s.replace(/[  ]/g, ' ');
const hasText = (all: string[], t: string) => all.some((x) => norm(x).includes(t));
function texts(tree: ReturnType<typeof render>) {
  const { Text } = require('react-native');
  return tree.UNSAFE_getAllByType(Text).map((n: any) => {
    const c = n.props.children;
    return Array.isArray(c) ? c.join('') : String(c ?? '');
  });
}

describe('<TransactionFeesScreen />', () => {
  it('explique qui paie, affiche la grille, le simulateur (10 000 Wave → 350 / 9 650) et la mention', async () => {
    const tree = render(<TransactionFeesScreen />);
    await waitFor(() => expect(tree.getByText('Qui paie les frais ?')).toBeTruthy());
    const all = texts(tree);
    expect(hasText(all, 'Primeo prend les frais en charge')).toBe(true);
    expect(hasText(all, 'Frais à votre charge')).toBe(true);
    expect(hasText(all, 'Abonnements')).toBe(true);
    expect(hasText(all, 'Réservations hôtelières')).toBe(true);
    expect(hasText(all, 'ne constituent pas une commission Primeo')).toBe(true);
    // Explication : pourquoi des frais et où ils vont
    expect(hasText(all, 'Pourquoi des frais de transaction ?')).toBe(true);
    expect(hasText(all, "Frais conservés par GeniusPay et l'opérateur")).toBe(true);
    expect(hasText(all, 'Part de Primeo sur ces frais')).toBe(true);
    expect(hasText(all, 'reviennent à GeniusPay et aux opérateurs de paiement, pas à Primeo')).toBe(true);
    expect(hasText(all, '2,5 % + 100 FCFA')).toBe(true);
    // Simulateur : valeurs par défaut (10 000, Wave)
    expect(hasText(all, '− 350 FCFA')).toBe(true);
    expect(hasText(all, '9 650 FCFA')).toBe(true);
    expect(hasText(all, 'Ils ne constituent pas une commission prélevée par Primeo.')).toBe(true);
  });

  it('recalcule selon le montant et le moyen choisis', async () => {
    const tree = render(<TransactionFeesScreen />);
    await waitFor(() => tree.getByText('Simulateur'));
    fireEvent.changeText(tree.getByLabelText('Montant payé par le client en FCFA'), '150000');
    fireEvent.press(tree.getAllByText('Carte bancaire via Stripe').slice(-1)[0]);
    const all = texts(tree);
    expect(hasText(all, '− 9 100 FCFA')).toBe(true);
    expect(hasText(all, '140 900 FCFA')).toBe(true);
  });

  it('historique : référence, frais, net, et distinction Primeo / professionnel', async () => {
    const tree = render(<TransactionFeesScreen />);
    await waitFor(() => tree.getByText('Hôtel Lagune'));
    const all = texts(tree);
    expect(hasText(all, 'Réf. MTX-1')).toBe(true);
    expect(hasText(all, 'Frais pris en charge par Primeo')).toBe(true);
    expect(tree.getAllByText(/Frais à votre charge/).length).toBeGreaterThan(1);
    expect(hasText(all, 'Vous avez payé')).toBe(true);
  });
});
