import { Alert } from 'react-native';

/**
 * Limite de publications atteinte (création, duplication ou réactivation d'une annonce).
 * L'API répond 403 avec « Limite de N … atteinte. Achetez des publications
 * supplémentaires … ou passez à une formule supérieure … ».
 */
export function isPublicationLimitError(e: any): boolean {
  const status: number = e?.response?.status ?? 0;
  const msg: string = String(e?.response?.data?.message ?? e?.response?.data?.error ?? '');
  return status === 403 && /limite de \d+/i.test(msg) && /atteinte/i.test(msg);
}

/**
 * Message « Limite de publications atteinte » avec les boutons qui mènent
 * directement aux écrans permettant d'agir : achat d'une publication
 * supplémentaire et changement de formule.
 */
export function showPublicationLimitAlert(
  navigation: { navigate: (route: string) => void },
  message?: string,
): void {
  Alert.alert(
    'Limite de publications atteinte',
    message
      || 'Vous avez atteint le nombre de publications incluses dans votre formule. '
        + 'Pour publier une nouvelle annonce, achetez une publication supplémentaire (500 FCFA/mois) ou passez à une formule supérieure.',
    [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Acheter une publication', onPress: () => navigation.navigate('ExtraSlots') },
      { text: 'Changer de formule', onPress: () => navigation.navigate('Subscriptions') },
    ],
  );
}
