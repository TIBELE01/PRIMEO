import { Alert } from 'react-native';
import { isPublicationLimitError, showPublicationLimitAlert } from '../src/utils/publicationLimit';

const apiErr = (status: number, message: string) => ({ response: { status, data: { message } } });

describe('publicationLimit', () => {
  it('reconnaît le refus « limite atteinte » de l\'API', () => {
    expect(isPublicationLimitError(apiErr(403,
      'Limite de 10 annonce(s) atteinte. Achetez des publications supplémentaires (500 FCFA/mois) ou passez à une formule supérieure.'))).toBe(true);
  });

  it('ignore les autres refus (formule requise, accès)', () => {
    expect(isPublicationLimitError(apiErr(403, 'La visite 3D est réservée à la formule Entreprise'))).toBe(false);
    expect(isPublicationLimitError(apiErr(403, 'Accès non autorisé'))).toBe(false);
    expect(isPublicationLimitError(apiErr(400, 'Limite de 3 annonce(s) atteinte.'))).toBe(false);
  });

  it('propose les boutons vers l\'achat d\'une publication et le changement de formule', () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const navigate = jest.fn();
    showPublicationLimitAlert({ navigate });
    const buttons = spy.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    buttons.find(b => b.text === 'Acheter une publication')!.onPress!();
    buttons.find(b => b.text === 'Changer de formule')!.onPress!();
    expect(navigate.mock.calls).toEqual([['ExtraSlots'], ['Subscriptions']]);
    spy.mockRestore();
  });
});
