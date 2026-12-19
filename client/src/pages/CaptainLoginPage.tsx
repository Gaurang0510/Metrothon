import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RecaptchaVerifier, signInWithPhoneNumber, signOut } from 'firebase/auth';
import type { ConfirmationResult } from 'firebase/auth';
import { ArrowLeft, CheckCircle2, IdCard, KeyRound, ShieldCheck, Smartphone, UserPlus } from 'lucide-react';
import type { CaptainShift, TelecomOperator } from '../../../shared/types';
import { useGullyPass } from '../context/GullyPassContext';
import { useI18n } from '../i18n';
import { auth, firebaseProjectId } from '../lib/firebase';

const SHIFTS: CaptainShift[] = [
  'Morning (7am-2pm)',
  'Evening (2pm-9pm)',
  'Full Day (8am-8pm)',
];

const OPERATORS: TelecomOperator[] = ['Jio', 'Airtel', 'Vi', 'BSNL'];

interface CaptainLoginPageProps {
  compact?: boolean;
  onAuthenticated?: () => void;
}

function mapFirebasePhoneError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return `Phone Sign-In is not enabled yet in Firebase Console (${firebaseProjectId}). Enable Authentication → Sign-in method → Phone, or switch to Preview OTP (Demo) below.`;
    case 'auth/unauthorized-domain':
      return `This domain is not allowlisted in Firebase Console (${firebaseProjectId}) → Authentication → Settings → Authorized domains. Add the app URL, or switch to Preview OTP (Demo) below.`;
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
      return 'reCAPTCHA verification failed in this browser frame. Try again or switch to Preview OTP (Demo).';
    case 'auth/too-many-requests':
      return 'Too many SMS attempts. Wait a minute or switch to Preview OTP (Demo).';
    case 'auth/invalid-verification-code':
      return 'Invalid 6-digit OTP code. Please check the SMS and try again.';
    case 'auth/code-expired':
      return 'This OTP has expired. Request a new code.';
    case 'auth/quota-exceeded':
      return 'Firebase SMS quota exceeded for today. Use Firebase test phone numbers or Preview OTP (Demo).';
    default:
      return err instanceof Error ? err.message : 'Unable to send Firebase SMS OTP.';
  }
}

export function CaptainLoginPage({ compact = false, onAuthenticated }: CaptainLoginPageProps) {
  const navigate = useNavigate();
  const {
    state,
    captain,
    sendCaptainOtp,
    verifyCaptainOtp,
    checkCaptainMobile,
    verifyCaptainFirebaseToken,
    registerCaptain,
  } = useGullyPass();
  const { t } = useI18n();
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const recaptchaContainerId = `firebase-recaptcha-${reactId}`;

  const [tab, setTab] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [authMode, setAuthMode] = useState<'FIREBASE' | 'PREVIEW'>('FIREBASE');

  // OTP Login state
  const [mobile, setMobile] = useState('');
  const [otpStep, setOtpStep] = useState<'PHONE' | 'OTP'>('PHONE');
  const [otp, setOtp] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [notRegisteredFlag, setNotRegisteredFlag] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginNotice, setLoginNotice] = useState('');

  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const confirmationRef = useRef<ConfirmationResult | null>(null);

  // Registration state
  const [regFullName, setRegFullName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regLaneId, setRegLaneId] = useState('variety-square-2');
  const [regShift, setRegShift] = useState<CaptainShift>('Morning (7am-2pm)');
  const [regIdLast4, setRegIdLast4] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regEmergency, setRegEmergency] = useState('');
  const [regOperator, setRegOperator] = useState<TelecomOperator>('Jio');
  const [regError, setRegError] = useState('');
  const [regBusy, setRegBusy] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());

  const clearRecaptcha = () => {
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear();
      } catch {
        // Ignore clear errors
      }
      recaptchaRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearRecaptcha();
    };
  }, []);

  useEffect(() => {
    if (captain && !compact) {
      navigate('/captain', { replace: true });
    }
  }, [captain, compact, navigate]);

  useEffect(() => {
    if (otpStep !== 'OTP' && cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
      setCooldownSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpStep, cooldownSec]);

  const remainingOtpSec = otpExpiresAt ? Math.max(0, Math.floor((otpExpiresAt - nowMs) / 1000)) : 0;
  const formatMmSs = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  const handleSwitchMode = (mode: 'FIREBASE' | 'PREVIEW') => {
    clearRecaptcha();
    confirmationRef.current = null;
    setAuthMode(mode);
    setOtpStep('PHONE');
    setOtp('');
    setPreviewOtp(null);
    setLoginError('');
    setLoginNotice('');
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = mobile.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleaned)) {
      setLoginError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    setLoginBusy(true);
    setLoginError('');
    setLoginNotice('');
    setNotRegisteredFlag(false);

    if (authMode === 'FIREBASE') {
      // Pre-check Captain registration so unregistered numbers do not burn SMS quota
      const check = await checkCaptainMobile(cleaned);
      if (!check.ok) {
        setLoginBusy(false);
        setLoginError(check.error ?? 'Could not verify registration status.');
        return;
      }
      if (!check.registered) {
        setLoginBusy(false);
        setNotRegisteredFlag(true);
        setLoginError('This mobile number is not registered as a Lane Captain. Please register first.');
        return;
      }
      if (!check.active) {
        setLoginBusy(false);
        setLoginError('This Captain account has been deactivated by Admin.');
        return;
      }

      try {
        clearRecaptcha();
        const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
          size: 'invisible',
        });
        recaptchaRef.current = verifier;
        const confirmation = await signInWithPhoneNumber(auth, `+91${cleaned}`, verifier);
        confirmationRef.current = confirmation;
        setOtpStep('OTP');
        setOtp('');
        setPreviewOtp(null);
        setOtpExpiresAt(Date.now() + 5 * 60 * 1000);
        setCooldownSec(30);
        setLoginNotice(`Firebase SMS OTP sent to +91 ${cleaned}.`);
      } catch (err) {
        clearRecaptcha();
        setLoginError(mapFirebasePhoneError(err));
      } finally {
        setLoginBusy(false);
      }
      return;
    }

    // Legacy Preview / SMS Gateway OTP mode
    const res = await sendCaptainOtp(cleaned);
    setLoginBusy(false);

    if (!res.ok) {
      setLoginError(res.error ?? 'Unable to send OTP.');
      setNotRegisteredFlag(Boolean(res.notRegistered));
      return;
    }

    setOtpStep('OTP');
    setOtp('');
    setOtpExpiresAt(res.expiresAt ?? Date.now() + 5 * 60 * 1000);
    setCooldownSec(30);
    setPreviewOtp(res.deliveryMode === 'preview' ? (res.previewOtp ?? null) : null);
    setLoginNotice(
      res.deliveryMode === 'sms_gateway'
        ? `OTP sent to ${res.maskedMobile ?? cleaned}.`
        : `OTP generated for ${res.maskedMobile ?? cleaned}.`
    );
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedOtp = otp.replace(/\D/g, '');
    if (cleanedOtp.length !== 6) {
      setLoginError('Enter the 6-digit OTP.');
      return;
    }

    setLoginBusy(true);
    setLoginError('');

    if (authMode === 'FIREBASE') {
      try {
        if (!confirmationRef.current) {
          setLoginError('OTP session expired. Please resend the code.');
          setLoginBusy(false);
          return;
        }
        const cred = await confirmationRef.current.confirm(cleanedOtp);
        const idToken = await cred.user.getIdToken();
        const res = await verifyCaptainFirebaseToken(idToken);
        // Sign out Firebase client session right after minting backend RBAC token
        signOut(auth).catch(() => {});
        clearRecaptcha();
        confirmationRef.current = null;
        setLoginBusy(false);

        if (!res.ok) {
          setLoginError(res.error ?? 'Unable to sign in.');
          if (res.notRegistered) setNotRegisteredFlag(true);
          return;
        }
        if (onAuthenticated) onAuthenticated();
        else if (!compact) navigate('/captain', { replace: true });
      } catch (err) {
        setLoginBusy(false);
        setLoginError(mapFirebasePhoneError(err));
      }
      return;
    }

    const res = await verifyCaptainOtp(mobile.replace(/\D/g, ''), cleanedOtp);
    setLoginBusy(false);

    if (!res.ok) {
      setLoginError(res.error ?? 'Invalid OTP.');
      return;
    }

    if (onAuthenticated) {
      onAuthenticated();
    } else if (!compact) {
      navigate('/captain', { replace: true });
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    setRegBusy(true);

    const res = await registerCaptain({
      fullName: regFullName.trim(),
      mobile: regMobile.replace(/\D/g, ''),
      assignedLaneId: regLaneId,
      shift: regShift,
      idProofLast4: regIdLast4.replace(/\D/g, ''),
      address: regAddress.trim(),
      emergencyContact: regEmergency.replace(/\D/g, ''),
      upiOperator: regOperator,
    });

    setRegBusy(false);
    if (!res.ok) {
      setRegError(res.error ?? 'Registration failed.');
      return;
    }

    const registeredPhone = regMobile.replace(/\D/g, '');
    setMobile(registeredPhone);
    setTab('LOGIN');
    setOtpStep('PHONE');
    setNotRegisteredFlag(false);
    setLoginError('');
    setLoginNotice('Registered successfully! Tap Send OTP to sign in.');
  };

  const jumpToRegisterWithPhone = () => {
    setRegMobile(mobile.replace(/\D/g, ''));
    setTab('REGISTER');
    setRegError('');
    setNotRegisteredFlag(false);
  };

  const lanes = state?.lanes ?? [];

  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-3'
          : 'max-w-lg mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col gap-5'
      }
    >
      {!compact && (
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-md bg-light-secondary text-light-on-secondary flex items-center justify-center shrink-0">
            <IdCard className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-headline-lg text-light-on-surface leading-tight">
              {t('captainLogin.title')}
            </h1>
            <p className="text-label-sm text-light-on-surface-variant">
              {t('captainLogin.subtitle')}
            </p>
          </div>
        </div>
      )}

      <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-5 sm:p-6 flex flex-col gap-5">
        {/* Hidden invisible reCAPTCHA anchor for Firebase Phone Auth */}
        <div id={recaptchaContainerId} />

        {/* Segmented Tabs: Login vs Register */}
        <div className="grid grid-cols-2 p-1 rounded-md bg-light-surface-container-low border border-light-outline-variant gap-1">
          <button
            type="button"
            onClick={() => {
              setTab('LOGIN');
              setLoginError('');
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-sm text-label-md transition-colors whitespace-nowrap ${
              tab === 'LOGIN'
                ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('captainLogin.tabLogin')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('REGISTER');
              setRegError('');
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-sm text-label-md transition-colors whitespace-nowrap ${
              tab === 'REGISTER'
                ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('captainLogin.tabRegister')}</span>
          </button>
        </div>

        {/* OTP Provider Selector (Firebase Phone Auth vs Demo Preview OTP) */}
        {tab === 'LOGIN' && (
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleSwitchMode('FIREBASE')}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-sm border text-label-sm transition-colors ${
                  authMode === 'FIREBASE'
                    ? 'bg-status-legal-container border-status-legal text-on-status-legal-container'
                    : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface-variant'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('captainLogin.firebaseMode')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('PREVIEW')}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-sm border text-label-sm transition-colors ${
                  authMode === 'PREVIEW'
                    ? 'bg-status-legal-container border-status-legal text-on-status-legal-container'
                    : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface-variant'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('captainLogin.previewMode')}</span>
              </button>
            </div>
            {authMode === 'FIREBASE' && (
              <p className="text-[11px] text-light-on-surface-variant">
                {t('captainLogin.firebaseHint')}
              </p>
            )}
          </div>
        )}

        {/* LOGIN TAB: STEP 1 (PHONE) */}
        {tab === 'LOGIN' && otpStep === 'PHONE' && (
          <form onSubmit={handleSendOtp} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="captain-login-mobile" className="text-label-md text-light-on-surface">
                {t('captainLogin.mobileLabel')}
              </label>
              <div className="flex items-center border border-light-outline-variant rounded-sm overflow-hidden bg-light-surface-container-low focus-within:outline focus-within:outline-2 focus-within:outline-light-secondary">
                <span className="px-3 py-2.5 text-label-md text-light-on-surface-variant border-r border-light-outline-variant">
                  +91
                </span>
                <input
                  id="captain-login-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={mobile}
                  onChange={(e) => {
                    setMobile(e.target.value.replace(/\D/g, '').slice(0, 10));
                    if (loginError) setLoginError('');
                    if (notRegisteredFlag) setNotRegisteredFlag(false);
                  }}
                  placeholder="9822100001"
                  className="flex-1 bg-transparent px-3 py-2.5 text-body-md text-light-on-surface tabular-nums outline-none"
                />
              </div>
            </div>

            {loginNotice && (
              <div className="bg-status-free-container text-on-status-free-container rounded-sm px-3 py-2 text-label-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{loginNotice}</span>
              </div>
            )}

            {loginError && (
              <div
                role="alert"
                className="bg-status-full-container border border-[#fecaca] text-on-status-full-container rounded-lg px-3 py-2.5 text-label-sm flex flex-col gap-2"
              >
                <span>{loginError}</span>
                {notRegisteredFlag && (
                  <button
                    type="button"
                    onClick={jumpToRegisterWithPhone}
                    className="self-start underline font-semibold hover:opacity-85"
                  >
                    {t('captainLogin.registerNow', { mobile })}
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full py-2.5 rounded-sm bg-light-secondary text-light-on-secondary text-label-md hover:opacity-95 disabled:opacity-50 transition-opacity inline-flex items-center justify-center gap-2"
            >
              <Smartphone className="w-4 h-4" aria-hidden="true" />
              <span>{loginBusy ? t('captainLogin.sending') : t('captainLogin.sendOtp')}</span>
            </button>

            <div className="border-t border-light-outline-variant/60 pt-3 text-label-sm text-light-on-surface-variant flex flex-col gap-1">
              <span>{t('captainLogin.demoHint')}</span>
              <div className="flex flex-wrap gap-2 mt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setMobile('9822100001');
                    setLoginError('');
                    setNotRegisteredFlag(false);
                  }}
                  className="font-mono px-2 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container"
                >
                  9822100001 · Sitabuldi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobile('9822100002');
                    setLoginError('');
                    setNotRegisteredFlag(false);
                  }}
                  className="font-mono px-2 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container"
                >
                  9822100002 · Dharampeth
                </button>
              </div>
            </div>
          </form>
        )}

        {/* LOGIN TAB: STEP 2 (VERIFY OTP) */}
        {tab === 'LOGIN' && otpStep === 'OTP' && (
          <form onSubmit={handleVerifyOtp} className="flex flex-col gap-4">
            <button
              type="button"
              onClick={() => {
                clearRecaptcha();
                setOtpStep('PHONE');
                setOtp('');
                setPreviewOtp(null);
                setLoginError('');
              }}
              className="self-start inline-flex items-center gap-1 text-label-sm text-light-on-surface-variant hover:text-light-on-surface"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('captainLogin.changeNumber')}</span>
            </button>

            <div className="flex flex-col gap-1">
              <p className="text-body-md text-light-on-surface">
                {t('captainLogin.otpLabel')} ·{' '}
                <span className="font-mono font-semibold">+91 {mobile}</span>
              </p>
              <p className="text-label-sm text-light-on-surface-variant tabular-nums">
                {t('captainLogin.expiresIn', { time: formatMmSs(remainingOtpSec) })}
              </p>
            </div>

            {previewOtp && authMode === 'PREVIEW' && (
              <div className="bg-status-legal-container text-on-status-legal-container border border-status-legal/20 rounded-md px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="text-label-sm">
                  <p>{t('captainLogin.previewSms')}</p>
                  <p className="font-mono text-title-md tracking-widest mt-0.5 tabular-nums">
                    {previewOtp}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOtp(previewOtp)}
                  className="px-2.5 py-1 rounded-sm bg-light-secondary text-light-on-secondary text-label-sm whitespace-nowrap shrink-0"
                >
                  {t('captainLogin.autoFill')}
                </button>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="captain-otp-input" className="text-label-md text-light-on-surface">
                {t('captainLogin.otpLabel')}
              </label>
              <input
                id="captain-otp-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (loginError) setLoginError('');
                }}
                placeholder="123456"
                className="w-full bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3.5 py-2.5 font-mono text-title-lg tracking-[0.35em] text-center text-light-on-surface tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
              />
            </div>

            {loginError && (
              <div className="bg-status-full-container text-on-status-full-container rounded-sm px-3 py-2 text-label-sm">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full py-2.5 rounded-sm bg-status-free text-on-status-free text-label-md hover:bg-light-primary disabled:opacity-50 transition-colors"
            >
              {loginBusy ? t('captainLogin.verifying') : t('captainLogin.verifyBtn')}
            </button>

            <div className="flex items-center justify-center">
              <button
                type="button"
                disabled={cooldownSec > 0 || loginBusy}
                onClick={() => handleSendOtp()}
                className="text-label-sm text-light-secondary disabled:text-light-on-surface-variant hover:underline"
              >
                {cooldownSec > 0
                  ? t('captainLogin.resendIn', { sec: cooldownSec })
                  : t('captainLogin.resend')}
              </button>
            </div>
          </form>
        )}

        {/* REGISTRATION TAB */}
        {tab === 'REGISTER' && (
          <form onSubmit={handleRegister} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1">
              <label htmlFor="reg-fullname" className="text-label-sm text-light-on-surface">
                {t('captainLogin.fullName')} *
              </label>
              <input
                id="reg-fullname"
                type="text"
                required
                value={regFullName}
                onChange={(e) => setRegFullName(e.target.value)}
                placeholder="e.g. Mahesh Kulkarni"
                className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="reg-mobile" className="text-label-sm text-light-on-surface">
                  {t('captainLogin.mobileLabel')} *
                </label>
                <input
                  id="reg-mobile"
                  type="tel"
                  inputMode="numeric"
                  required
                  maxLength={10}
                  value={regMobile}
                  onChange={(e) => setRegMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="98XXXXXXXX"
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="reg-emergency" className="text-label-sm text-light-on-surface">
                  {t('captainLogin.emergency')} *
                </label>
                <input
                  id="reg-emergency"
                  type="tel"
                  inputMode="numeric"
                  required
                  maxLength={10}
                  value={regEmergency}
                  onChange={(e) => setRegEmergency(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="97XXXXXXXX"
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="reg-lane" className="text-label-sm text-light-on-surface">
                {t('captainLogin.assignedLane')} *
              </label>
              <select
                id="reg-lane"
                value={regLaneId}
                onChange={(e) => setRegLaneId(e.target.value)}
                className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
              >
                {lanes.map((lane) => (
                  <option key={lane.id} value={lane.id}>
                    {lane.name} ({lane.area})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="reg-shift" className="text-label-sm text-light-on-surface">
                  {t('captainLogin.shift')} *
                </label>
                <select
                  id="reg-shift"
                  value={regShift}
                  onChange={(e) => setRegShift(e.target.value as CaptainShift)}
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
                >
                  {SHIFTS.map((shift) => (
                    <option key={shift} value={shift}>
                      {shift}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="reg-idlast4" className="text-label-sm text-light-on-surface">
                  {t('captainLogin.idLast4')} *
                </label>
                <input
                  id="reg-idlast4"
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={4}
                  value={regIdLast4}
                  onChange={(e) => setRegIdLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4821"
                  className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 font-mono text-body-md text-light-on-surface tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="reg-address" className="text-label-sm text-light-on-surface">
                {t('captainLogin.address')} *
              </label>
              <input
                id="reg-address"
                type="text"
                required
                value={regAddress}
                onChange={(e) => setRegAddress(e.target.value)}
                placeholder="Street, Ward, Nagpur"
                className="bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-2 text-body-md text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary"
              />
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-label-sm text-light-on-surface">{t('captainLogin.operator')} *</span>
              <div className="grid grid-cols-4 gap-2">
                {OPERATORS.map((op) => (
                  <button
                    key={op}
                    type="button"
                    onClick={() => setRegOperator(op)}
                    className={`py-2 rounded-sm text-label-sm border transition-colors ${
                      regOperator === op
                        ? 'bg-status-legal-container border-status-legal text-on-status-legal-container'
                        : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface hover:bg-light-surface-container'
                    }`}
                  >
                    {op}
                  </button>
                ))}
              </div>
            </div>

            {regError && (
              <div
                role="alert"
                className="bg-status-full-container border border-[#fecaca] text-on-status-full-container rounded-lg px-3 py-2 text-label-sm"
              >
                {regError}
              </div>
            )}

            <button
              type="submit"
              disabled={regBusy}
              className="w-full py-2.5 rounded-sm bg-status-free text-on-status-free text-label-md hover:bg-light-primary disabled:opacity-50 transition-colors mt-1"
            >
              {regBusy ? '...' : t('captainLogin.completeReg')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
