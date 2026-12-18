import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  IdCard,
  LogOut,
  MapPin,
  MessageSquarePlus,
  X,
} from 'lucide-react';
import type { CaptainReportStatus, LanguageMode, ParkingRecord } from '../types';
import { useGullyPass } from '../context/GullyPassContext';
import { ClaimRewardModal } from '../components/ClaimRewardModal';
import { CaptainLoginPage } from './CaptainLoginPage';

const LANGUAGE_OPTIONS: { id: LanguageMode; label: string }[] = [
  { id: 'BILINGUAL', label: 'EN + मराठी / हिन्दी' },
  { id: 'EN', label: 'English' },
  { id: 'MR', label: 'मराठी' },
  { id: 'HI', label: 'हिन्दी' },
];

const BUTTON_META: Record<
  CaptainReportStatus,
  {
    enLabel: string;
    mrLabel: string;
    hiLabel: string;
    bilingualSub: string;
    bilingualShort: string;
    hintEn: string;
    hintMr: string;
    hintHi: string;
    bgClass: string;
    containerClass: string;
    focusClass: string;
    shortcut: string;
  }
> = {
  EMPTY: {
    enLabel: 'EMPTY',
    mrLabel: 'रिकामा',
    hiLabel: 'खाली',
    bilingualSub: 'रिकामा / खाली (6+ spots)',
    bilingualShort: 'रिकामा / खाली',
    hintEn: '6+ spots open',
    hintMr: '६+ जागा रिकाम्या',
    hintHi: '6+ जगह खाली',
    bgClass: 'bg-status-free text-on-status-free',
    containerClass: 'text-on-status-free-container bg-status-free-container',
    focusClass: 'focus-visible:outline-light-primary',
    shortcut: '1',
  },
  HALF: {
    enLabel: 'HALF FULL',
    mrLabel: 'अर्धा भरलेला',
    hiLabel: 'आधा भरा',
    bilingualSub: 'अर्धा भरलेला / आधा भरा',
    bilingualShort: 'अर्धा भरलेला / आधा भरा',
    hintEn: '2–5 spots left',
    hintMr: '२–५ जागा शिल्लक',
    hintHi: '2–5 जगह बाकी',
    bgClass: 'bg-status-filling text-on-status-filling',
    containerClass: 'text-on-status-filling-container bg-status-filling-container',
    focusClass: 'focus-visible:outline-status-filling',
    shortcut: '2',
  },
  FULL: {
    enLabel: 'FULL',
    mrLabel: 'पूर्ण भरलेला',
    hiLabel: 'पूरा भरा',
    bilingualSub: 'पूर्ण भरलेला / पूरा भरा',
    bilingualShort: 'पूर्ण भरलेला / पूरा भरा',
    hintEn: 'No spots open',
    hintMr: 'जागा उपलब्ध नाही',
    hintHi: 'जगह उपलब्ध नहीं',
    bgClass: 'bg-status-full text-on-status-full',
    containerClass: 'text-on-status-full-container bg-status-full-container',
    focusClass: 'focus-visible:outline-status-full',
    shortcut: '3',
  },
};

function toDevanagariDigits(value: number | string): string {
  const map: Record<string, string> = {
    '0': '०',
    '1': '१',
    '2': '२',
    '3': '३',
    '4': '४',
    '5': '५',
    '6': '६',
    '7': '७',
    '8': '८',
    '9': '९',
  };
  return String(value).replace(/[0-9]/g, (d) => map[d] ?? d);
}

function formatRecordDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function CaptainPage({ compact = false }: { compact?: boolean }) {
  const { state, captain, logoutCaptain, reportStatus, claimReward, fetchParkingRecords } =
    useGullyPass();
  const [selectedLaneId, setSelectedLaneId] = useState<string>('variety-square-2');
  const [language, setLanguage] = useState<LanguageMode>('BILINGUAL');
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [laneMenuOpen, setLaneMenuOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [justSent, setJustSent] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [records, setRecords] = useState<ParkingRecord[]>([]);
  const [retentionDays, setRetentionDays] = useState(7);

  const langRef = useRef<HTMLDivElement>(null);
  const laneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (captain?.assignedLaneId) {
      setSelectedLaneId(captain.assignedLaneId);
    }
  }, [captain?.assignedLaneId]);

  useEffect(() => {
    if (!captain || compact) return;
    let cancelled = false;
    fetchParkingRecords().then((res) => {
      if (!cancelled) {
        setRecords(res.records);
        setRetentionDays(res.retentionDays);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [captain, compact, fetchParkingRecords, state?.events.length]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (langRef.current && !langRef.current.contains(e.target as Node)) setLangMenuOpen(false);
      if (laneRef.current && !laneRef.current.contains(e.target as Node)) setLaneMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const selectedLane = useMemo(() => {
    if (!state) return null;
    return state.lanes.find((l) => l.id === selectedLaneId) ?? state.lanes[0];
  }, [state, selectedLaneId]);

  const handleReport = async (status: CaptainReportStatus) => {
    if (!selectedLane || !captain) return;
    const trimmed = noteDraft.trim();
    const ok = await reportStatus(selectedLane.id, status, trimmed || undefined);
    if (ok) {
      setJustSent(true);
      if (trimmed) {
        setNoteDraft('');
        setNoteOpen(false);
      }
    }
  };

  useEffect(() => {
    if (compact || !captain) return;
    function handleKey(e: KeyboardEvent) {
      if (claimOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === '1') handleReport('EMPTY');
      else if (e.key === '2') handleReport('HALF');
      else if (e.key === '3') handleReport('FULL');
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  // Require registered Captain Mobile + OTP login
  if (!captain) {
    return <CaptainLoginPage compact={compact} />;
  }

  if (!state || !selectedLane) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 text-center text-body-md text-light-on-surface-variant">
        Loading Lane Captain console...
      </div>
    );
  }

  const currentMeta = BUTTON_META[selectedLane.captainStatus];
  const isUnlocked = state.weeklyUpdateCount >= state.weeklyTarget;
  const progressPct = Math.min(100, Math.round((state.weeklyUpdateCount / state.weeklyTarget) * 100));
  const latestClaim = state.claims.length > 0 ? state.claims[0] : null;
  const countDev = toDevanagariDigits(state.weeklyUpdateCount);
  const amtDev = toDevanagariDigits(state.rewardAmount);

  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-4'
          : 'max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6'
      }
    >
      {/* Captain Sub-Header with Identity & Sign Out */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-md bg-light-secondary text-light-on-secondary flex items-center justify-center shrink-0">
            <IdCard className="w-[22px] h-[22px]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-title-lg text-light-on-surface truncate">{captain.fullName}</h1>
            <p className="text-label-sm text-light-on-surface-variant truncate">
              {captain.badgeId} · {captain.shift} · {captain.mobile}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!compact && (
            <div className="relative" ref={langRef}>
              <button
                type="button"
                onClick={() => setLangMenuOpen((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-light-surface-container-low border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-light-surface-container transition-colors whitespace-nowrap"
              >
                <span>{LANGUAGE_OPTIONS.find((o) => o.id === language)?.label}</span>
                <ChevronDown className="w-3.5 h-3.5 text-light-on-surface-variant" aria-hidden="true" />
              </button>
              {langMenuOpen && (
                <div className="absolute right-0 mt-2 w-48 bg-light-surface-container-lowest border border-light-outline-variant rounded-md py-1 shadow-sm z-30">
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setLanguage(opt.id);
                        setLangMenuOpen(false);
                      }}
                      className={`w-full px-3 py-2 text-left text-label-md flex items-center justify-between ${
                        language === opt.id
                          ? 'bg-light-surface-container-low text-light-secondary'
                          : 'text-light-on-surface hover:bg-light-surface-container-low'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {language === opt.id && <Check className="w-4 h-4" aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={logoutCaptain}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-status-full-container hover:text-on-status-full-container transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </div>

      {/* Assigned Lane Banner */}
      <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-label-sm text-light-on-surface-variant">
            {language === 'EN'
              ? 'Assigned Lane'
              : language === 'MR'
                ? 'तुमची लेन'
                : language === 'HI'
                  ? 'आपकी लेन'
                  : 'Assigned Lane / तुमची लेन'}
          </span>

          <div className="relative" ref={laneRef}>
            <button
              type="button"
              onClick={() => setLaneMenuOpen((p) => !p)}
              className="group inline-flex items-center gap-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary rounded-sm"
            >
              <h2 className={`${compact ? 'text-title-lg' : 'text-headline-lg'} text-light-on-surface`}>
                {language === 'MR' || language === 'HI' ? selectedLane.localName : selectedLane.name}
              </h2>
              <ChevronDown
                className="w-5 h-5 text-light-on-surface-variant group-hover:text-light-on-surface shrink-0"
                aria-hidden="true"
              />
            </button>

            {laneMenuOpen && (
              <div className="absolute left-0 mt-2 w-80 max-w-[calc(100vw-3rem)] bg-light-surface-container-lowest border border-light-outline-variant rounded-md py-1.5 shadow-sm z-30 max-h-72 overflow-y-auto">
                {state.lanes.map((lane) => (
                  <button
                    key={lane.id}
                    type="button"
                    onClick={() => {
                      setSelectedLaneId(lane.id);
                      setJustSent(false);
                      setLaneMenuOpen(false);
                    }}
                    className={`w-full px-3.5 py-2.5 text-left flex items-start justify-between gap-3 ${
                      lane.id === selectedLane.id
                        ? 'bg-light-surface-container-low'
                        : 'hover:bg-light-surface-container-low'
                    }`}
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <MapPin className="w-4 h-4 mt-0.5 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-label-md text-light-on-surface truncate">
                          {language === 'MR' || language === 'HI' ? lane.localName : lane.name}
                        </p>
                        <p className="text-label-sm text-light-on-surface-variant">
                          {lane.area} · {lane.status}
                        </p>
                      </div>
                    </div>
                    {lane.id === selectedLane.id && (
                      <Check className="w-4 h-4 text-light-secondary shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center px-3 py-1 rounded-full bg-status-legal-container text-on-status-legal-container text-label-sm">
            {state.effectiveParity} Day
          </span>
          <p
            role="status"
            className={`text-label-md rounded-sm px-3 py-1 tabular-nums ${currentMeta.containerClass}`}
          >
            {justSent
              ? `Sent: ${currentMeta.enLabel} (${currentMeta.bilingualShort}) • Just now`
              : `Current: ${currentMeta.enLabel} • Updated ${selectedLane.minutesSinceUpdate}m ago`}
          </p>
        </div>
      </section>

      {/* 3 Giant 1-Tap Color-Coded Buttons */}
      <section className="flex flex-col gap-3" aria-label="1-tap lane occupancy reporter">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-title-lg text-light-on-surface">
            {language === 'EN'
              ? 'Tap Lane Status:'
              : language === 'MR'
                ? 'स्थिती निवडा:'
                : language === 'HI'
                  ? 'स्थिति चुनें:'
                  : 'Tap Lane Status / स्थिती निवडा:'}
          </p>
          {!compact && (
            <button
              type="button"
              onClick={() => setNoteOpen((p) => !p)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-label-sm text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"
            >
              {noteOpen ? <X className="w-3.5 h-3.5" aria-hidden="true" /> : <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>Add note</span>
            </button>
          )}
        </div>

        {noteOpen && !compact && (
          <input
            type="text"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            maxLength={140}
            placeholder="Optional note sent with your next status tap..."
            className="w-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md px-3.5 py-2.5 text-body-md text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
          />
        )}

        <div className={`grid ${compact ? 'grid-cols-1 gap-3' : 'grid-cols-1 md:grid-cols-3 gap-4'} items-stretch`}>
          {(['EMPTY', 'HALF', 'FULL'] as CaptainReportStatus[]).map((status) => {
            const meta = BUTTON_META[status];
            const isSelected = selectedLane.captainStatus === status;
            return (
              <button
                key={status}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleReport(status)}
                className={`${compact ? 'min-h-[96px] p-4 flex-row items-center' : 'min-h-[180px] p-6 flex-col justify-between'} rounded-lg flex gap-4 text-left transition-transform duration-100 ease-out active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${meta.bgClass} ${meta.focusClass} ${
                  isSelected ? 'ring-2 ring-light-on-surface ring-offset-2 ring-offset-light-surface' : ''
                }`}
              >
                <div className={compact ? 'shrink-0' : 'w-full flex items-start justify-between'}>
                  {status === 'EMPTY' && <CheckCircle2 className={compact ? 'w-10 h-10' : 'w-12 h-12'} aria-hidden="true" />}
                  {status === 'HALF' && <Clock className={compact ? 'w-10 h-10' : 'w-12 h-12'} aria-hidden="true" />}
                  {status === 'FULL' && <Ban className={compact ? 'w-10 h-10' : 'w-12 h-12'} aria-hidden="true" />}
                  {!compact && (
                    <span className="font-mono text-label-sm bg-black/15 px-2 py-0.5 rounded-sm tabular-nums">
                      {isSelected ? 'Active' : `Key ${meta.shortcut}`}
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className={`${compact ? 'text-title-lg' : 'text-headline-lg'}`}>
                    {language === 'MR' ? meta.mrLabel : language === 'HI' ? meta.hiLabel : meta.enLabel}
                  </span>
                  <span className="text-title-md opacity-95">
                    {language === 'EN'
                      ? meta.hintEn
                      : language === 'MR'
                        ? meta.hintMr
                        : language === 'HI'
                          ? meta.hintHi
                          : meta.bilingualSub}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Reward Tracker Footer Card */}
      <footer className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Award className="w-[26px] h-[26px] text-status-free shrink-0" aria-hidden="true" />
            <span className="text-title-lg text-light-on-surface tabular-nums">
              {state.weeklyUpdateCount} updates this week • ₹{state.rewardAmount} recharge{' '}
              {isUnlocked ? 'unlocked' : 'in progress'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!compact && (
              <span className="text-body-md text-light-on-surface-variant">
                आठवड्याचे {countDev} अपडेट पूर्ण • ₹{amtDev} मोबाईल रिचार्ज तयार आहे.
              </span>
            )}
            {isUnlocked && !compact && (
              <button
                type="button"
                onClick={() => setClaimOpen(true)}
                className="px-3.5 py-1.5 rounded-sm bg-status-free text-on-status-free text-label-sm hover:bg-light-primary transition-colors"
              >
                {latestClaim ? 'View claim' : `Claim ₹${state.rewardAmount}`}
              </button>
            )}
          </div>
        </div>
        <div className="w-full h-3 rounded-full bg-light-surface-container-low overflow-hidden border border-light-outline-variant">
          <div
            className="h-full bg-status-free rounded-full transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </footer>

      {/* 7-Day Parking Records History */}
      {!compact && (
        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-light-outline-variant/60">
            <h2 className="text-title-md text-light-on-surface">
              Parking Records (Last {retentionDays} Days)
            </h2>
            <span className="text-label-sm text-light-on-surface-variant">
              Auto-deleted after 1 week · {records.length} stored
            </span>
          </div>
          {records.length === 0 ? (
            <p className="py-4 text-body-md text-light-on-surface-variant">
              No parking records logged in the past {retentionDays} days yet.
            </p>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                  <th className="py-2 pr-3 font-semibold">Date & Time</th>
                  <th className="py-2 pr-3 font-semibold">Type</th>
                  <th className="py-2 pr-3 font-semibold">Lane</th>
                  <th className="py-2 pr-3 font-semibold">Detail</th>
                  <th className="py-2 font-semibold">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/40">
                {records.slice(0, 15).map((rec) => (
                  <tr key={rec.id}>
                    <td className="py-2 pr-3 text-label-sm text-light-on-surface-variant whitespace-nowrap tabular-nums">
                      {formatRecordDate(rec.createdAt)}
                    </td>
                    <td className="py-2 pr-3 text-label-sm text-light-secondary whitespace-nowrap">
                      {rec.recordType}
                    </td>
                    <td className="py-2 pr-3 text-body-md text-light-on-surface whitespace-nowrap">
                      {rec.laneName}
                    </td>
                    <td className="py-2 pr-3 text-label-sm text-light-on-surface whitespace-nowrap">
                      {rec.status ?? rec.vehicleType ?? '—'}
                      {rec.note ? ` · ${rec.note}` : ''}
                    </td>
                    <td className="py-2 text-body-md text-light-on-surface-variant whitespace-nowrap">
                      {rec.captainName ?? 'Driver'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      <ClaimRewardModal
        open={claimOpen}
        rewardAmount={state.rewardAmount}
        existingClaim={latestClaim}
        onClose={() => setClaimOpen(false)}
        onSubmitClaim={(phone, operator) => {
          claimReward(phone, operator);
        }}
      />
    </div>
  );
}
