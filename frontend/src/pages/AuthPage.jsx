import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  HeartPulse,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';

const DEFAULT_DEMO_PASS = 'CampPulse@Demo2026';

export default function AuthPage() {
  const { login, registerAccount, darkMode, language, setLanguage } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = searchParams.get('next') || '';
  const requirePatient = searchParams.get('requirePatient') === '1';
  const isHi = language === 'hi';

  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [email, setEmail] = useState('patient@camppulse.demo');
  const [password, setPassword] = useState(DEFAULT_DEMO_PASS);
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(true);
  const [demoAccounts, setDemoAccounts] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch('/api/v1/auth/demo-accounts')
      .then((res) => setDemoAccounts(res.accounts || []))
      .catch(() => {});
  }, []);

  const routeForRole = (role) => {
    switch (role) {
      case 'DOCTOR':
        return '/portal/doctor';
      case 'ADMIN':
        return '/portal/analytics';
      default:
        return '/portal/patient';
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      let loggedUser;
      if (mode === 'login') {
        loggedUser = await login(email, password);
      } else {
        loggedUser = await registerAccount({
          full_name: fullName,
          email,
          phone,
          password,
          consent_accepted: consent,
        });
      }
      const isSafeInternalNext = nextPath.startsWith('/') && !nextPath.startsWith('//');
      if (isSafeInternalNext && nextPath.startsWith('/register')) {
        if (loggedUser.role === 'PATIENT') {
          navigate(nextPath);
        } else {
          setError(
            isHi
              ? 'स्वास्थ्य शिविर पंजीकरण शुरू करने के लिए कृपया Patient खाते से साइन इन करें।'
              : 'Please sign in with a Patient account (or create one) to continue to camp registration.'
          );
        }
      } else if (isSafeInternalNext) {
        navigate(nextPath);
      } else {
        navigate(routeForRole(loggedUser.role));
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const roleBadgeCls = {
    ADMIN: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    DOCTOR: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
    PATIENT: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  };

  return (
    <div
      className={`min-h-screen md:h-screen md:overflow-hidden flex items-center justify-center px-4 py-4 ${
        darkMode ? 'bg-[#09111d] text-slate-100' : 'bg-[#F7FAFD] text-[#181C1E]'
      }`}
    >
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-[0_8px_30px_rgba(11,31,51,0.06)] overflow-hidden bg-white dark:bg-slate-900">
        {/* Left Brand & Quick Role Selection */}
        <div className="md:col-span-5 bg-[#0B1F33] text-white p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">
                <HeartPulse className="w-4 h-4 text-emerald-400" />
              </div>
              <span className="font-bold text-sm tracking-tight text-white">CAMPPULSE AI</span>
            </div>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 text-[10px] font-semibold">
              <ShieldCheck className="w-3 h-3" />
              <span>{isHi ? 'भूमिका-आधारित सुरक्षित प्रवेश' : 'Role-Scoped Healthcare Access'}</span>
            </div>

            <div>
              <h1 className="text-xl font-bold leading-snug tracking-tight text-white">
                {isHi
                  ? 'एकीकृत स्वास्थ्य शिविर एवं देखभाल पोर्टल'
                  : 'Unified Care, Queue & Automation Portal'}
              </h1>
              <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                {isHi
                  ? 'मरीज़, डॉक्टर और शिविर प्रशासक अपनी निर्धारित भूमिका के अनुसार सुरक्षित रूप से लॉगिन कर सकते हैं।'
                  : 'Access your assigned workspace with strict patient-record isolation and verified permissions.'}
              </p>
            </div>
          </div>

          {demoAccounts.length > 0 && (
            <div className="pt-4 border-t border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <UserCheck className="w-3 h-3 text-emerald-400" />
                  <span>{isHi ? 'त्वरित खाता चयन' : 'Quick Role Selection'}</span>
                </span>
                <span className="text-slate-500">{isHi ? 'भरने के लिए क्लिक करें' : 'Click to fill'}</span>
              </div>
              <div className="space-y-1.5">
                {demoAccounts.map((acc) => {
                  const selected = mode === 'login' && email === acc.email;
                  return (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setEmail(acc.email);
                        setPassword(DEFAULT_DEMO_PASS);
                        setError('');
                      }}
                      className={`w-full text-left px-3 py-1.5 rounded-xl border text-xs transition-all cursor-pointer flex items-center justify-between gap-2 ${
                        selected
                          ? 'bg-emerald-500/15 border-emerald-400/40 ring-1 ring-emerald-400/30'
                          : 'bg-slate-900/70 hover:bg-slate-800/80 border-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate text-xs">{acc.full_name}</div>
                        <div className="text-[10px] text-slate-400 truncate">{acc.email}</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-semibold border shrink-0 ${
                          roleBadgeCls[acc.role] || 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {acc.role}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Form Panel */}
        <div className="md:col-span-7 p-6 md:p-7 flex flex-col justify-center">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-bold text-[#0B1F33] dark:text-white">
                {mode === 'login'
                  ? isHi
                    ? 'अपने खाते में साइन इन करें'
                    : 'Sign in to your workspace'
                  : isHi
                  ? 'नया मरीज़ खाता बनाएं'
                  : 'Create a patient account'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {mode === 'login'
                  ? isHi
                    ? 'हेल्थ पास, परामर्श और दवा रिमाइंडर के लिए साइन इन करें।'
                    : 'Continue to manage registrations, health passes, and consultations.'
                  : isHi
                  ? 'शिविर पंजीकरण और दवा अलर्ट शुरू करने के लिए खाता बनाएं।'
                  : 'Register once for AI camp intake, health passes, and reminders.'}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLanguage(isHi ? 'en' : 'hi')}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {isHi ? 'EN' : 'हिन्दी'}
              </button>
              <Link
                to="/"
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isHi ? 'होम' : 'Home'}</span>
              </Link>
            </div>
          </div>

          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-1.5 mb-4 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/70 dark:border-slate-700">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-[#0B1F33] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F33]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{isHi ? 'साइन इन' : 'Sign In'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setEmail('');
                setPassword('');
                setError('');
              }}
              className={`py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-900 text-[#0B1F33] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F33]'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{isHi ? 'नया खाता (Patient)' : 'Create Patient Account'}</span>
            </button>
          </div>

          {requirePatient && !error && (
            <div className="mb-3 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs font-medium">
              {isHi
                ? <>स्वास्थ्य शिविर पंजीकरण के लिए कृपया <strong>Patient</strong> खाते से साइन इन करें या नया खाता बनाएं।</>
                : <>Please sign in or create a <strong>Patient</strong> account to continue to health-camp registration.</>}
            </div>
          )}

          {error && (
            <div className="mb-3 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isHi ? 'पूरा नाम' : 'Full Name'}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={isHi ? 'जैसे अनन्या शर्मा' : 'e.g. Ananya Sharma'}
                      className="w-full pl-9 pr-3 py-2 rounded-xl border text-sm focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isHi ? 'मोबाइल नंबर (10 अंक)' : '10-Digit Mobile'}
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="9876543210"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border text-sm font-mono focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isHi ? 'ईमेल पता' : 'Email Address'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border text-sm focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isHi ? 'पासवर्ड' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isHi ? 'न्यूनतम 8 अक्षर' : 'Minimum 8 characters'}
                  className="w-full pl-9 pr-10 py-2 rounded-xl border text-sm focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-emerald-700"
                />
                <span>
                  {isHi
                    ? 'मैं सुरक्षित पंजीकरण डेटा भंडारण और दवा अनुस्मारक की सहमति देता/देती हूँ।'
                    : 'I consent to secure registration storage and medication reminder notifications.'}
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isHi ? 'सत्यापन हो रहा है...' : 'Signing in...'}</span>
                </>
              ) : (
                <>
                  <span>
                    {mode === 'login'
                      ? isHi
                        ? 'पोर्टल में प्रवेश करें'
                        : 'Sign In to Portal'
                      : isHi
                      ? 'खाता बनाएं व आगे बढ़ें'
                      : 'Create Patient Account'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
