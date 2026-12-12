'use client';
import { useQuery } from '@tanstack/react-query';
import { analyticsService } from '@/services/api';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { PageSpinner } from '@/components/ui/Spinner';
import { formatAmount, formatDate } from '@/lib/utils';
import {
  Users, Building2, Calendar, TrendingUp, AlertTriangle, CreditCard, Star, Activity,
  Briefcase, Home, CheckCircle2, Eye, Receipt, Percent, RefreshCw,
} from 'lucide-react';
import { useLiveStats } from '@/hooks/useLiveStats';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';

const PALETTE = ['#1056E0', '#D67309', '#5BBD15', '#7C3AED', '#0891B2', '#DC2626', '#64748B'];

const BOOKING_STATUS_LABELS: Record<string, string> = {
  interest_expressed: 'Intérêt exprimé', confirmed: 'Confirmées', pending_payment: 'En attente', completed: 'Terminées',
  cancelled_by_client: 'Annul. client', cancelled_by_professional: 'Annul. pro',
  cancelled: 'Annulées', refunded: 'Remboursées', disputed: 'Litiges',
};

export default function DashboardPage() {
  const { data: stats, isLoading, isError, dataUpdatedAt, refetch, isFetching } = useQuery<any>({
    // Même clé que la page Analytique : un seul appel, des chiffres identiques partout.
    queryKey: ['admin-dashboard'],
    queryFn: analyticsService.getDashboardStats,
    retry: 1,
    // Secours si le temps réel est indisponible ; le signal stats:changed rafraîchit aussitôt.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  useLiveStats();

  // Sans données (erreur API), on affiche « — » et non un faux zéro.
  const hasData = !!stats;
  const n = (v: unknown) => (hasData ? Number(v ?? 0).toLocaleString('fr-FR') : '—');
  const money = (v: unknown) => (hasData ? formatAmount(Number(v ?? 0)) : '—');

  const kpis = [
    { label: 'Utilisateurs totaux', value: n(stats?.totalUsers), sub: hasData ? `${n(stats?.totalClients)} clients` : null, icon: Users, color: 'text-blue-600', bg: 'bg-blue-50' },
    { label: 'Professionnels', value: n(stats?.totalProfessionals), sub: hasData ? `${n(stats?.totalOwners)} hébergeurs · ${n(stats?.totalRestaurateurs)} restaurateurs` : null, icon: Briefcase, color: 'text-cyan-700', bg: 'bg-cyan-50' },
    { label: 'Agents immobiliers', value: n(stats?.totalRealEstateAgents), sub: null, icon: Home, color: 'text-teal-700', bg: 'bg-teal-50' },
    { label: 'Propriétés totales', value: n(stats?.totalProperties), sub: hasData ? `${n(stats?.pendingProperties)} en attente de validation` : null, icon: Building2, color: 'text-green-600', bg: 'bg-green-50' },
    { label: 'Propriétés disponibles', value: n(stats?.availableProperties ?? stats?.activeProperties), sub: hasData ? `${n(stats?.archivedProperties)} archivées` : null, icon: CheckCircle2, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { label: 'Réservations', value: n(stats?.totalBookings), sub: hasData ? `${n(stats?.bookingsThisMonth)} ce mois` : null, icon: Calendar, color: 'text-purple-600', bg: 'bg-purple-50' },
    { label: 'Demandes de visite', value: n(stats?.visitRequests), sub: null, icon: Eye, color: 'text-violet-600', bg: 'bg-violet-50' },
    { label: 'Transactions', value: n(stats?.totalTransactions), sub: hasData ? `${n(stats?.successfulTransactions)} réussies · ${n(stats?.failedTransactions)} échouées` : null, icon: Receipt, color: 'text-slate-700', bg: 'bg-slate-100' },
    { label: 'Encaissements du mois (FCFA)', value: money(stats?.revenueThisMonth ?? stats?.totalRevenue), sub: null, icon: CreditCard, color: 'text-yellow-600', bg: 'bg-yellow-50' },
    { label: 'Commissions du mois (FCFA)', value: money(stats?.commissionsThisMonth), sub: hasData ? `${money(stats?.totalCommissions)} au total` : null, icon: Percent, color: 'text-orange-600', bg: 'bg-orange-50' },
    { label: 'Litiges ouverts', value: n(stats?.openDisputes), sub: null, icon: AlertTriangle, color: 'text-red-600', bg: 'bg-red-50' },
    { label: 'Note moyenne', value: hasData && typeof stats?.avgRating === 'number' ? `★ ${Number(stats.avgRating).toFixed(1)}` : '—', sub: hasData ? `${n(stats?.reviewsCount)} avis publiés` : null, icon: Star, color: 'text-yellow-500', bg: 'bg-yellow-50' },
    { label: 'Taux de conversion', value: hasData ? `${Number(stats?.conversionRate ?? 0).toLocaleString('fr-FR')} %` : '—', sub: hasData ? 'réservations confirmées / vues' : null, icon: TrendingUp, color: 'text-primary-600', bg: 'bg-primary-50' },
    { label: 'Inscriptions (7 j)', value: hasData ? (stats?.newUsersEvolution ?? []).reduce((s: number, r: any) => s + Number(r.count), 0).toLocaleString('fr-FR') : '—', sub: null, icon: Activity, color: 'text-indigo-600', bg: 'bg-indigo-50' },
  ];

  // Alertes construites à partir des compteurs réels (rien n'est simulé)
  const alerts = !hasData ? [] : [
    stats.pendingKyc > 0 && { level: 'warn', message: `${stats.pendingKyc} dossier(s) KYC en attente de vérification` },
    stats.pendingProperties > 0 && { level: 'info', message: `${stats.pendingProperties} annonce(s) en attente de modération` },
    stats.openDisputes > 0 && { level: 'error', message: `${stats.openDisputes} litige(s) ouvert(s)` },
    stats.failedTransactions > 0 && { level: 'warn', message: `${stats.failedTransactions} transaction(s) échouée(s) au total` },
  ].filter(Boolean) as Array<{ level: string; message: string }>;

  // Bookings by status for pie chart
  const bookingStatusPie = Object.entries(stats?.bookingsByStatus ?? {})
    .filter(([, v]) => Number(v) > 0)
    .map(([status, count]) => ({ name: BOOKING_STATUS_LABELS[status] ?? status, value: Number(count) }));

  if (isLoading) return <PageSpinner />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Tableau de bord</h1>
          <p className="text-sm text-gray-500">
            {dataUpdatedAt ? `Données à jour au ${formatDate(new Date(dataUpdatedAt).toISOString())}` : 'Données indisponibles'}
            {' · mise à jour automatique'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /> Actualiser
        </button>
      </div>

      {isError && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Impossible de charger les statistiques. Vérifiez la connexion à l&apos;API puis cliquez sur « Actualiser ».
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map(({ label, value, sub, icon: Icon, color, bg }) => (
          <Card key={label}>
            <div className="flex items-center gap-3">
              <div className={`p-2.5 rounded-lg shrink-0 ${bg}`}><Icon size={20} className={color} /></div>
              <div className="min-w-0">
                <p className="text-xs text-gray-500 truncate">{label}</p>
                <p className="text-xl font-bold text-gray-900 truncate">{value}</p>
                {sub && <p className="text-[11px] text-gray-400 truncate">{sub}</p>}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Charts row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle>Réservations (6 derniers mois)</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={stats?.bookingsTrend ?? []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Réservations" fill="#1056E0" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Revenus (6 derniers mois)</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={stats?.revenueTrend ?? []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
                <Tooltip formatter={(v: number) => formatAmount(v)} />
                <Line type="monotone" dataKey="amount" stroke="#F9A825" strokeWidth={2} dot={{ r: 3 }} name="Revenus (FCFA)" />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Charts row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Bookings by status */}
        {bookingStatusPie.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Réservations par statut</CardTitle></CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={bookingStatusPie} dataKey="value" nameKey="name" cx="50%" cy="45%"
                    outerRadius={70} label={({ percent }) => `${(percent * 100).toFixed(0)}%`} labelLine={false}>
                    {bookingStatusPie.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        )}

        {/* Alerts */}
        <Card>
          <CardHeader><CardTitle>Points d&apos;attention</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-3">
              {alerts.map((alert, i) => (
                <div key={i} className="flex items-start gap-3 text-sm">
                  <Badge variant={alert.level === 'error' ? 'danger' : alert.level === 'warn' ? 'warning' : 'info'}>
                    {alert.level}
                  </Badge>
                  <span className="text-gray-700 flex-1">{alert.message}</span>
                </div>
              ))}
              {alerts.length === 0 && (
                <p className="text-gray-400 text-sm">{hasData ? 'Aucune alerte' : '—'}</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
