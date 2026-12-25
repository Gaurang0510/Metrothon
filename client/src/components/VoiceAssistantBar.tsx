import { useGullyPass } from '../context/GullyPassContext';
import { getDeviceId } from '../lib/deviceId';
import { createPortal } from 'react-dom';
import { Drawer } from './ui/Drawer';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mic, RotateCcw, Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { AreaId, ComputedLane, VehicleType } from '../../../shared/types';
import type {
  VoiceAction,
  VoiceHelpTourTarget,
  VoiceLocaleTarget,
  VoicePageTarget,
  VoiceSortOption,
  VoiceThemeTarget,
  VoiceViewTarget,
} from '../../../shared/voiceCommands';
import { useI18n } from '../i18n';
import { useTheme } from '../context/ThemeContext';
import { useOnboarding } from '../context/OnboardingContext';
import {
  parseFullVoiceCommand,
  parseVoiceIntent,
  pickBestVoiceTranscript,
  WEBSITE_VOICE_VOCABULARY,
  type VoiceIntent,
} from '../lib/voiceIntent';

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechGrammarListLike {
  addFromString: (grammar: string, weight?: number) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous?: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  grammars?: SpeechGrammarListLike;
  onresult: ((event: { results: ArrayLike<SpeechRecognitionResultLike> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;
type SpeechGrammarListCtor = new () => SpeechGrammarListLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function getSpeechGrammarListCtor(): SpeechGrammarListCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechGrammarList?: SpeechGrammarListCtor;
    webkitSpeechGrammarList?: SpeechGrammarListCtor;
  };
  return w.SpeechGrammarList ?? w.webkitSpeechGrammarList ?? null;
}

const LOCALE_TO_BCP47 = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
} as const;

const VOICE_QUICK_EXAMPLES = [
  'Free bike Sitabuldi',
  'Reserve car Sadar',
  'I parked here',
  'Sort by nearest',
  'My reservations',
  'Dark mode',
  'Open Captain',
] as const;

export interface VoiceApplyOptions {
  area: AreaId | 'ALL';
  vehicleType: VehicleType;
  fee: VoiceIntent['fee'];
  nearMe: boolean;
  action?: VoiceAction;
  laneId?: string | null;
  searchQuery?: string | null;
  sortBy?: VoiceSortOption | null;
  openOnly?: boolean;
  targetView?: VoiceViewTarget | null;
  spokenReply?: string | null;
}

export function VoiceAssistantBar({
  onApplySearch,
  lastSpokenAnswer,
  userCoords,
  lanes,
}: {
  onApplySearch: (opts: VoiceApplyOptions) => void;
  lastSpokenAnswer: string | null;
  userCoords?: { lat: number; lng: number } | null;
  lanes?: ComputedLane[];
}) {
  const { t, locale, setLocale } = useI18n();
  const { rememberIntent } = useGullyPass();
  const navigate = useNavigate();
  const { setTheme } = useTheme();
  const { openHelp, openTour } = useOnboarding();
  const recognitionCtor = getSpeechRecognitionCtor();
  const speechSupported = Boolean(recognitionCtor);

  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState<string | null>(null);
  const [heardText, setHeardText] = useState<string | null>(null);
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [pendingIntent, setPendingIntent] = useState<VoiceIntent | null>(null);
  const [followUp, setFollowUp] = useState<'VEHICLE' | 'AREA_OR_NEAR' | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [showPrivacyNotice, setShowPrivacyNotice] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('gullypass_voice_notice_seen_v1') !== '1';
    } catch {
      return true;
    }
  });

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const latestTranscriptRef = useRef<string>('');
  const latestAltsRef = useRef<string[]>([]);
  const finalHandledRef = useRef<boolean>(false);

  const speak = useCallback(
    (text: string) => {
      if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = LOCALE_TO_BCP47[locale];
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore TTS errors on unsupported devices
      }
    },
    [locale, muted]
  );

  useEffect(() => {
    if (lastSpokenAnswer) {
      speak(lastSpokenAnswer);
    }
  }, [lastSpokenAnswer, speak]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      recRef.current?.abort();
    };
  }, []);

  const executeStructuredCommand = useCallback(
    (cmd: {
      action?: VoiceAction;
      area?: AreaId | 'ALL';
      vehicleType?: VehicleType;
      fee?: 'free' | 'paid' | null;
      nearMe?: boolean;
      laneId?: string | null;
      searchQuery?: string | null;
      sortBy?: VoiceSortOption | null;
      openOnly?: boolean;
      targetPage?: VoicePageTarget | null;
      targetTheme?: VoiceThemeTarget | null;
      targetLocale?: VoiceLocaleTarget | null;
      targetView?: VoiceViewTarget | null;
      helpTour?: VoiceHelpTourTarget | null;
      spokenReply?: string | null;
    }) => {
      const action = cmd.action ?? 'SEARCH';
      if (cmd.spokenReply) {
        setAiReply(cmd.spokenReply);
        speak(cmd.spokenReply);
      }

      if (action === 'SET_THEME' && cmd.targetTheme) {
        setTheme(cmd.targetTheme);
        setOpen(false);
        return;
      }
      if (action === 'SET_LOCALE' && cmd.targetLocale) {
        setLocale(cmd.targetLocale);
        setOpen(false);
        return;
      }
      if (action === 'NAVIGATE_PAGE' && cmd.targetPage) {
        setOpen(false);
        navigate(cmd.targetPage);
        return;
      }
      if (action === 'OPEN_HELP') {
        setOpen(false);
        if (cmd.helpTour && cmd.helpTour !== 'help') {
          openTour(cmd.helpTour);
        } else {
          openHelp();
        }
        return;
      }

      setOpen(false);
      onApplySearch({
        area: cmd.area ?? 'ALL',
        vehicleType: cmd.vehicleType ?? '2W',
        fee: cmd.fee ?? undefined,
        nearMe: Boolean(cmd.nearMe),
        action,
        laneId: cmd.laneId ?? null,
        searchQuery: cmd.searchQuery ?? null,
        sortBy: cmd.sortBy ?? null,
        openOnly: Boolean(cmd.openOnly),
        targetView: cmd.targetView ?? null,
        spokenReply: cmd.spokenReply ?? null,
      });
    },
    [navigate, onApplySearch, openHelp, openTour, setLocale, setTheme, speak]
  );

  const runAiAssist = useCallback(
    async (transcript: string, alternatives: string[] = []) => {
      setAiThinking(true);
      setAiReply(null);
      try {
        const res = await fetch('/api/ai/assist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-device-id': getDeviceId() },
          body: JSON.stringify({
            transcript,
            alternatives,
            locale,
            lat: userCoords?.lat,
            lng: userCoords?.lng,
          }),
        });
        const data = await res.json();
        setAiThinking(false);
        if (res.ok && data?.ok) {
          if (data.intent) rememberIntent(data.intent);
          executeStructuredCommand(data);
          setHeardText(null);
          setLiveTranscript(null);
          setPendingIntent(null);
          return;
        }
      } catch {
        setAiThinking(false);
      }

      // Offline / network fallback trained on all website words and local lanes
      const localCmd = parseFullVoiceCommand(
        transcript,
        lanes,
        locale,
        userCoords?.lat,
        userCoords?.lng
      );
      if (
        localCmd.action !== 'SEARCH' ||
        localCmd.areaExplicit ||
        localCmd.vehicleExplicit ||
        localCmd.nearMe ||
        localCmd.laneId ||
        localCmd.fee
      ) {
        executeStructuredCommand(localCmd);
        setHeardText(null);
        setLiveTranscript(null);
        setPendingIntent(null);
        return;
      }

      setPendingIntent(parseVoiceIntent(localCmd.normalizedTranscript));
    },
    [executeStructuredCommand, lanes, locale, userCoords, rememberIntent]
  );

  const startListening = () => {
    if (!recognitionCtor || listening) return;
    setVoiceError(null);
    setLiveTranscript(null);
    setHeardText(null);
    setAiReply(null);
    setPendingIntent(null);
    setFollowUp(null);
    latestTranscriptRef.current = '';
    latestAltsRef.current = [];
    finalHandledRef.current = false;

    try {
      window.localStorage.setItem('gullypass_voice_notice_seen_v1', '1');
      setShowPrivacyNotice(false);
    } catch {
      // Ignore storage errors
    }

    const rec = new recognitionCtor();
    rec.lang = LOCALE_TO_BCP47[locale];
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 5;

    // Provide JSGF grammar hints of website terms and Nagpuri lane names when supported
    const GrammarListCtor = getSpeechGrammarListCtor();
    if (GrammarListCtor) {
      try {
        const terms = new Set<string>(WEBSITE_VOICE_VOCABULARY);
        if (lanes) {
          for (const l of lanes) {
            terms.add(l.name);
            terms.add(l.area);
          }
        }
        const escaped = [...terms]
          .map((term) => term.replace(/[^a-zA-Z0-9\s-]/g, '').trim())
          .filter(Boolean);
        if (escaped.length > 0) {
          const list = new GrammarListCtor();
          list.addFromString(`#JSGF V1.0; grammar parkease; public <command> = ${escaped.join(' | ')};`, 1);
          rec.grammars = list;
        }
      } catch {
        // Ignore if browser rejects JSGF grammar
      }
    }

    recRef.current = rec;

    timeoutRef.current = window.setTimeout(() => {
      if (!finalHandledRef.current && latestTranscriptRef.current) {
        finalHandledRef.current = true;
        rec.stop();
        setListening(false);
        setHeardText(latestTranscriptRef.current);
        void runAiAssist(latestTranscriptRef.current, latestAltsRef.current);
      } else if (!latestTranscriptRef.current) {
        rec.abort();
        setListening(false);
        setVoiceError(t('voice.errTimeout'));
      }
    }, 8500);

    rec.onresult = (event) => {
      const results = event.results;
      const altBucket: string[] = [];
      let combinedPrimary = '';
      let isFinal = false;

      for (let i = 0; i < results.length; i += 1) {
        const item = results[i];
        if (!item) continue;
        combinedPrimary += `${item[0]?.transcript ?? ''} `;
        if (item.isFinal) isFinal = true;
        for (let a = 0; a < Math.min(item.length ?? 0, 5); a += 1) {
          const alt = item[a]?.transcript?.trim();
          if (alt) altBucket.push(alt);
        }
      }

      const uniqueAlts = [...new Set([combinedPrimary.trim(), ...altBucket].filter(Boolean))];
      const best = pickBestVoiceTranscript(uniqueAlts, lanes);

      if (best) {
        latestTranscriptRef.current = best;
        latestAltsRef.current = uniqueAlts;
        setLiveTranscript(best);
      }

      if (isFinal && !finalHandledRef.current) {
        finalHandledRef.current = true;
        if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
        setListening(false);
        if (!best) {
          setVoiceError(t('voice.errNoSpeech'));
          return;
        }
        setHeardText(best);
        void runAiAssist(best, uniqueAlts);
      }
    };

    rec.onerror = (event) => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      setListening(false);
      if (finalHandledRef.current) return;
      const err = event.error;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        setVoiceError(t('voice.errDenied'));
      } else if (err === 'network') {
        setVoiceError(t('voice.errNetwork'));
      } else if (latestTranscriptRef.current) {
        finalHandledRef.current = true;
        setHeardText(latestTranscriptRef.current);
        void runAiAssist(latestTranscriptRef.current, latestAltsRef.current);
      } else {
        setVoiceError(t('voice.errNoSpeech'));
      }
    };

    rec.onend = () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      setListening(false);
      // Capture interim speech if browser ended recognition before emitting isFinal
      if (!finalHandledRef.current && latestTranscriptRef.current) {
        finalHandledRef.current = true;
        setHeardText(latestTranscriptRef.current);
        void runAiAssist(latestTranscriptRef.current, latestAltsRef.current);
      }
    };

    setListening(true);
    rec.start();
  };

  const handleConfirmHeard = () => {
    if (!pendingIntent) return;
    if (pendingIntent.missing === 'VEHICLE') {
      setFollowUp('VEHICLE');
      speak(t('voice.askVehicle'));
      return;
    }
    if (pendingIntent.missing === 'AREA_OR_NEAR') {
      setFollowUp('AREA_OR_NEAR');
      speak(t('voice.askArea'));
      return;
    }
    setOpen(false);
    onApplySearch({
      area: pendingIntent.area ?? 'ALL',
      vehicleType: pendingIntent.vehicleType ?? '2W',
      fee: pendingIntent.fee,
      nearMe: pendingIntent.nearMe,
    });
    setHeardText(null);
    setPendingIntent(null);
  };

  const handleFollowUpChoice = (choice: { vehicleType?: VehicleType; area?: AreaId; nearMe?: boolean }) => {
    if (!pendingIntent) return;
    const next: VoiceIntent = {
      ...pendingIntent,
      vehicleType: choice.vehicleType ?? pendingIntent.vehicleType,
      area: choice.area ?? pendingIntent.area,
      nearMe: choice.nearMe ?? pendingIntent.nearMe,
    };
    setOpen(false);
    onApplySearch({
      area: next.area ?? 'ALL',
      vehicleType: next.vehicleType ?? '2W',
      fee: next.fee,
      nearMe: next.nearMe,
    });
    setHeardText(null);
    setPendingIntent(null);
    setFollowUp(null);
  };

  const close = () => {
    if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    recRef.current?.abort();
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t('voice.speak')}
        onClick={() => {
          setVoiceError(null);
          setOpen(true);
          if (speechSupported && !listening) {
            startListening();
          }
        }}
        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full min-h-12 min-w-12 sm:px-5 text-sm font-bold border border-[var(--pe-free-border)] bg-[var(--pe-free-bg)] text-[var(--pe-free-ink)] hover:brightness-95"
      >
        <Mic className="size-5" aria-hidden="true" />
        <span className="hidden sm:inline">{t('voice.speak')}</span>
      </button>
      {open &&
        createPortal(
          <Drawer open={open} onClose={close} title={t('voice.speak')} side="bottom">
            {!speechSupported ? (
              <p>{t('voice.unsupported')}</p>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (listening) {
                        recRef.current?.stop();
                        setListening(false);
                      } else {
                        startListening();
                      }
                    }}
                    className={`min-h-[52px] px-5 py-2.5 rounded-full font-bold text-base inline-flex items-center justify-center gap-2.5 shadow-sm transition-all ${
                      listening ? 'bg-emerald-500 text-[#062118] animate-pulse' : 'glass-cta'
                    }`}
                  >
                    <Mic className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span>{listening ? t('voice.listening') : t('voice.speak')}</span>
                  </button>

                  <div className="flex items-center gap-2">
                    {lastSpokenAnswer && (
                      <button
                        type="button"
                        onClick={() => speak(lastSpokenAnswer)}
                        className="min-h-[44px] px-3.5 py-2 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] inline-flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
                        <span>{t('voice.replay')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-pressed={muted}
                      onClick={() => {
                        setMuted((m) => !m);
                        if (!muted && 'speechSynthesis' in window) window.speechSynthesis.cancel();
                      }}
                      aria-label={muted ? t('voice.unmute') : t('voice.mute')}
                      className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-full glass-pill text-label-sm font-semibold text-[var(--pe-ink)] inline-flex items-center gap-1.5"
                    >
                      {muted ? (
                        <VolumeX className="w-4 h-4 text-amber-500" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-4 h-4 text-[#10b981]" aria-hidden="true" />
                      )}
                      <span className="hidden sm:inline">{muted ? t('voice.unmute') : t('voice.mute')}</span>
                    </button>
                  </div>
                </div>

                {showPrivacyNotice && (
                  <p className="text-label-sm text-[var(--pe-ink-muted)]">{t('voice.privacy')}</p>
                )}

                {liveTranscript && listening && (
                  <div className="glass-inset rounded-2xl p-3">
                    <p className="text-sm font-semibold text-[var(--pe-ink)]">“{liveTranscript}”</p>
                  </div>
                )}

                {aiThinking && (
                  <p className="text-label-sm font-semibold text-[#10b981]">
                    Understanding with ParkEase AI...
                  </p>
                )}

                {aiReply && (
                  <div className="glass-inset rounded-2xl p-3">
                    <p className="text-sm font-semibold text-[var(--pe-ink)]">{aiReply}</p>
                  </div>
                )}

                {voiceError && (
                  <p role="alert" className="text-label-sm font-semibold text-amber-700 dark:text-amber-300">
                    {voiceError}
                  </p>
                )}

                {!heardText && !aiThinking && (
                  <div className="flex flex-col gap-1.5 pt-1">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--pe-ink-muted)]">
                      <Sparkles className="w-3.5 h-3.5 text-[#10b981]" aria-hidden="true" />
                      Try saying a ParkEase command:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {VOICE_QUICK_EXAMPLES.map((cmd) => (
                        <button
                          key={cmd}
                          type="button"
                          onClick={() => {
                            if (listening) recRef.current?.abort();
                            setListening(false);
                            setHeardText(cmd);
                            void runAiAssist(cmd, [cmd]);
                          }}
                          className="px-3 py-1.5 rounded-full glass-pill text-xs font-semibold text-[var(--pe-ink)] hover:bg-[var(--pe-surface-subtle)] transition-colors"
                        >
                          “{cmd}”
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {heardText && !followUp && !aiThinking && (
                  <div className="glass-inset rounded-2xl p-4 flex flex-col gap-3">
                    <div>
                      <span className="text-label-sm text-[var(--pe-ink-muted)]">{t('voice.heard')}</span>
                      <p className="text-xl font-bold text-[var(--pe-ink)] mt-0.5">“{heardText}”</p>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={handleConfirmHeard}
                        className="min-h-[48px] px-4 py-2.5 rounded-2xl glass-cta text-base font-bold"
                      >
                        {t('voice.yesSearch')}
                      </button>
                      <button
                        type="button"
                        onClick={startListening}
                        className="min-h-[48px] px-4 py-2.5 rounded-2xl glass-pill text-base font-bold text-[var(--pe-ink)]"
                      >
                        {t('voice.tryAgain')}
                      </button>
                    </div>
                  </div>
                )}

                {followUp === 'VEHICLE' && (
                  <div className="glass-inset rounded-2xl p-4 flex flex-col gap-3">
                    <p className="text-base font-bold text-[var(--pe-ink)]">{t('voice.askVehicle')}</p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleFollowUpChoice({ vehicleType: '2W' })}
                        className="min-h-[48px] px-4 py-2.5 rounded-2xl glass-cta text-base font-bold"
                      >
                        {t('picker.twoWheeler')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFollowUpChoice({ vehicleType: '4W' })}
                        className="min-h-[48px] px-4 py-2.5 rounded-2xl glass-pill text-base font-bold text-[var(--pe-ink)]"
                      >
                        {t('picker.fourWheeler')}
                      </button>
                    </div>
                  </div>
                )}

                {followUp === 'AREA_OR_NEAR' && (
                  <div className="glass-inset rounded-2xl p-4 flex flex-col gap-3">
                    <p className="text-base font-bold text-[var(--pe-ink)]">{t('voice.askArea')}</p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleFollowUpChoice({ nearMe: true })}
                        className="min-h-[48px] px-4 py-2.5 rounded-2xl glass-cta text-base font-bold"
                      >
                        {t('driver.nearest')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFollowUpChoice({ area: 'Sitabuldi' })}
                        className="min-h-[48px] px-4 py-2.5 rounded-2xl glass-pill text-base font-bold text-[var(--pe-ink)]"
                      >
                        Sitabuldi
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Drawer>,
          document.body
        )}
    </>
  );
}
