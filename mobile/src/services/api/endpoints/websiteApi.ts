import { apiClient } from '../client';

export interface PlatformStats {
  properties: number;
  cities: number;
  reservations: number;
  clients: number;
}

/** Partenaire géré depuis l'admin (Site web › À propos › Partenaires). */
export interface WebsitePartner {
  id: string;
  name: string;
  logoUrl?: string | null;
  url?: string | null;
}

export const websiteApi = {
  getStats: () => apiClient.get<{ data: PlatformStats }>('/website/stats'),
  getPartners: () => apiClient.get<WebsitePartner[] | { data: WebsitePartner[] }>('/website/about/partners'),
};
