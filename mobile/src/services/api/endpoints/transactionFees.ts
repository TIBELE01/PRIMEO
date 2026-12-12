// Frais de transaction — espace professionnel (ses propres données uniquement).
import { apiClient } from '../client';

export const transactionFeesApi = {
  getOverview: () => apiClient.get('/transaction-fees/me'),
  getHistory: (page = 1, limit = 20) => apiClient.get('/transaction-fees/me/history', { params: { page, limit } }),
};
