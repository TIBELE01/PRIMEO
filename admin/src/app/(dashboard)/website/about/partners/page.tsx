'use client';
import { useState, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { websiteService } from '@/services/api';
import { SortableList } from '@/components/ui/SortableList';
import { Plus, Trash2, ArrowLeft, Edit2, X, Check, Upload, Image as ImageIcon } from 'lucide-react';
import Link from 'next/link';

interface Partner { id: string; name: string; url?: string; logoUrl?: string; active: boolean; sortOrder: number; }
type PartnerDraft = { name: string };
const MAX_LOGO_MB = 5;

function PartnerForm({ initial, logoUrl, onSave, onCancel, saving }: {
  initial?: Partial<PartnerDraft>; logoUrl?: string; saving?: boolean;
  onSave: (d: PartnerDraft, logo?: File) => void; onCancel: () => void;
}) {
  const { register, handleSubmit, formState: { errors } } = useForm<PartnerDraft>({ defaultValues: { name: initial?.name ?? '' } });
  const [logo, setLogo] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const pick = (f?: File) => {
    setLogoError(null);
    if (!f) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) { setLogoError('Le logo doit être une image JPG, PNG ou WebP.'); return; }
    if (f.size > MAX_LOGO_MB * 1024 * 1024) { setLogoError(`Image trop lourde (${MAX_LOGO_MB} Mo maximum).`); return; }
    setLogo(f);
    setPreview(URL.createObjectURL(f));
  };
  const shown = preview ?? logoUrl ?? null;

  const submit = (d: PartnerDraft) => {
    // Le logo est obligatoire à la création ; en modification, l'ancien est conservé si aucun n'est choisi.
    if (!shown) { setLogoError('Ajoutez le logo du partenaire.'); return; }
    onSave({ name: d.name.trim() }, logo ?? undefined);
  };

  return (
    <form onSubmit={handleSubmit(submit)} className="border border-blue-200 bg-blue-50 rounded-xl p-4 space-y-3">
      <div>
        <label className="block text-xs font-semibold text-gray-700 mb-1">Nom du partenaire *</label>
        <input className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Ex. : Hôtel Lagune" {...register('name', { required: true, validate: v => v.trim().length > 0 })} />
        {errors.name && <span className="text-xs text-red-600">Nom requis</span>}
      </div>
      <div>
        <label className="block text-xs font-semibold text-gray-700 mb-1">Logo *</label>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" data-testid="partner-logo-input" onChange={e => pick(e.target.files?.[0])} />
        <button type="button" onClick={() => fileRef.current?.click()}
          className="w-full flex items-center gap-3 p-3 bg-white border-2 border-dashed border-blue-200 rounded-xl hover:border-blue-400 text-left">
          <div className="w-20 h-14 rounded-lg border border-gray-100 bg-gray-50 flex items-center justify-center overflow-hidden shrink-0">
            {shown
              ? <img src={shown} alt="Logo du partenaire" className="max-w-full max-h-full object-contain" />
              : <ImageIcon size={22} className="text-blue-300" />}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-blue-700 flex items-center gap-1.5"><Upload size={14} /> {shown ? 'Changer le logo' : 'Choisir le logo'}</p>
            <p className="text-xs text-gray-500 mt-0.5">Depuis votre téléphone ou ordinateur · JPG, PNG ou WebP · {MAX_LOGO_MB} Mo max.</p>
          </div>
        </button>
        {logoError && <p className="text-xs text-red-600 mt-1">{logoError}</p>}
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-60"><Check size={14} /> {saving ? 'Enregistrement…' : 'Valider'}</button>
        <button type="button" onClick={onCancel} className="flex items-center gap-1.5 px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-600 hover:bg-gray-50"><X size={14} /> Annuler</button>
      </div>
    </form>
  );
}

export default function AboutPartnersPage() {
  const qc = useQueryClient();
  const { data: partners = [], isLoading } = useQuery<Partner[]>({ queryKey: ['about-partners'], queryFn: websiteService.listAboutPartners });
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const logoRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const createMut = useMutation({
    meta: { feedback: true },
    mutationFn: async ({ d, logo }: { d: PartnerDraft; logo?: File }) => {
      const created = await websiteService.createAboutPartner(d) as { id?: string } | undefined;
      if (logo && created?.id) await websiteService.uploadAboutPartnerLogo(created.id, logo);
      return created;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['about-partners'] }); setAdding(false); } });
  const updateMut = useMutation({
    meta: { feedback: true },
    mutationFn: async ({ id, d, logo }: { id: string; d: Partial<PartnerDraft>; logo?: File }) => {
      const updated = await websiteService.updateAboutPartner(id, d);
      if (logo) await websiteService.uploadAboutPartnerLogo(id, logo);
      return updated;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['about-partners'] }); setEditId(null); } });
  const toggleMut = useMutation({
    meta: { feedback: true }, mutationFn: ({ id, active }: { id: string; active: boolean }) => websiteService.updateAboutPartner(id, { active }), onSuccess: () => qc.invalidateQueries({ queryKey: ['about-partners'] }) });
  const logoMut = useMutation({
    meta: { feedback: true }, mutationFn: ({ id, file }: { id: string; file: File }) => websiteService.uploadAboutPartnerLogo(id, file), onSuccess: () => qc.invalidateQueries({ queryKey: ['about-partners'] }) });
  const deleteMut = useMutation({
    meta: { feedback: true }, mutationFn: (id: string) => websiteService.deleteAboutPartner(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['about-partners'] }) });
  const reorderMut = useMutation({
    meta: { feedback: true }, mutationFn: (ids: string[]) => websiteService.reorderAboutPartners(ids), onSuccess: () => qc.invalidateQueries({ queryKey: ['about-partners'] }) });

  if (isLoading) return <div className="p-6 text-gray-500">Chargement…</div>;

  return (
    <div className="p-6 max-w-3xl">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Link href="/website/about" className="text-gray-400 hover:text-gray-600"><ArrowLeft size={20} /></Link>
          <h1 className="text-xl font-bold text-gray-900">Partenaires</h1>
        </div>
        {!adding && (
          <button onClick={() => setAdding(true)} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700">
            <Plus size={16} /> Ajouter
          </button>
        )}
      </div>

      <div className="space-y-3">
        {adding && <PartnerForm saving={createMut.isPending} onSave={(d, logo) => createMut.mutate({ d, logo })} onCancel={() => setAdding(false)} />}

        <SortableList
          items={partners}
          disabled={editId !== null || adding}
          onReorder={ids => reorderMut.mutate(ids)}
          renderItem={p => (
            <div className={`bg-white border rounded-xl p-4 ${!p.active ? 'opacity-50' : ''}`}>
              {editId === p.id ? (
                <PartnerForm initial={p} logoUrl={p.logoUrl} saving={updateMut.isPending} onSave={(d, logo) => updateMut.mutate({ id: p.id, d, logo })} onCancel={() => setEditId(null)} />
              ) : (
                <div className="flex items-center gap-3">
                  <div className="w-14 h-10 rounded border border-gray-100 bg-gray-50 flex items-center justify-center overflow-hidden shrink-0">
                    {p.logoUrl
                      ? <img src={p.logoUrl} alt={p.name} className="max-w-full max-h-full object-contain" />
                      : <span className="text-xs text-gray-400 font-medium">{p.name?.slice(0, 3).toUpperCase()}</span>
                    }
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-900 text-sm">{p.name}</p>
                    {!p.logoUrl && <p className="text-xs text-amber-600">Logo manquant</p>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button onClick={() => toggleMut.mutate({ id: p.id, active: !p.active })} className={`px-2 py-1 rounded text-xs font-semibold ${p.active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{p.active ? 'Actif' : 'Masqué'}</button>
                    <button onClick={() => logoRefs.current[p.id]?.click()} disabled={logoMut.isPending} className="p-1.5 text-gray-400 hover:text-blue-600 rounded hover:bg-blue-50" title="Logo"><Upload size={14} /></button>
                    <input ref={el => { logoRefs.current[p.id] = el; }} type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) logoMut.mutate({ id: p.id, file: f }); }} />
                    <button onClick={() => setEditId(p.id)} className="p-1.5 text-gray-400 hover:text-blue-600 rounded hover:bg-blue-50"><Edit2 size={14} /></button>
                    <button onClick={() => { if (confirm('Supprimer ?')) deleteMut.mutate(p.id); }} className="p-1.5 text-gray-400 hover:text-red-600 rounded hover:bg-red-50"><Trash2 size={14} /></button>
                  </div>
                </div>
              )}
            </div>
          )}
        />

        {partners.length === 0 && !adding && (
          <div className="text-center py-10 text-gray-400 border border-dashed border-gray-200 rounded-xl">
            <p className="text-sm">Aucun partenaire.</p>
          </div>
        )}
      </div>
      {partners.length > 0 && <p className="text-xs text-gray-400 mt-4">💡 Glissez-déposez pour réordonner.</p>}
    </div>
  );
}
