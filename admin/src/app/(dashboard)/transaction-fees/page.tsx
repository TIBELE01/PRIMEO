'use client';
// Paramètres des frais de transaction — grille des frais par moyen de paiement (opérateurs et
// prestataires techniques passant par Genius Pay), répartition de la prise en charge par
// catégorie de paiement, frais réellement appliqués et historique des modifications.
// Lecture : administrateurs. Modification : Super Admin (contrôlé aussi côté serveur), avec motif obligatoire.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Building2, CheckCircle2, CreditCard, History, Pencil, Plus, Power, ReceiptText, Smartphone, Wallet,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Pagination } from '@/components/ui/Table';
import { useToast } from '@/hooks/useToast';
import { useAuthStore } from '@/stores/authStore';
import { transactionFeesService } from '@/services/api';
import { formatAmount, formatDateTime } from '@/lib/utils';

type Bearer = 'primeo' | 'professional';
type Rate = {
  id: string; code: string; label: string; provider: string; methodType: string; percent: number; fixedFee: number;
  matchKeys: string[]; isActive: boolean; isDefault: boolean; verified: boolean; sortOrder: number; updatedAt: string;
};
type Category = { id: string; code: string; label: string; scope: string; bearer: Bearer; updatedAt: string };
type Overview = {
  rates: Rate[];
  categories: Category[];
  stats: {
    primeo: { count: number; amount: number; fees: number };
    professional: { count: number; amount: number; fees: number };
    unknownMethodCount: number;
  };
};
type Change = {
  id: string; entityType: string; entityCode: string; entityLabel: string; action: string;
  oldValue: Record<string, unknown> | null; newValue: Record<string, unknown> | null;
  reason: string; adminName: string | null; createdAt: string;
};
type AppliedTx = {
  id: string; type: string; amount: number; status: string; geniusPayTransactionId: string | null; processingFeeAt: string;
  feeCategory: string | null; feeBearer: Bearer | null; processingMethod: string | null; processingRawMethod: string | null;
  processingFeePercent: number | null; processingFeeFixed: number | null; processingFee: number | null;
  processingNet: number | null; processingFeeSource: string | null;
};
type Paged<T> = { data: T[]; total: number; page: number; pages: number; limit: number };

const METHOD_TYPE: Record<string, string> = { mobile_money: 'Mobile Money', card: 'Carte bancaire', other: 'Autre' };
const ACTION: Record<string, string> = { create: 'Ajout', update: 'Modification', activate: 'Activation', deactivate: 'Désactivation' };
const SOURCE: Record<string, { label: string; variant: 'success' | 'info' | 'warning' }> = {
  geniuspay: { label: 'Frais réels Genius Pay', variant: 'success' },
  grille: { label: 'Estimation (grille)', variant: 'info' },
  inconnu: { label: 'Moyen non reconnu', variant: 'warning' },
};
const BEARER_LABEL: Record<Bearer, string> = { primeo: 'Primeo', professional: 'Professionnel' };
const EXAMPLE = 10_000;

const fee = (amount: number, percent: number, fixed: number) =>
  Math.min(amount, Math.round((amount * percent) / 100) + fixed);
const fmtPct = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`;

function BearerBadge({ bearer }: { bearer: Bearer | null }) {
  if (!bearer) return <span className="text-gray-400">—</span>;
  return bearer === 'primeo'
    ? <Badge variant="info"><Building2 size={12} /> Primeo</Badge>
    : <Badge variant="warning"><Wallet size={12} /> Professionnel</Badge>;
}

function describe(v: Record<string, unknown> | null): string {
  if (!v) return '—';
  if ('bearer' in v) return `À la charge de : ${BEARER_LABEL[v['bearer'] as Bearer] ?? String(v['bearer'])}`;
  const parts: string[] = [];
  if (v['percent'] !== undefined) parts.push(`${fmtPct(Number(v['percent']))} + ${formatAmount(Number(v['fixedFee'] ?? 0))}`);
  if (v['isActive'] !== undefined) parts.push(v['isActive'] ? 'actif' : 'inactif');
  if (v['verified'] !== undefined) parts.push(v['verified'] ? 'vérifié' : 'à confirmer');
  if (v['isDefault']) parts.push('par défaut');
  return parts.join(' · ');
}

const emptyForm = {
  code: '', label: '', provider: '', methodType: 'mobile_money', percent: '', fixedFee: '100',
  matchKeys: '', isActive: true, isDefault: false, verified: false, reason: '',
};
type Form = typeof emptyForm;

export default function TransactionFeesPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const { admin } = useAuthStore();
  const role = String(admin?.role ?? 'super_admin').toLowerCase().replace(/-/g, '_');
  const canEdit = role === 'super_admin';

  const [txPage, setTxPage] = useState(1);
  const [histPage, setHistPage] = useState(1);
  const { data: overview, isLoading, isError } = useQuery<Overview>({
    queryKey: ['transaction-fees'], queryFn: () => transactionFeesService.overview(),
  });
  const { data: applied } = useQuery<Paged<AppliedTx>>({
    queryKey: ['transaction-fees', 'tx', txPage], queryFn: () => transactionFeesService.transactions(txPage),
  });
  const { data: history } = useQuery<Paged<Change>>({
    queryKey: ['transaction-fees', 'history', histPage], queryFn: () => transactionFeesService.history(histPage),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['transaction-fees'] });

  // ── Fenêtre d'ajout / modification d'un tarif ──
  const [editing, setEditing] = useState<Rate | 'new' | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [saving, setSaving] = useState(false);
  const openNew = () => { setForm(emptyForm); setEditing('new'); };
  const openEdit = (r: Rate) => {
    setForm({
      code: r.code, label: r.label, provider: r.provider, methodType: r.methodType, percent: String(r.percent),
      fixedFee: String(r.fixedFee), matchKeys: r.matchKeys.join(', '), isActive: r.isActive, isDefault: r.isDefault,
      verified: r.verified, reason: '',
    });
    setEditing(r);
  };
  const saveRate = async () => {
    const percent = Number(form.percent.replace(',', '.'));
    const fixedFee = Number(form.fixedFee);
    if (!form.label.trim() || !form.provider.trim()) return toast.error('Nom et prestataire obligatoires');
    if (!Number.isFinite(percent) || percent < 0 || percent > 50) return toast.error('Taux invalide (0 à 50 %)');
    if (!Number.isInteger(fixedFee) || fixedFee < 0) return toast.error('Frais fixe invalide');
    if (form.reason.trim().length < 5) return toast.error('Indiquez le motif de la modification');
    const body = {
      label: form.label.trim(), provider: form.provider.trim(), methodType: form.methodType, percent, fixedFee,
      matchKeys: form.matchKeys.split(',').map((k) => k.trim()).filter(Boolean),
      isActive: form.isActive, isDefault: form.isDefault, verified: form.verified, reason: form.reason.trim(),
    };
    setSaving(true);
    try {
      if (editing === 'new') await transactionFeesService.createRate({ ...body, code: form.code.trim().toLowerCase() });
      else if (editing) await transactionFeesService.updateRate(editing.id, body);
      toast.success(editing === 'new' ? 'Moyen de paiement ajouté' : 'Tarif mis à jour');
      setEditing(null);
      refresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? 'Enregistrement impossible');
    } finally {
      setSaving(false);
    }
  };

  // ── Confirmation avec motif (activation / prise en charge) ──
  const [confirm, setConfirm] = useState<
    | { kind: 'toggle'; rate: Rate }
    | { kind: 'bearer'; category: Category; bearer: Bearer }
    | null
  >(null);
  const [reason, setReason] = useState('');
  const runConfirm = async () => {
    if (!confirm) return;
    if (reason.trim().length < 5) return toast.error('Indiquez le motif de la modification');
    setSaving(true);
    try {
      if (confirm.kind === 'toggle') {
        await transactionFeesService.updateRate(confirm.rate.id, { isActive: !confirm.rate.isActive, reason: reason.trim() });
      } else {
        await transactionFeesService.updateCategory(confirm.category.code, { bearer: confirm.bearer, reason: reason.trim() });
      }
      toast.success('Modification enregistrée');
      setConfirm(null);
      setReason('');
      refresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? 'Enregistrement impossible');
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return <p className="text-sm text-gray-500">Chargement…</p>;
  if (isError || !overview) return <p className="text-sm text-danger-600">Impossible de charger les paramètres des frais.</p>;

  const unverified = overview.rates.filter((r) => r.isActive && !r.verified).length;
  const rateLabel = (code: string | null) => overview.rates.find((r) => r.code === code)?.label ?? code ?? '—';
  const catLabel = (code: string | null) => overview.categories.find((c) => c.code === code)?.label ?? code ?? '—';
  const primeoCats = overview.categories.filter((c) => c.bearer === 'primeo');
  const proCats = overview.categories.filter((c) => c.bearer === 'professional');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Paramètres des frais de transaction</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 max-w-3xl">
            Frais des opérateurs de paiement et des prestataires techniques (via Genius Pay). Ils ne constituent pas une
            commission Primeo et ne sont jamais comptés comme une recette. Le montant payé par le client n&apos;est pas modifié.
          </p>
        </div>
        {canEdit && (
          <Button onClick={openNew}><Plus size={16} /> Ajouter un moyen de paiement</Button>
        )}
      </div>

      {unverified > 0 && (
        <div className="flex gap-3 rounded-xl border border-secondary-200 bg-secondary-50 p-4 text-sm text-secondary-900 dark:border-secondary-800 dark:bg-secondary-900/20 dark:text-secondary-100">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <p>
            {unverified} tarif{unverified > 1 ? 's' : ''} indicatif{unverified > 1 ? 's' : ''} à confirmer avec les conditions
            contractuelles du compte Genius Pay de Primeo. Lorsque Genius Pay communique les frais réels d&apos;un paiement,
            ce sont eux qui sont enregistrés ; la grille ne sert alors que d&apos;estimation et d&apos;affichage.
          </p>
        </div>
      )}

      {/* Cartes de synthèse */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard icon={Building2} tone="primary" label="Frais pris en charge par Primeo"
          value={formatAmount(overview.stats.primeo.fees)} hint={`${overview.stats.primeo.count} paiement(s) de services Primeo`} />
        <StatCard icon={Wallet} tone="secondary" label="Frais à la charge des professionnels"
          value={formatAmount(overview.stats.professional.fees)} hint={`${overview.stats.professional.count} réservation(s) payée(s) en ligne`} />
        <StatCard icon={CreditCard} tone="cta" label="Moyens de paiement actifs"
          value={String(overview.rates.filter((r) => r.isActive).length)} hint={`${overview.rates.length} configuré(s)`} />
        <StatCard icon={AlertTriangle} tone={overview.stats.unknownMethodCount ? 'danger' : 'gray'} label="Moyens non reconnus"
          value={String(overview.stats.unknownMethodCount)} hint="Paiements sans tarif associé (frais à vérifier)" />
      </div>

      {/* Grille des tarifs */}
      <Card>
        <CardHeader>
          <CardTitle>Grille des frais par moyen de paiement</CardTitle>
          <span className="text-xs text-gray-500">Exemple calculé sur {formatAmount(EXAMPLE)}</span>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto -mx-2">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-gray-500 border-b border-gray-100 dark:border-gray-700">
                  <th className="px-2 py-2">Moyen de paiement</th>
                  <th className="px-2 py-2">Prestataire</th>
                  <th className="px-2 py-2 text-right">Taux</th>
                  <th className="px-2 py-2 text-right">Frais fixe</th>
                  <th className="px-2 py-2 text-right">Frais / net sur {EXAMPLE.toLocaleString('fr-FR')}</th>
                  <th className="px-2 py-2">Statut</th>
                  {canEdit && <th className="px-2 py-2 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {overview.rates.map((r) => {
                  const f = fee(EXAMPLE, r.percent, r.fixedFee);
                  return (
                    <tr key={r.id} className={r.isActive ? '' : 'opacity-60'}>
                      <td className="px-2 py-3">
                        <div className="flex items-center gap-2 font-medium text-gray-900 dark:text-white">
                          {r.methodType === 'card' ? <CreditCard size={15} className="text-gray-400" /> : <Smartphone size={15} className="text-gray-400" />}
                          {r.label}
                        </div>
                        <div className="text-xs text-gray-400 mt-0.5">{METHOD_TYPE[r.methodType] ?? r.methodType} · code {r.code}</div>
                      </td>
                      <td className="px-2 py-3 text-gray-700 dark:text-gray-300">{r.provider}</td>
                      <td className="px-2 py-3 text-right tabular-nums">{fmtPct(r.percent)}</td>
                      <td className="px-2 py-3 text-right tabular-nums">{formatAmount(r.fixedFee)}</td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        <span className="text-danger-600">{formatAmount(f)}</span>
                        <span className="text-gray-400"> / </span>
                        <span className="font-semibold text-gray-900 dark:text-white">{formatAmount(EXAMPLE - f)}</span>
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex flex-wrap gap-1">
                          <Badge variant={r.isActive ? 'success' : 'default'}>{r.isActive ? 'Actif' : 'Inactif'}</Badge>
                          {r.verified
                            ? <Badge variant="success"><CheckCircle2 size={12} /> Vérifié</Badge>
                            : <Badge variant="warning">À confirmer</Badge>}
                          {r.isDefault && <Badge variant="outline">Par défaut</Badge>}
                        </div>
                      </td>
                      {canEdit && (
                        <td className="px-2 py-3">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => openEdit(r)} aria-label={`Modifier ${r.label}`}><Pencil size={14} /></Button>
                            <Button size="sm" variant="ghost" onClick={() => { setReason(''); setConfirm({ kind: 'toggle', rate: r }); }}
                              aria-label={r.isActive ? `Désactiver ${r.label}` : `Activer ${r.label}`}>
                              <Power size={14} className={r.isActive ? 'text-cta-600' : 'text-gray-400'} />
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Qui supporte les frais */}
      <Card>
        <CardHeader>
          <CardTitle>Prise en charge des frais par catégorie</CardTitle>
          <span className="text-xs text-gray-500">S&apos;applique aux nouveaux paiements uniquement</span>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {([['primeo', primeoCats], ['professional', proCats]] as const).map(([bearer, cats]) => (
              <div key={bearer}
                className={`rounded-xl border p-4 ${bearer === 'primeo'
                  ? 'border-primary-200 bg-primary-50/60 dark:border-primary-800 dark:bg-primary-900/20'
                  : 'border-secondary-200 bg-secondary-50/60 dark:border-secondary-800 dark:bg-secondary-900/20'}`}>
                <div className="flex items-center gap-2 mb-1">
                  <BearerBadge bearer={bearer} />
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">
                    {bearer === 'primeo' ? 'Frais absorbés par Primeo' : 'Frais déduits du montant reversé au professionnel'}
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                  {bearer === 'primeo'
                    ? 'Le professionnel paie le prix affiché ; Primeo supporte les frais de paiement.'
                    : 'Montant net reversé = montant payé en ligne − frais réels du moyen de paiement utilisé.'}
                </p>
                <ul className="space-y-2">
                  {cats.length === 0 && <li className="text-sm text-gray-400">Aucune catégorie</li>}
                  {cats.map((c) => (
                    <li key={c.code} className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-gray-800 px-3 py-2 text-sm">
                      <span className="text-gray-800 dark:text-gray-200">{c.label}</span>
                      {canEdit ? (
                        <select
                          aria-label={`Prise en charge des frais : ${c.label}`}
                          value={c.bearer}
                          onChange={(e) => { setReason(''); setConfirm({ kind: 'bearer', category: c, bearer: e.target.value as Bearer }); }}
                          className="input py-1 text-xs w-36"
                        >
                          <option value="primeo">Primeo</option>
                          <option value="professional">Professionnel</option>
                        </select>
                      ) : <BearerBadge bearer={c.bearer} />}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Frais appliqués par transaction */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2"><ReceiptText size={16} className="text-gray-400" /><CardTitle>Frais appliqués aux paiements</CardTitle></div>
          <span className="text-xs text-gray-500">Valeurs figées au moment du paiement</span>
        </CardHeader>
        <CardContent>
          {!applied || applied.data.length === 0 ? (
            <p className="text-sm text-gray-500">Aucun paiement enregistré avec ses frais pour le moment.</p>
          ) : (
            <>
              <div className="overflow-x-auto -mx-2">
                <table className="w-full text-sm min-w-[900px]">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-gray-500 border-b border-gray-100 dark:border-gray-700">
                      <th className="px-2 py-2">Date</th><th className="px-2 py-2">Référence</th><th className="px-2 py-2">Catégorie</th>
                      <th className="px-2 py-2">Moyen</th><th className="px-2 py-2 text-right">Brut</th><th className="px-2 py-2 text-right">Frais</th>
                      <th className="px-2 py-2 text-right">Net</th><th className="px-2 py-2">À la charge de</th><th className="px-2 py-2">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                    {applied.data.map((t) => (
                      <tr key={t.id}>
                        <td className="px-2 py-2 whitespace-nowrap">{formatDateTime(t.processingFeeAt)}</td>
                        <td className="px-2 py-2 font-mono text-xs">{t.geniusPayTransactionId ?? t.id}</td>
                        <td className="px-2 py-2">{catLabel(t.feeCategory)}</td>
                        <td className="px-2 py-2">
                          {rateLabel(t.processingMethod)}
                          {t.processingRawMethod && <div className="text-xs text-gray-400">{t.processingRawMethod}</div>}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatAmount(t.amount)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-danger-600">
                          {formatAmount(t.processingFee ?? 0)}
                          <div className="text-xs text-gray-400">{fmtPct(t.processingFeePercent)} + {formatAmount(t.processingFeeFixed ?? 0)}</div>
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums font-semibold">{formatAmount(t.processingNet ?? t.amount)}</td>
                        <td className="px-2 py-2"><BearerBadge bearer={t.feeBearer} /></td>
                        <td className="px-2 py-2">
                          {(() => {
                            const src = t.processingFeeSource ? SOURCE[t.processingFeeSource] : undefined;
                            return src ? <Badge variant={src.variant}>{src.label}</Badge> : '—';
                          })()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={txPage} totalPages={applied.pages} onPageChange={setTxPage} total={applied.total} pageSize={applied.limit} />
            </>
          )}
        </CardContent>
      </Card>

      {/* Historique des modifications */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2"><History size={16} className="text-gray-400" /><CardTitle>Historique des modifications</CardTitle></div>
          <span className="text-xs text-gray-500">Non modifiable</span>
        </CardHeader>
        <CardContent>
          {!history || history.data.length === 0 ? (
            <p className="text-sm text-gray-500">Aucune modification depuis la mise en place de la grille initiale.</p>
          ) : (
            <>
              <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                {history.data.map((h) => (
                  <li key={h.id} className="py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={h.action === 'deactivate' ? 'danger' : h.action === 'create' ? 'success' : 'info'}>{ACTION[h.action] ?? h.action}</Badge>
                      <span className="font-medium text-gray-900 dark:text-white">{h.entityLabel}</span>
                      <span className="text-gray-400">·</span>
                      <span className="text-gray-500">{formatDateTime(h.createdAt)}</span>
                      <span className="text-gray-400">·</span>
                      <span className="text-gray-500">{h.adminName ?? 'Administrateur'}</span>
                    </div>
                    <div className="mt-1 text-gray-600 dark:text-gray-300">
                      <span className="text-gray-400">Avant :</span> {describe(h.oldValue)}
                      <span className="mx-2 text-gray-300">→</span>
                      <span className="text-gray-400">Après :</span> {describe(h.newValue)}
                    </div>
                    <div className="mt-1 text-xs text-gray-500">Motif : {h.reason}</div>
                  </li>
                ))}
              </ul>
              <Pagination page={histPage} totalPages={history.pages} onPageChange={setHistPage} total={history.total} pageSize={history.limit} />
            </>
          )}
        </CardContent>
      </Card>

      {/* Ajout / modification d'un tarif */}
      <Modal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Ajouter un moyen de paiement' : 'Modifier le tarif'}
        size="lg"
        footer={(
          <>
            <Button variant="outline" onClick={() => setEditing(null)}>Annuler</Button>
            <Button loading={saving} onClick={saveRate}>Enregistrer</Button>
          </>
        )}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          {editing === 'new' && (
            <Field label="Code (unique)" hint="ex. moov_money">
              <input className="input w-full" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </Field>
          )}
          <Field label="Nom affiché"><input className="input w-full" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></Field>
          <Field label="Prestataire"><input className="input w-full" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} /></Field>
          <Field label="Type">
            <select className="input w-full" value={form.methodType} onChange={(e) => setForm({ ...form, methodType: e.target.value })}>
              <option value="mobile_money">Mobile Money</option><option value="card">Carte bancaire</option><option value="other">Autre</option>
            </select>
          </Field>
          <Field label="Taux (%)"><input className="input w-full" inputMode="decimal" value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} /></Field>
          <Field label="Frais fixe (FCFA)"><input className="input w-full" inputMode="numeric" value={form.fixedFee} onChange={(e) => setForm({ ...form, fixedFee: e.target.value })} /></Field>
          <div className="sm:col-span-2">
            <Field label="Identifiants Genius Pay associés" hint="Valeurs payment_method / provider renvoyées par Genius Pay, séparées par des virgules (ex. wave, mobile_money:wave)">
              <input className="input w-full" value={form.matchKeys} onChange={(e) => setForm({ ...form, matchKeys: e.target.value })} />
            </Field>
          </div>
          <div className="sm:col-span-2 flex flex-wrap gap-4">
            <Check label="Actif" checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} />
            <Check label="Tarif vérifié avec Genius Pay" checked={form.verified} onChange={(v) => setForm({ ...form, verified: v })} />
            <Check label="Tarif par défaut (moyen non reconnu)" checked={form.isDefault} onChange={(v) => setForm({ ...form, isDefault: v })} />
          </div>
          {Number(form.percent.replace(',', '.')) >= 0 && form.percent !== '' && (
            <p className="sm:col-span-2 rounded-lg bg-gray-50 dark:bg-gray-800 px-3 py-2 text-gray-600 dark:text-gray-300">
              Sur {formatAmount(EXAMPLE)} : frais {formatAmount(fee(EXAMPLE, Number(form.percent.replace(',', '.')) || 0, Number(form.fixedFee) || 0))},
              net {formatAmount(EXAMPLE - fee(EXAMPLE, Number(form.percent.replace(',', '.')) || 0, Number(form.fixedFee) || 0))}
            </p>
          )}
          <div className="sm:col-span-2">
            <Field label="Motif de la modification (obligatoire)">
              <textarea className="input w-full" rows={2} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </Field>
          </div>
        </div>
      </Modal>

      {/* Confirmation avec motif */}
      <Modal
        isOpen={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm?.kind === 'toggle'
          ? `${confirm.rate.isActive ? 'Désactiver' : 'Activer'} « ${confirm.rate.label} »`
          : 'Changer la prise en charge des frais'}
        footer={(
          <>
            <Button variant="outline" onClick={() => setConfirm(null)}>Annuler</Button>
            <Button loading={saving} onClick={runConfirm}>Confirmer</Button>
          </>
        )}
      >
        <div className="space-y-3 text-sm">
          {confirm?.kind === 'bearer' && (
            <p className="text-gray-600 dark:text-gray-300">
              « {confirm.category.label} » : frais désormais à la charge de <strong>{BEARER_LABEL[confirm.bearer]}</strong>.
              Les paiements déjà enregistrés conservent leur répartition.
            </p>
          )}
          {confirm?.kind === 'toggle' && (
            <p className="text-gray-600 dark:text-gray-300">
              {confirm.rate.isActive
                ? 'Ce tarif ne sera plus utilisé pour les nouveaux paiements.'
                : 'Ce tarif sera de nouveau utilisé pour les nouveaux paiements.'}
            </p>
          )}
          <Field label="Motif (obligatoire)">
            <textarea className="input w-full" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

const TONES = {
  primary: 'bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-200',
  secondary: 'bg-secondary-50 text-secondary-700 dark:bg-secondary-900/30 dark:text-secondary-200',
  cta: 'bg-cta-50 text-cta-700 dark:bg-cta-900/30 dark:text-cta-200',
  danger: 'bg-danger-50 text-danger-700 dark:bg-danger-900/30 dark:text-danger-300',
  gray: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
} as const;

function StatCard({ icon: Icon, label, value, hint, tone }: {
  icon: React.ElementType; label: string; value: string; hint: string; tone: keyof typeof TONES;
}) {
  return (
    <Card>
      <div className="flex items-start gap-3">
        <div className={`p-2.5 rounded-lg shrink-0 ${TONES[tone]}`}><Icon size={20} /></div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
          <p className="text-xl font-bold text-gray-900 dark:text-white tabular-nums mt-0.5">{value}</p>
          <p className="text-xs text-gray-400 mt-0.5">{hint}</p>
        </div>
      </div>
    </Card>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-gray-400 mt-1">{hint}</span>}
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="rounded" />
      {label}
    </label>
  );
}
