// Partenaires réels, saisis depuis l'admin. Liste vide (ou API indisponible) :
// la section « Nos partenaires » n'est pas affichée.
import { useEffect, useState } from 'react';
import { websiteApi, type WebsitePartner } from '@services/api/endpoints/websiteApi';

export function usePartners(): WebsitePartner[] {
  const [partners, setPartners] = useState<WebsitePartner[]>([]);
  useEffect(() => {
    let alive = true;
    websiteApi.getPartners()
      .then((res) => {
        const body = res.data as unknown;
        const list = Array.isArray(body) ? body : (body as { data?: unknown })?.data;
        if (alive && Array.isArray(list)) setPartners(list.filter((p) => p && p.name));
      })
      .catch(() => { /* section masquée */ });
    return () => { alive = false; };
  }, []);
  return partners;
}
