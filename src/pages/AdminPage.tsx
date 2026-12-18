import { useEffect, useState } from 'react';
import { MessageCircle, RotateCcw, Send, ShieldCheck } from 'lucide-react';
import type {
  AreaId,
  CaptainProfile,
  ParityOverride,
  ParkingRecord,
  VehicleType,
  WhatsAppResponse,
} from '../types';
import { AREA_CENTERS } from '../types';
import { useGullyPass } from '../context/GullyPassContext';
import { NagpurMap } from '../components/NagpurMap';

function formatEventTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleTimeString();
  }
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

export function AdminPage({ compact = false }: { compact?: boolean }) {
  const {
    state,
    setParityOverride,
    checkIn,
    resetDemo,
    sendWhatsAppMock,
    fetchCaptains,
    fetchParkingRecords,
  } = useGullyPass();

  const [focusLaneId, setFocusLaneId] = useState<string | null>(null);
  const [waArea, setWaArea] = useState<AreaId>('Sitabuldi');
  const [waVehicle, setWaVehicle] = useState<VehicleType>('2W');
  const [waMessage, setWaMessage] = useState('PARK');
  const [waResponse, setWaResponse] = useState<WhatsAppResponse | null>(null);
  const [waBusy, setWaBusy] = useState(false);

  const [dataTab, setDataTab] = useState<'LANES' | 'CAPTAINS' | 'RECORDS'>('LANES');
  const [captains, setCaptains] = useState<CaptainProfile[]>([]);
  const [records, setRecords] = useState<ParkingRecord[]>([]);
  const [retentionDays, setRetentionDays] = useState(7);

  useEffect(() => {
    if (compact) return;
    let cancelled = false;
    Promise.all([fetchCaptains(), fetchParkingRecords()]).then(([caps, recData]) => {
      if (!cancelled) {
        setCaptains(caps);
        setRecords(recData.records);
        setRetentionDays(recData.retentionDays);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [compact, fetchCaptains, fetchParkingRecords, state?.events.length]);

  if (!state) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 text-center text-body-md text-light-on-surface-variant">
        Loading Traffic Police Digital Twin...
      </div>
    );
  }

  const handleParity = (override: ParityOverride) => {
    setParityOverride(override);
  };

  const handleTestWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaBusy(true);
    const [lat, lng] = AREA_CENTERS[waArea].center;
    const resp = await sendWhatsAppMock({
      message: waMessage,
      lat,
      lng,
      vehicleType: waVehicle,
    });
    setWaResponse(resp);
    setWaBusy(false);
  };

  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-4'
          : 'max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5'
      }
    >
      {/* Header Controls: Global Odd/Even Override + Reset */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1
            className={
              compact ? 'text-title-lg text-light-on-surface' : 'text-headline-lg text-light-on-surface'
            }
          >
            Traffic Control Digital Twin
          </h1>
          <p className="text-body-md text-light-on-surface-variant">
            Global rule toggle updates Driver, Captain, and Map views in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex items-center p-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant"
            role="group"
            aria-label="Global Odd Even override"
          >
            {(['AUTO', 'ODD', 'EVEN'] as ParityOverride[]).map((mode) => {
              const active = state.parityOverride === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleParity(mode)}
                  className={`px-3 py-1.5 rounded-sm text-label-sm whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-status-legal text-on-status-legal'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {mode === 'AUTO' ? `Auto (${state.calendarParity})` : `${mode} DAY`}
                </button>
              );
            })}
          </div>

          {!compact && (
            <button
              type="button"
              onClick={resetDemo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-label-sm text-light-on-surface hover:bg-light-surface-container-low transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Demo</span>
            </button>
          )}
        </div>
      </section>

      {/* KPI Strip */}
      <section className={`grid ${compact ? 'grid-cols-2 gap-3' : 'grid-cols-2 lg:grid-cols-4 gap-4'}`}>
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-4">
          <p className="text-label-sm text-light-on-surface-variant">Utilization</p>
          <p className="font-mono text-2xl font-bold text-light-on-surface tabular-nums mt-1">
            {state.kpis.utilizationPercent}%
          </p>
          <p className="text-label-sm text-light-on-surface-variant mt-0.5 tabular-nums">
            {state.kpis.totalCapacity} legal spots
          </p>
        </div>
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-4">
          <p className="text-label-sm text-light-on-surface-variant">Active Check-Ins</p>
          <p className="font-mono text-2xl font-bold text-status-legal tabular-nums mt-1">
            {state.kpis.totalActiveCheckIns}
          </p>
          <p className="text-label-sm text-light-on-surface-variant mt-0.5">60m auto-release</p>
        </div>
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-4">
          <p className="text-label-sm text-light-on-surface-variant">Avg Confidence</p>
          <p className="font-mono text-2xl font-bold text-status-free tabular-nums mt-1">
            {state.kpis.avgConfidence}%
          </p>
          <p className="text-label-sm text-light-on-surface-variant mt-0.5">Time-decay weighted</p>
        </div>
        <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-4">
          <p className="text-label-sm text-light-on-surface-variant">Open Legal Lanes</p>
          <p className="font-mono text-2xl font-bold text-light-on-surface tabular-nums mt-1">
            {state.kpis.legalOpenLanes}/{state.kpis.totalLanes}
          </p>
          <p className="text-label-sm text-light-on-surface-variant mt-0.5 tabular-nums">
            {state.kpis.disabledLanes} rule-closed · {state.kpis.fullLanes} full
          </p>
        </div>
      </section>

      {/* Map + Event Log */}
      <div className={compact ? 'flex flex-col gap-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'}>
        <div className={compact ? 'w-full' : 'lg:col-span-8 w-full'}>
          <NagpurMap
            lanes={state.lanes}
            focusLaneId={focusLaneId}
            heightClass={compact ? 'h-[280px]' : 'h-[480px]'}
            onCheckIn={(lane, vt) => checkIn(lane.id, vt, `Admin check-in (${vt})`)}
            compact={compact}
          />
        </div>

        <section
          className={`${compact ? 'w-full' : 'lg:col-span-4 w-full'} bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-4 flex flex-col gap-3`}
          aria-label="Real-time event log"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-light-outline-variant/60">
            <h2 className="text-title-md text-light-on-surface">Live Event Log</h2>
            <span className="text-label-sm text-light-on-surface-variant tabular-nums">
              {state.events.length} events
            </span>
          </div>
          <div className={`divide-y divide-light-outline-variant/40 overflow-y-auto ${compact ? 'max-h-52' : 'max-h-[410px]'}`}>
            {state.events.slice(0, 20).map((evt) => (
              <div key={evt.id} className="py-2.5 flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-label-sm text-light-secondary">{evt.category}</span>
                  <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                    {formatEventTime(evt.timestamp)}
                  </span>
                </div>
                <p className="text-body-md text-light-on-surface leading-snug">{evt.title}</p>
                <p className="text-label-sm text-light-on-surface-variant">{evt.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Database Tables + WhatsApp Webhook Tester */}
      {!compact && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center p-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <button
                  type="button"
                  onClick={() => setDataTab('LANES')}
                  className={`px-3 py-1 rounded-sm text-label-sm whitespace-nowrap ${
                    dataTab === 'LANES'
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  Side Lanes ({state.lanes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDataTab('CAPTAINS')}
                  className={`px-3 py-1 rounded-sm text-label-sm whitespace-nowrap ${
                    dataTab === 'CAPTAINS'
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  Captains ({captains.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDataTab('RECORDS')}
                  className={`px-3 py-1 rounded-sm text-label-sm whitespace-nowrap ${
                    dataTab === 'RECORDS'
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {retentionDays}d Records ({records.length})
                </button>
              </div>

              <span className="inline-flex items-center gap-1 text-label-sm text-light-on-surface-variant">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                {dataTab === 'RECORDS'
                  ? `Auto-purged after ${retentionDays} days`
                  : `Effective: ${state.effectiveParity} Day`}
              </span>
            </div>

            {dataTab === 'LANES' && (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                    <th className="py-2 pr-3 font-semibold">Lane</th>
                    <th className="py-2 pr-3 font-semibold">Area</th>
                    <th className="py-2 pr-3 font-semibold">Rule</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 pr-3 font-semibold text-right">2W Free</th>
                    <th className="py-2 pr-3 font-semibold text-right">4W Free</th>
                    <th className="py-2 text-right font-semibold">Conf</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/40">
                  {state.lanes.map((lane) => {
                    const statusTone =
                      lane.status === 'GREEN'
                        ? 'bg-status-free-container text-on-status-free-container'
                        : lane.status === 'YELLOW'
                          ? 'bg-status-filling-container text-on-status-filling-container'
                          : lane.status === 'RED'
                            ? 'bg-status-full-container text-on-status-full-container'
                            : 'bg-slate-100 text-slate-700';
                    return (
                      <tr
                        key={lane.id}
                        onClick={() => setFocusLaneId(lane.id)}
                        className="cursor-pointer hover:bg-light-surface-container-low/70 transition-colors"
                      >
                        <td className="py-2.5 pr-3 text-label-md text-light-on-surface whitespace-nowrap">
                          {lane.name}
                        </td>
                        <td className="py-2.5 pr-3 text-body-md text-light-on-surface-variant whitespace-nowrap">
                          {lane.area}
                        </td>
                        <td className="py-2.5 pr-3 text-label-sm text-light-on-surface-variant whitespace-nowrap">
                          {lane.rule === 'all_days'
                            ? 'All days'
                            : lane.rule === 'even_only'
                              ? 'Even only'
                              : 'Odd only'}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <span className={`inline-block px-2 py-0.5 rounded-sm text-label-sm ${statusTone}`}>
                            {lane.status}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-label-md tabular-nums">
                          {lane.free2W}/{lane.capacity2W}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-label-md tabular-nums">
                          {lane.free4W}/{lane.capacity4W}
                        </td>
                        <td className="py-2.5 text-right font-mono text-label-md tabular-nums text-light-on-surface-variant">
                          {lane.confidence}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {dataTab === 'CAPTAINS' && (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                    <th className="py-2 pr-3 font-semibold">Badge</th>
                    <th className="py-2 pr-3 font-semibold">Name</th>
                    <th className="py-2 pr-3 font-semibold">Mobile</th>
                    <th className="py-2 pr-3 font-semibold">Assigned Lane</th>
                    <th className="py-2 pr-3 font-semibold">Shift</th>
                    <th className="py-2 font-semibold">Last Login</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/40">
                  {captains.map((cap) => (
                    <tr key={cap.id}>
                      <td className="py-2.5 pr-3 font-mono text-label-sm text-light-secondary whitespace-nowrap">
                        {cap.badgeId}
                      </td>
                      <td className="py-2.5 pr-3 text-label-md text-light-on-surface whitespace-nowrap">
                        {cap.fullName}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-label-sm text-light-on-surface-variant whitespace-nowrap">
                        {cap.mobile}
                      </td>
                      <td className="py-2.5 pr-3 text-body-md text-light-on-surface whitespace-nowrap">
                        {cap.assignedLaneName}
                      </td>
                      <td className="py-2.5 pr-3 text-label-sm text-light-on-surface-variant whitespace-nowrap">
                        {cap.shift}
                      </td>
                      <td className="py-2.5 text-label-sm text-light-on-surface-variant whitespace-nowrap tabular-nums">
                        {cap.lastLoginAt ? formatRecordDate(cap.lastLoginAt) : 'Never'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {dataTab === 'RECORDS' && (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant/60 text-label-sm text-light-on-surface-variant">
                    <th className="py-2 pr-3 font-semibold">Time</th>
                    <th className="py-2 pr-3 font-semibold">Type</th>
                    <th className="py-2 pr-3 font-semibold">Lane</th>
                    <th className="py-2 pr-3 font-semibold">Status / Vehicle</th>
                    <th className="py-2 font-semibold">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/40">
                  {records.slice(0, 30).map((rec) => (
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

          <section className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-status-free shrink-0" aria-hidden="true" />
              <h2 className="text-title-md text-light-on-surface">WhatsApp Webhook Test</h2>
            </div>
            <p className="text-label-sm text-light-on-surface-variant">
              Sends a simulated payload to <span className="font-mono">POST /api/whatsapp</span>.
            </p>
            <form onSubmit={handleTestWhatsApp} className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={waArea}
                  onChange={(e) => setWaArea(e.target.value as AreaId)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-2.5 py-2 text-label-sm text-light-on-surface"
                  aria-label="Origin area"
                >
                  <option value="Sitabuldi">Sitabuldi</option>
                  <option value="Dharampeth">Dharampeth</option>
                  <option value="Sadar">Sadar</option>
                </select>
                <select
                  value={waVehicle}
                  onChange={(e) => setWaVehicle(e.target.value as VehicleType)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-2.5 py-2 text-label-sm text-light-on-surface"
                  aria-label="Vehicle type"
                >
                  <option value="2W">2W (Bike)</option>
                  <option value="4W">4W (Car)</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={waMessage}
                  onChange={(e) => setWaMessage(e.target.value)}
                  className="flex-1 bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface"
                  aria-label="WhatsApp message"
                />
                <button
                  type="submit"
                  disabled={waBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm bg-status-free text-on-status-free text-label-sm hover:bg-light-primary disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Send</span>
                </button>
              </div>
            </form>

            {waResponse && (
              <div className="bg-status-free-container text-on-status-free-container rounded-md p-3 font-mono text-[12px] whitespace-pre-wrap leading-relaxed break-all">
                {waResponse.reply}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
