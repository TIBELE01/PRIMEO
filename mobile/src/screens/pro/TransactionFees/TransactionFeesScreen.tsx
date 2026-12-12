// TransactionFeesScreen — onglet « Frais de transaction » de l'espace professionnel :
// qui paie les frais, grille des tarifs par moyen de paiement, simulateur et historique
// des paiements avec les frais réellement appliqués (données du professionnel uniquement).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, Pressable, ActivityIndicator, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { PageHeader } from '../../../components/layout/PageHeader';
import { transactionFeesApi } from '../../../services/api/endpoints/transactionFees';
import {
  simulateFee, parseAmountInput, formatFcfa, formatPercent, FEES_DISCLAIMER, type FeeRate,
} from '../../../utils/transactionFees';

type Bearer = 'primeo' | 'professional';
interface Category { code: string; label: string; scope: string; bearer: Bearer }
interface Summary {
  bookingsCount: number; grossTotal: number; feesTotal: number; netTotal: number;
  primeoPurchasesCount: number; primeoAbsorbedFees: number;
}
interface Overview { rates: FeeRate[]; categories: Category[]; summary: Summary }
interface HistoryRow {
  id: string; reference: string; date: string; kind: 'booking' | 'primeo_service'; category: string; label: string;
  grossAmount: number; method: string | null; feePercent: number | null; feeFixed: number | null; totalFee: number | null;
  feeSource: string | null; bearer: Bearer; netAmount: number | null; status: string;
}

const BLUE = '#1056E0';
const QUICK_AMOUNTS = [5000, 10000, 25000, 50000, 100000];
const AMBER = '#D67309';
const GREEN = '#469A0E';

const STATUS: Record<string, { label: string; color: string }> = {
  success: { label: 'Payé', color: GREEN },
  initiated: { label: 'En attente', color: '#6B7280' },
  failed: { label: 'Échoué', color: '#D41313' },
  refunded: { label: 'Remboursé', color: AMBER },
};

const fmtDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export default function TransactionFeesScreen() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [amountText, setAmountText] = useState('10 000');
  const [rateCode, setRateCode] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [ov, hi] = await Promise.all([transactionFeesApi.getOverview(), transactionFeesApi.getHistory(1)]);
      const data: Overview = ov.data?.data ?? ov.data;
      setOverview(data);
      setRateCode((c) => c ?? data?.rates?.[0]?.code ?? null);
      setHistory(hi.data?.data ?? []);
      setPage(1);
      setPages(hi.data?.pages ?? 1);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const loadMore = async () => {
    if (loadingMore || page >= pages) return;
    setLoadingMore(true);
    try {
      const res = await transactionFeesApi.getHistory(page + 1);
      setHistory((h) => [...h, ...(res.data?.data ?? [])]);
      setPage(page + 1);
      setPages(res.data?.pages ?? pages);
    } catch { /* l'utilisateur peut réessayer */ } finally {
      setLoadingMore(false);
    }
  };

  const rate = overview?.rates.find((r) => r.code === rateCode) ?? null;
  const sim = useMemo(
    () => simulateFee(parseAmountInput(amountText), rate?.percent ?? 0, rate?.fixedFee ?? 0),
    [amountText, rate],
  );
  const feeShare = sim.grossAmount > 0 ? (sim.totalFee / sim.grossAmount) * 100 : 0;
  const catLabel = (code: string) => overview?.categories.find((c) => c.code === code)?.label ?? code;
  const hasUnverified = (overview?.rates ?? []).some((r) => !r.verified);

  if (loading) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={s.center}><ActivityIndicator size="large" color={BLUE} /></View>
      </SafeAreaView>
    );
  }

  if (error || !overview) {
    return (
      <SafeAreaView style={s.safe} edges={['top']}>
        <PageHeader title="Frais de transaction" />
        <View style={s.center}>
          <Ionicons name="cloud-offline-outline" size={40} color="#9CA3AF" />
          <Text style={s.emptyTitle}>Impossible de charger les frais</Text>
          <Pressable style={s.retry} onPress={() => load()} accessibilityRole="button">
            <Text style={s.retryText}>Réessayer</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const primeoCats = overview.categories.filter((c) => c.bearer === 'primeo');
  const proCats = overview.categories.filter((c) => c.bearer === 'professional');
  const sum = overview.summary;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <PageHeader title="Frais de transaction" />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(true); }} tintColor={BLUE} />}
        keyboardShouldPersistTaps="handled"
      >
        {/* Destination des frais */}
        <View style={s.whyBanner}>
          <View style={s.whyBannerIcon}><Ionicons name="shield-checkmark-outline" size={20} color={BLUE} /></View>
          <Text style={s.whyBannerText}>
            Les frais de transaction reviennent à GeniusPay et aux opérateurs de paiement, pas à Primeo. Primeo ne les augmente
            pas et n&apos;en garde aucune partie.
          </Text>
        </View>

        {/* Cartes de synthèse */}
        <View style={s.statsGrid}>
          <StatCard icon="cash-outline" color={BLUE} label="Montant brut encaissé" value={formatFcfa(sum.grossTotal)}
            hint={`${sum.bookingsCount} réservation${sum.bookingsCount > 1 ? 's' : ''} payée${sum.bookingsCount > 1 ? 's' : ''} en ligne`} />
          <StatCard icon="receipt-outline" color={AMBER} label="Frais à votre charge" value={formatFcfa(sum.feesTotal)} hint="Frais de paiement des réservations" />
          <StatCard icon="wallet-outline" color={GREEN} label="Montant net" value={formatFcfa(sum.netTotal)} hint="Brut − frais de paiement" />
          <StatCard icon="shield-checkmark-outline" color={BLUE} label="Frais pris en charge par Primeo" value={formatFcfa(sum.primeoAbsorbedFees)}
            hint={`Sur vos ${sum.primeoPurchasesCount} achat${sum.primeoPurchasesCount > 1 ? 's' : ''} Primeo`} />
        </View>

        {/* Qui paie les frais ? */}
        <Text style={s.sectionTitle}>Qui paie les frais ?</Text>
        <View style={[s.bearerCard, { borderColor: '#C6D8FB', backgroundColor: '#F1F6FE' }]}>
          <View style={s.bearerHead}>
            <View style={[s.bearerIcon, { backgroundColor: `${BLUE}1A` }]}><Ionicons name="business-outline" size={18} color={BLUE} /></View>
            <Text style={[s.bearerTitle, { color: BLUE }]}>Primeo prend les frais en charge</Text>
          </View>
          <Text style={s.bearerText}>
            Pour vos achats de services Primeo, vous payez uniquement le prix affiché. Les frais de paiement sont supportés par Primeo.
          </Text>
          <View style={s.chips}>
            {primeoCats.map((c) => <Text key={c.code} style={[s.chip, { color: BLUE, borderColor: '#C6D8FB' }]}>{c.label}</Text>)}
          </View>
        </View>
        <View style={[s.bearerCard, { borderColor: '#F3CF95', backgroundColor: '#FDF7EE' }]}>
          <View style={s.bearerHead}>
            <View style={[s.bearerIcon, { backgroundColor: `${AMBER}1A` }]}><Ionicons name="person-outline" size={18} color={AMBER} /></View>
            <Text style={[s.bearerTitle, { color: '#8D4511' }]}>Frais à votre charge</Text>
          </View>
          <Text style={s.bearerText}>
            Pour les réservations payées en ligne par vos clients, les frais du moyen de paiement utilisé sont déduits du montant qui vous est reversé.
          </Text>
          <View style={s.chips}>
            {proCats.map((c) => <Text key={c.code} style={[s.chip, { color: '#8D4511', borderColor: '#F3CF95' }]}>{c.label}</Text>)}
          </View>
        </View>
        <View style={s.notice}>
          <Ionicons name="information-circle-outline" size={18} color="#374151" />
          <Text style={s.noticeText}>Dans les deux cas, ces frais sont versés à GeniusPay et aux opérateurs de paiement. Ils ne constituent pas une commission Primeo.</Text>
        </View>

        {/* Grille des tarifs */}
        <Text style={s.sectionTitle}>Tarifs par moyen de paiement</Text>
        <View style={s.card}>
          {overview.rates.map((r, i) => (
            <View key={r.code} style={[s.rateRow, i > 0 && s.divider]}>
              <View style={[s.rateIcon, { backgroundColor: r.methodType === 'card' ? '#EEF2FF' : '#ECFDF5' }]}>
                <Ionicons name={r.methodType === 'card' ? 'card-outline' : 'phone-portrait-outline'} size={17} color={r.methodType === 'card' ? '#4F46E5' : GREEN} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.rateLabel}>{r.label}</Text>
                <Text style={s.rateSub}>{r.provider}{r.verified ? '' : ' · tarif indicatif'}</Text>
              </View>
              <Text style={s.rateValue}>{formatPercent(r.percent)} + {formatFcfa(r.fixedFee)}</Text>
            </View>
          ))}
          {overview.rates.length === 0 && <Text style={s.muted}>Aucun tarif disponible pour le moment.</Text>}
        </View>
        <Text style={s.footnote}>
          {hasUnverified ? 'Les tarifs indicatifs peuvent évoluer. ' : ''}
          Lorsque l&apos;opérateur communique les frais exacts d&apos;un paiement, ce sont eux qui sont appliqués à votre réservation.
        </Text>

        {/* Simulateur */}
        <Text style={s.sectionTitle}>Simulateur</Text>
        <View style={s.card}>
          <View style={s.simHead}>
            <View style={s.simHeadIcon}><Ionicons name="calculator-outline" size={20} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.simHeadTitle}>Calculez vos frais</Text>
              <Text style={s.simHeadSub}>Saisissez un montant et choisissez le moyen de paiement du client.</Text>
            </View>
          </View>

          <Text style={s.inputLabel}>Montant payé par le client</Text>
          <View style={s.inputWrap}>
            <TextInput
              value={amountText}
              onChangeText={(t) => {
                const n = parseAmountInput(t);
                setAmountText(n ? n.toLocaleString('fr-FR') : '');
              }}
              keyboardType="number-pad"
              placeholder="10 000"
              style={s.input}
              accessibilityLabel="Montant payé par le client en FCFA"
              maxLength={16}
            />
            <Text style={s.inputSuffix}>FCFA</Text>
          </View>
          <View style={s.quickRow}>
            {QUICK_AMOUNTS.map((q) => {
              const active = parseAmountInput(amountText) === q;
              return (
                <Pressable key={q} onPress={() => setAmountText(q.toLocaleString('fr-FR'))}
                  style={[s.quick, active && s.quickActive]} accessibilityRole="button"
                  accessibilityLabel={`Montant ${formatFcfa(q)}`}>
                  <Text style={[s.quickText, active && s.quickTextActive]}>{q.toLocaleString('fr-FR')}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[s.inputLabel, { marginTop: 16 }]}>Moyen de paiement</Text>
          <View style={s.methods}>
            {overview.rates.map((r) => {
              const active = r.code === rateCode;
              const card = r.methodType === 'card';
              return (
                <Pressable
                  key={r.code}
                  onPress={() => setRateCode(r.code)}
                  style={[s.method, active && s.methodActive]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <View style={s.methodTop}>
                    <Ionicons name={card ? 'card-outline' : 'phone-portrait-outline'} size={15} color={active ? BLUE : '#6B7280'} />
                    {active && <Ionicons name="checkmark-circle" size={16} color={BLUE} />}
                  </View>
                  <Text style={[s.methodText, active && s.methodTextActive]} numberOfLines={2}>{r.label}</Text>
                  <Text style={[s.methodRate, active && { color: BLUE }]}>{formatPercent(r.percent)} + {formatFcfa(r.fixedFee)}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={s.simBox}>
            <SimRow label="Montant brut" value={formatFcfa(sim.grossAmount)} />
            <SimRow label="Pourcentage appliqué" value={`${formatPercent(sim.percent)} (${formatFcfa(sim.percentPart)})`} />
            <SimRow label="Frais fixe" value={formatFcfa(sim.fixedFee)} />
            <SimRow label="Total des frais" value={`− ${formatFcfa(sim.totalFee)}`} color="#B11010" />
            {sim.grossAmount > 0 && (
              <>
                <View style={s.bar} accessibilityLabel={`Frais : ${feeShare.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} % du montant`}>
                  <View style={[s.barNet, { flex: Math.max(100 - feeShare, 0) }]} />
                  <View style={[s.barFee, { flex: Math.max(feeShare, 0.5) }]} />
                </View>
                <View style={s.barLegend}>
                  <Text style={s.barLegendText}><Text style={{ color: GREEN }}>●</Text> Pour vous</Text>
                  <Text style={s.barLegendText}><Text style={{ color: '#E24B4B' }}>●</Text> Frais : {feeShare.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %</Text>
                </View>
              </>
            )}
          </View>
          <View style={s.netCard}>
            <View style={s.netIcon}><Ionicons name="wallet-outline" size={20} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.netLabel}>Vous recevez</Text>
              <Text style={s.netHint}>Montant net après frais de paiement</Text>
            </View>
            <Text style={s.netValue} numberOfLines={1} adjustsFontSizeToFit>{formatFcfa(sim.netAmount)}</Text>
          </View>
          <Text style={s.disclaimer}>{FEES_DISCLAIMER}</Text>
        </View>

        {/* Historique */}
        <Text style={s.sectionTitle}>Historique des paiements</Text>
        {history.length === 0 ? (
          <View style={[s.card, s.empty]}>
            <Ionicons name="receipt-outline" size={36} color="#9CA3AF" />
            <Text style={s.emptyTitle}>Aucun paiement en ligne pour le moment</Text>
            <Text style={s.muted}>Les paiements de vos réservations et de vos services Primeo apparaîtront ici avec leurs frais.</Text>
          </View>
        ) : (
          history.map((h) => {
            const st = STATUS[h.status] ?? { label: h.status, color: '#6B7280' };
            const primeo = h.bearer === 'primeo';
            return (
              <View key={h.id} style={s.histCard}>
                <View style={s.histHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.histTitle} numberOfLines={1}>{h.kind === 'booking' ? h.label : catLabel(h.category)}</Text>
                    <Text style={s.histSub}>{fmtDate(h.date)} · Réf. {h.reference}</Text>
                  </View>
                  <Text style={[s.status, { color: st.color, backgroundColor: `${st.color}14` }]}>{st.label}</Text>
                </View>
                <View style={s.histGrid}>
                  <Cell label="Montant brut" value={formatFcfa(h.grossAmount)} />
                  <Cell label="Moyen de paiement" value={h.method ?? '—'} />
                  <Cell label="Taux" value={formatPercent(h.feePercent)} />
                  <Cell label="Frais fixe" value={h.feeFixed === null ? '—' : formatFcfa(h.feeFixed)} />
                  <Cell label="Total des frais" value={h.totalFee === null ? '—' : formatFcfa(h.totalFee)} />
                  <Cell
                    label={h.kind === 'booking' ? 'Montant net' : 'Vous avez payé'}
                    value={h.kind === 'booking' ? (h.netAmount === null ? '—' : formatFcfa(h.netAmount)) : formatFcfa(h.grossAmount)}
                    bold
                  />
                </View>
                <View style={[s.bearerTag, { backgroundColor: primeo ? '#F1F6FE' : '#FDF7EE' }]}>
                  <Ionicons name={primeo ? 'business-outline' : 'person-outline'} size={13} color={primeo ? BLUE : AMBER} />
                  <Text style={[s.bearerTagText, { color: primeo ? BLUE : '#8D4511' }]}>
                    {primeo ? 'Frais pris en charge par Primeo' : 'Frais à votre charge'}
                    {h.feeSource === 'grille' ? ' · estimation' : ''}
                  </Text>
                </View>
              </View>
            );
          })
        )}
        {page < pages && (
          <Pressable style={s.more} onPress={loadMore} accessibilityRole="button">
            {loadingMore ? <ActivityIndicator color={BLUE} /> : <Text style={s.moreText}>Voir plus</Text>}
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCard({ icon, color, label, value, hint }: { icon: string; color: string; label: string; value: string; hint: string }) {
  return (
    <View style={s.stat}>
      <View style={[s.statIcon, { backgroundColor: `${color}1A` }]}><Ionicons name={icon as any} size={18} color={color} /></View>
      <Text style={s.statLabel} numberOfLines={2}>{label}</Text>
      <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={s.statHint} numberOfLines={2}>{hint}</Text>
    </View>
  );
}

function SimRow({ label, value, color, bold }: { label: string; value: string; color?: string; bold?: boolean }) {
  return (
    <View style={s.simRow}>
      <Text style={[s.simLabel, bold && s.simBold]}>{label}</Text>
      <Text style={[s.simValue, bold && s.simBold, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

function Cell({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={s.cell}>
      <Text style={s.cellLabel}>{label}</Text>
      <Text style={[s.cellValue, bold && { fontWeight: '800', color: '#111827' }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const shadow = {
  shadowColor: '#0B2A66', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 5,
};

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F6FB' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10, padding: 24 },
  content: { padding: 16, paddingBottom: 40, width: '100%', maxWidth: 760, alignSelf: 'center' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexGrow: 1, flexBasis: '46%', backgroundColor: '#fff', borderRadius: 16, padding: 14, ...shadow },
  statIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  statLabel: { fontSize: 12, color: '#6B7280', fontWeight: '600' },
  statValue: { fontSize: 18, fontWeight: '900', color: '#111827', marginTop: 4 },
  statHint: { fontSize: 11, color: '#9CA3AF', marginTop: 2 },
  sectionTitle: { fontSize: 12, fontWeight: '800', color: '#6B7280', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 22, marginBottom: 10 },
  whyBanner: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: '#F1F6FE', borderColor: '#C6D8FB', borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 14, ...shadow },
  whyBannerIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#1056E01A', alignItems: 'center', justifyContent: 'center' },
  whyBannerText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#0B3C9E', lineHeight: 19 },
  bearerCard: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  bearerHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  bearerIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  bearerTitle: { fontSize: 15, fontWeight: '800', flex: 1 },
  bearerText: { fontSize: 13, color: '#374151', lineHeight: 19 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: { fontSize: 12, fontWeight: '600', borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: '#fff', overflow: 'hidden' },
  notice: { flexDirection: 'row', gap: 8, backgroundColor: '#fff', borderRadius: 12, padding: 12, alignItems: 'flex-start', ...shadow },
  noticeText: { flex: 1, fontSize: 12.5, color: '#374151', lineHeight: 18 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 14, ...shadow },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: '#F1F3F7' },
  rateIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rateLabel: { fontSize: 14, fontWeight: '700', color: '#111827' },
  rateSub: { fontSize: 11.5, color: '#9CA3AF', marginTop: 1 },
  rateValue: { fontSize: 13, fontWeight: '800', color: '#111827', textAlign: 'right' },
  footnote: { fontSize: 11.5, color: '#6B7280', marginTop: 8, lineHeight: 17 },
  muted: { fontSize: 13, color: '#9CA3AF', textAlign: 'center', lineHeight: 19 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#374151', marginBottom: 6 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: '#D9E1EE', borderRadius: 12, paddingHorizontal: 12, backgroundColor: '#FAFBFD' },
  input: { flex: 1, minWidth: 0, width: '100%', fontSize: 20, fontWeight: '800', color: '#111827', paddingVertical: 10 },
  inputSuffix: { fontSize: 13, fontWeight: '700', color: '#6B7280' },
  methods: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  method: { flexGrow: 1, flexBasis: '45%', minHeight: 78, borderWidth: 1.5, borderColor: '#E5E7EB', borderRadius: 14, padding: 10, backgroundColor: '#fff', gap: 4 },
  methodTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  methodRate: { fontSize: 12, fontWeight: '800', color: '#6B7280', marginTop: 'auto' },
  methodActive: { borderColor: BLUE, backgroundColor: '#F1F6FE' },
  methodText: { fontSize: 12.5, fontWeight: '600', color: '#374151' },
  methodTextActive: { color: BLUE, fontWeight: '800' },
  simBox: { marginTop: 16, backgroundColor: '#F7F9FC', borderRadius: 14, padding: 14 },
  simHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  simHeadIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center' },
  simHeadTitle: { fontSize: 16, fontWeight: '800', color: '#111827' },
  simHeadSub: { fontSize: 12, color: '#6B7280', marginTop: 2, lineHeight: 17 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  quick: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: '#D9E1EE', backgroundColor: '#fff' },
  quickActive: { borderColor: BLUE, backgroundColor: '#F1F6FE' },
  quickText: { fontSize: 12.5, fontWeight: '700', color: '#4B5563' },
  quickTextActive: { color: BLUE },
  bar: { flexDirection: 'row', height: 10, borderRadius: 999, overflow: 'hidden', marginTop: 12, backgroundColor: '#E5E7EB' },
  barNet: { backgroundColor: GREEN },
  barFee: { backgroundColor: '#E24B4B' },
  barLegend: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  barLegendText: { fontSize: 11.5, color: '#6B7280', fontWeight: '600' },
  netCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, backgroundColor: '#EEF8E6', borderColor: '#BFE3A6', borderWidth: 1, borderRadius: 14, padding: 14 },
  netIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  netLabel: { fontSize: 14.5, fontWeight: '800', color: '#2F6B07' },
  netHint: { fontSize: 11.5, color: '#4B6B33', marginTop: 1 },
  netValue: { fontSize: 22, fontWeight: '900', color: GREEN, maxWidth: '50%' },
  simRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5, gap: 10 },
  simLabel: { fontSize: 13, color: '#4B5563' },
  simValue: { fontSize: 13.5, fontWeight: '700', color: '#111827', textAlign: 'right', flexShrink: 1 },
  simBold: { fontSize: 15.5, fontWeight: '900', color: GREEN },
  simDivider: { height: 1, backgroundColor: '#E5E7EB', marginVertical: 6 },
  disclaimer: { fontSize: 11.5, color: '#6B7280', marginTop: 12, lineHeight: 17, fontStyle: 'italic' },
  histCard: { backgroundColor: '#fff', borderRadius: 16, padding: 14, marginBottom: 10, ...shadow },
  histHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  histTitle: { fontSize: 14, fontWeight: '800', color: '#111827' },
  histSub: { fontSize: 11.5, color: '#9CA3AF', marginTop: 2 },
  status: { fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  histGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, rowGap: 8 },
  cell: { width: '50%', paddingRight: 8 },
  cellLabel: { fontSize: 11, color: '#9CA3AF' },
  cellValue: { fontSize: 13, fontWeight: '600', color: '#374151', marginTop: 1 },
  bearerTag: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  bearerTagText: { fontSize: 11.5, fontWeight: '700' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#374151', textAlign: 'center' },
  retry: { backgroundColor: BLUE, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10 },
  retryText: { color: '#fff', fontWeight: '800' },
  more: { alignItems: 'center', paddingVertical: 12 },
  moreText: { color: BLUE, fontWeight: '800' },
});
