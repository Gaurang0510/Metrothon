import { createPortal } from 'react-dom';
import { Drawer } from './ui/Drawer';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { AreaId, VehicleType } from '../../../shared/types';
import { useI18n } from '../i18n';
import { parseVoiceIntent, type VoiceIntent } from '../lib/voiceIntent';

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const LOCALE_TO_BCP47 = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
} as const;

export interface VoiceApplyOptions {
  area: AreaId | 'ALL';
  vehicleType: VehicleType;
  fee: VoiceIntent['fee'];
  nearMe: boolean;
  action?: 'SEARCH' | 'RESERVE' | 'DIRECTIONS' | 'ANSWER';
  laneId?: string | null;
  spokenReply?: string | null;
}

export function VoiceAssistantBar({
  onApplySearch,
  lastSpokenAnswer,
  userCoords,
}: {
  onApplySearch: (opts: VoiceApplyOptions) => void;
  lastSpokenAnswer: string | null;
  userCoords?: { lat: number; lng: number } | null;
}) {
  const { t, locale } = useI18n();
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

  const runAiAssist = useCallback(
    async (transcript: string) => {
      setAiThinking(true);
      setAiReply(null);
      try {
        const res = await fetch('/api/ai/assist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript,
            locale,
            lat: userCoords?.lat,
            lng: userCoords?.lng,
          }),
        });
        const data = await res.json();
        setAiThinking(false);
        if (res.ok && data?.ok) {
          if (data.spokenReply) {
            setAiReply(data.spokenReply);
            speak(data.spokenReply);
          }
          setOpen(false);
          onApplySearch({
            area: data.area ?? 'ALL',
            vehicleType: data.vehicleType ?? '2W',
            fee: data.fee ?? undefined,
            nearMe: Boolean(data.nearMe),
            action: data.action ?? 'SEARCH',
            laneId: data.laneId ?? null,
            spokenReply: data.spokenReply ?? null,
          });
          setHeardText(null);
          setLiveTranscript(null);
          setPendingIntent(null);
          return;
        }
      } catch {
        setAiThinking(false);
      }
      // Fallback to local intent parser if network/API fails
      setPendingIntent(parseVoiceIntent(transcript));
    },
    [locale, onApplySearch, speak, userCoords]
  );

  const startListening = () => {
    if (!recognitionCtor || listening) return;
    setVoiceError(null);
    setLiveTranscript(null);
    setHeardText(null);
    setAiReply(null);
    setPendingIntent(null);
    setFollowUp(null);
    try {
      window.localStorage.setItem('gullypass_voice_notice_seen_v1', '1');
      setShowPrivacyNotice(false);
    } catch {
      // Ignore storage errors
    }

    const rec = new recognitionCtor();
    rec.lang = LOCALE_TO_BCP47[locale];
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    recRef.current = rec;

    let gotResult = false;
    timeoutRef.current = window.setTimeout(() => {
      if (!gotResult) {
        rec.abort();
        setListening(false);
        setVoiceError(t('voice.errTimeout'));
      }
    }, 8000);

    rec.onresult = (event) => {
      const results = event.results as unknown as ArrayLike<{
        isFinal?: boolean;
        0?: { transcript?: string };
      }>;
      let combined = '';
      let isFinal = false;
      for (let i = 0; i < results.length; i += 1) {
        const item = results[i];
        combined += item?.[0]?.transcript ?? '';
        if (item?.isFinal) isFinal = true;
      }
      const clean = combined.trim();
      if (clean) {
        gotResult = true;
        setLiveTranscript(clean);
      }
      if (isFinal) {
        if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
        setListening(false);
        if (!clean) {
          setVoiceError(t('voice.errNoSpeech'));
          return;
        }
        setHeardText(clean);
        void runAiAssist(clean);
      }
    };

    rec.onerror = (event) => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      setListening(false);
      const err = event.error;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        setVoiceError(t('voice.errDenied'));
      } else if (err === 'network') {
        setVoiceError(t('voice.errNetwork'));
      } else {
        setVoiceError(t('voice.errNoSpeech'));
      }
    };

    rec.onend = () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      setListening(false);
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
      {open && createPortal(
        <Drawer open={open} onClose={close} title={t('voice.speak')} side="bottom">
          {!speechSupported ? <p>{t('voice.unsupported')}</p> : (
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
                    listening
                      ? 'bg-emerald-500 text-[#062118] animate-pulse'
                      : 'glass-cta'
                  }`}
                >
                  <Mic className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{listening ? t('voice.listening') : t('voice.tryAgain')}</span>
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

              {heardText && !followUp && (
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
