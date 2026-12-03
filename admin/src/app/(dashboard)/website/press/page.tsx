'use client';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { websiteService } from '@/services/api';
import { RichTextEditor } from '@/components/ui/RichTextEditor';
import { Pencil, Trash2, Plus, Upload, Eye, EyeOff, X, ExternalLink } from 'lucide-react';

type Article = {
  id: string;
  title: string;
  slug: string;
  category: string | null;
  excerpt: string | null;
  contentHtml: string;
  coverImageUrl: string | null;
  publishedAt: string | null;
  status: 'draft' | 'published';
  updatedAt: string;
};

type Form = { title: string; category: string; excerpt: string; contentHtml: string; publishedAt: string; status: 'draft' | 'published' };
const EMPTY: Form = { title: '', category: '', excerpt: '', contentHtml: '', publishedAt: '', status: 'draft' };

const fmt = (d: string | null) => d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
/** ISO → valeur d'un champ <input type="date"> (date locale) */
const toInput = (d: string | null) => {
  if (!d) return '';
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
/**
 * Valeur du champ date → date de publication.
 * Date inchangée : on garde l'heure d'origine. Aujourd'hui : maintenant (visible tout de suite).
 * Autre jour : midi heure locale (pas de décalage de jour selon le fuseau) ; un jour futur programme l'article.
 */
const toIso = (day: string, previous: string | null): string | null => {
  if (!day) return null;
  if (previous && toInput(previous) === day) return previous;
  if (day === toInput(new Date().toISOString())) return new Date().toISOString();
  return new Date(`${day}T12:00:00`).toISOString();
};
const isScheduled =(a: Article) => a.status === 'published' && !!a.publishedAt && new Date(a.publishedAt) > new Date();

export default function PressArticlesPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Article | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [busyCover, setBusyCover] = useState(false);

  const { data, isLoading } = useQuery<Article[]>({ queryKey: ['press-articles'], queryFn: () => websiteService.listPressArticles() });
  const articles = Array.isArray(data) ? data : [];
  const refresh = () => qc.invalidateQueries({ queryKey: ['press-articles'] });

  const saveMut = useMutation({
    meta: { feedback: true },
    mutationFn: async () => {
      const body = {
        ...form,
        publishedAt: toIso(form.publishedAt, editing?.publishedAt ?? null),
      };
      const saved: any = editing ? await websiteService.updatePressArticle(editing.id, body) : await websiteService.createPressArticle(body);
      if (saved?.id && (coverFile || removeCover)) {
        setBusyCover(true);
        try {
          if (coverFile) await websiteService.uploadPressCover(saved.id, coverFile);
          else await websiteService.removePressCover(saved.id);
        } finally { setBusyCover(false); }
      }
      return saved;
    },
    onSuccess: () => { refresh(); closeForm(); },
  });

  const toggleMut = useMutation({
    meta: { feedback: true },
    mutationFn: (id: string) => websiteService.togglePressArticle(id),
    onSuccess: refresh,
  });

  const deleteMut = useMutation({
    meta: { feedback: true },
    mutationFn: (id: string) => websiteService.deletePressArticle(id),
    onSuccess: refresh,
  });

  function openCreate() {
    setEditing(null); setForm(EMPTY); setCoverFile(null); setRemoveCover(false); setShowForm(true);
  }
  function openEdit(a: Article) {
    setEditing(a);
    setForm({ title: a.title, category: a.category ?? '', excerpt: a.excerpt ?? '', contentHtml: a.contentHtml, publishedAt: toInput(a.publishedAt), status: a.status });
    setCoverFile(null); setRemoveCover(false); setShowForm(true);
  }
  function closeForm() { setShowForm(false); setEditing(null); }

  const plain = form.contentHtml.replace(/<[^>]*>/g, '').trim();
  const canSave = !!form.title.trim() && !!plain && !saveMut.isPending && !busyCover;
  const coverPreview = coverFile ? URL.createObjectURL(coverFile) : (!removeCover ? editing?.coverImageUrl : null);

  return (
    <div className="p-6 max-w-6xl">
      <div className="mb-6 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <Link href="/website" className="text-sm text-blue-600 hover:underline mb-1 inline-block">← Site vitrine</Link>
          <h1 className="text-2xl font-bold text-gray-900">Articles presse</h1>
          <p className="text-sm text-gray-500 mt-1">Les articles publiés s’affichent sur la page Espace presse du site, du plus récent au plus ancien.</p>
        </div>
        <div className="flex items-center gap-2">
          <a href="https://primeo.ci/espace-presse/#communiques" target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-2 px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50">
            <ExternalLink size={15} /> Voir la page
          </a>
          <button onClick={openCreate} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">
            <Plus size={16} /> Nouvel article
          </button>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-8 text-center text-gray-400 text-sm">Chargement…</div>
        ) : !articles.length ? (
          <div className="p-8 text-center text-gray-400 text-sm">Aucun article. Cliquez sur « Nouvel article » pour rédiger le premier communiqué.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left px-4 py-3 font-semibold text-gray-600">Titre</th>
                <th className="text-left px-4 py-3 font-semibold text-gray-600 hidden md:table-cell">Date de publication</th>
                <th className="text-left px-4 py-3 font-semibold text-gray-600">Statut</th>
                <th className="px-4 py-3 text-right font-semibold text-gray-600">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {articles.map((a) => (
                <tr key={a.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {a.coverImageUrl
                        ? <img src={a.coverImageUrl} alt="" className="w-12 h-9 rounded object-cover shrink-0" />
                        : <div className="w-12 h-9 rounded bg-gray-100 shrink-0" />}
                      <div className="min-w-0">
                        <div className="font-medium text-gray-900 line-clamp-1">{a.title}</div>
                        {a.category && <div className="text-xs text-gray-400 mt-0.5">{a.category}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-500 hidden md:table-cell">{fmt(a.publishedAt)}</td>
                  <td className="px-4 py-3">
                    {a.status === 'published'
                      ? <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${isScheduled(a) ? 'bg-blue-100 text-blue-700' : 'bg-green-100 text-green-700'}`}>{isScheduled(a) ? 'Programmé' : 'Publié'}</span>
                      : <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700">Brouillon</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end">
                      <button onClick={() => toggleMut.mutate(a.id)} disabled={toggleMut.isPending}
                        className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium ${a.status === 'published' ? 'text-gray-600 hover:bg-gray-100' : 'text-green-700 hover:bg-green-50'}`}
                        title={a.status === 'published' ? 'Dépublier' : 'Publier'}>
                        {a.status === 'published' ? <><EyeOff size={14} /> Dépublier</> : <><Eye size={14} /> Publier</>}
                      </button>
                      <button onClick={() => openEdit(a)} className="p-1.5 rounded hover:bg-blue-50 text-gray-400 hover:text-blue-600" title="Modifier">
                        <Pencil size={15} />
                      </button>
                      <button onClick={() => { if (confirm(`Supprimer définitivement « ${a.title} » ?`)) deleteMut.mutate(a.id); }}
                        className="p-1.5 rounded hover:bg-red-50 text-gray-400 hover:text-red-500" title="Supprimer">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex">
          <div className="flex-1 bg-black/40" onClick={closeForm} />
          <div className="w-full max-w-2xl bg-white shadow-2xl overflow-y-auto flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 sticky top-0 bg-white z-10">
              <h2 className="text-lg font-bold text-gray-900">{editing ? 'Modifier l’article' : 'Nouvel article presse'}</h2>
              <button onClick={closeForm} className="p-1.5 rounded hover:bg-gray-100" aria-label="Fermer"><X size={18} /></button>
            </div>

            <div className="p-6 flex flex-col gap-4 flex-1">
              <div>
                <label className="text-sm font-medium text-gray-700 mb-1 block">Titre *</label>
                <input className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Titre du communiqué" maxLength={200} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">Catégorie</label>
                  <input className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} placeholder="Lancement, Partenariat…" maxLength={60} />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">Date de publication</label>
                  <input type="date" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    value={form.publishedAt} onChange={(e) => setForm((f) => ({ ...f, publishedAt: e.target.value }))} />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">Statut</label>
                  <select className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as Form['status'] }))}>
                    <option value="draft">Brouillon</option>
                    <option value="published">Publié</option>
                  </select>
                </div>
              </div>
              <p className="text-xs text-gray-500 -mt-2">Sans date, un article publié est daté du jour. Une date future le programme : il apparaîtra sur le site à cette date.</p>

              <div>
                <label className="text-sm font-medium text-gray-700 mb-1 block">Chapeau (résumé affiché sous le titre)</label>
                <textarea rows={2} maxLength={500}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                  value={form.excerpt} onChange={(e) => setForm((f) => ({ ...f, excerpt: e.target.value }))} placeholder="Une ou deux phrases qui résument le communiqué…" />
              </div>

              <div>
                <label className="text-sm font-medium text-gray-700 mb-1 block">Contenu *</label>
                <RichTextEditor value={form.contentHtml} onChange={(html) => setForm((f) => ({ ...f, contentHtml: html }))} placeholder="Rédigez le communiqué…" />
              </div>

              <div>
                <label className="text-sm font-medium text-gray-700 mb-1 block">Image de couverture</label>
                {coverPreview && (
                  <div className="relative mb-2">
                    <img src={coverPreview} alt="Aperçu de la couverture" className="w-full h-40 object-cover rounded-lg" />
                    <button type="button" onClick={() => { setCoverFile(null); setRemoveCover(true); }}
                      className="absolute top-2 right-2 px-2 py-1 bg-white/90 rounded text-xs text-red-600 hover:bg-white">Retirer</button>
                  </div>
                )}
                <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-gray-300 rounded-lg cursor-pointer hover:bg-gray-50 text-sm text-gray-500">
                  <Upload size={15} />
                  {coverFile ? coverFile.name : 'Choisir une image (JPG, PNG, WebP — 10 Mo max)'}
                  <input type="file" accept="image/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0] ?? null; setCoverFile(f); if (f) setRemoveCover(false); }} />
                </label>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3 sticky bottom-0 bg-white">
              <button onClick={closeForm} className="px-4 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50">Annuler</button>
              <button onClick={() => saveMut.mutate()} disabled={!canSave}
                className="px-5 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50">
                {saveMut.isPending || busyCover ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
