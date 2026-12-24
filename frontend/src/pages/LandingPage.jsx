import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowRight, Bot, Calendar, CheckCircle2, FileSearch,
  HeartPulse, Lock, MapPin, MessageSquare, Pill, QrCode, ShieldCheck, Users
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import StatusBadge, { formatStatusLabel } from '../components/StatusBadge';

export default function LandingPage() {
  const { user, language, setLanguage } = useAuth();
  const [camps, setCamps] = useState([]);
  const [loadingCamps, setLoadingCamps] = useState(true);
  const isHi = language === 'hi';

  useEffect(() => {
    apiFetch('/api/v1/camps?page_size=6')
      .then((res) => setCamps(res.items || []))
      .catch(() => setCamps([]))
      .finally(() => setLoadingCamps(false));
  }, []);

  const dashboardRoute =
    user?.role === 'DOCTOR'
      ? '/portal/doctor'
      : user?.role === 'ADMIN'
      ? '/portal/analytics'
      : '/portal/patient';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Navigation */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#0B1F33] flex items-center justify-center">
              <HeartPulse className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <span className="font-bold text-base tracking-tight text-[#0B1F33]">CAMPPULSE AI</span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#camps" className="hover:text-[#0B1F33]">{isHi ? 'स्वास्थ्य शिविर' : 'Health Camps'}</a>
            <a href="#workflow" className="hover:text-[#0B1F33]">{isHi ? 'देखभाल प्रक्रिया' : 'Care Workflow'}</a>
            <a href="#safety" className="hover:text-[#0B1F33]">{isHi ? 'AI सुरक्षा' : 'AI Safety'}</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setLanguage(isHi ? 'en' : 'hi')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
            >
              {isHi ? 'Switch to EN' : 'हिन्दी'}
            </button>
            {user ? (
              <Link
                to={dashboardRoute}
                className="px-4 py-2 rounded-lg bg-[#0B1F33] hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <span>{isHi ? `पोर्टल खोलें (${user.role})` : `Open Portal (${user.role})`}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold"
                >
                  {isHi ? 'साइन इन' : 'Sign In'}
                </Link>
                <Link
                  to={user?.role === 'PATIENT' ? '/register' : '/login?next=%2Fregister&requirePatient=1'}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <span>{isHi ? 'रजिस्टर करें' : 'Register Now'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="bg-[#0B1F33] text-white py-14 md:py-20 px-4 md:px-8 border-b border-slate-800">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-5">
            <h1 className="text-3xl md:text-5xl font-bold tracking-tight leading-tight">
              {isHi
                ? 'स्वास्थ्य शिविर पंजीकरण से निरंतर दवा देखभाल तक'
                : 'Intelligent Health-Camp Intake & Continuous Medication Care'}
            </h1>
            <p className="text-slate-300 text-base md:text-lg max-w-2xl leading-relaxed">
              {isHi
                ? 'बोलकर या चैट से 6-चरण पंजीकरण, वास्तविक UiPath RPA द्वारा Excel व डिजिटल QR पास निर्माण, डॉक्टर पर्चा सत्यापन, और समयबद्ध दवा अनुस्मारक।'
                : 'CampPulse AI unifies bilingual conversational registration, real UiPath RPA spreadsheet & report orchestration, immediate prescription understanding, and persistent post-camp medication reminders.'}
            </p>
            <div className="pt-2">
              <Link
                to={user?.role === 'PATIENT' ? '/register' : '/login?next=%2Fregister&requirePatient=1'}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-sm"
              >
                <span>{isHi ? 'पंजीकरण शुरू करें' : 'Start Registration'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5 grid grid-cols-2 gap-3">
            {[
              {
                icon: MessageSquare,
                title: isHi ? 'द्विभाषी AI पंजीकरण' : 'Bilingual AI Intake',
                desc: isHi ? 'हिंदी, अंग्रेज़ी व हिंग्लिश चैट + आवाज़ एवं सटीक सत्यापन' : 'EN / HI / Hinglish chat + neural voice & deterministic validation',
              },
              {
                icon: Bot,
                title: isHi ? 'UiPath RPA इंजन' : 'UiPath RPA Engine',
                desc: isHi ? 'कतार-आधारित Excel सिंक, सत्यापन, रिपोर्ट और लॉक रिकवरी' : 'Queue-based Excel sync, verification readback, reports & recovery',
              },
              {
                icon: FileSearch,
                title: isHi ? 'पर्चा विश्लेषण' : 'Prescription Vision',
                desc: isHi ? 'दवा उपयोग, सुरक्षा चेतावनी व तुरंत रिमाइंडर सेटअप' : 'Side-by-side clinician verification before schedule activation',
              },
              {
                icon: Pill,
                title: isHi ? 'निरंतर दवा अनुस्मारक' : 'Persistent Reminders',
                desc: isHi ? 'APScheduler दवा अलर्ट, SOS सुरक्षा व पालन एनालिटिक्स' : 'APScheduler dose alerts, PRN safety, & adherence analytics',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.title} className="p-4 rounded-xl bg-slate-900/90 border border-slate-800">
                  <Icon className="w-5 h-5 text-emerald-400 mb-2" />
                  <h3 className="text-sm font-semibold text-white">{card.title}</h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">{card.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Upcoming & Open Health Camps */}
      <section id="camps" className="py-12 px-4 md:px-8 max-w-7xl mx-auto w-full">
        <div className="mb-6">
          <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">{isHi ? 'लाइव अनुसूची' : 'Live Schedule'}</span>
          <h2 className="text-2xl font-bold text-[#0B1F33]">{isHi ? 'आगामी एवं सक्रिय स्वास्थ्य शिविर' : 'Upcoming & Active Health Camps'}</h2>
        </div>

        {loadingCamps ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => <div key={n} className="h-44 rounded-xl bg-slate-200 animate-pulse" />)}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {camps.map((camp) => {
              const isOpen =
                ['REGISTRATION_OPEN', 'IN_PROGRESS'].includes(camp.status) &&
                (camp.registrations_count || 0) < (camp.capacity || Number.MAX_SAFE_INTEGER);
              const closedLabel =
                camp.status === 'UPCOMING'
                  ? isHi
                    ? 'जल्द खुलेगा'
                    : 'Opens Soon'
                  : (camp.registrations_count || 0) >= (camp.capacity || Number.MAX_SAFE_INTEGER)
                  ? isHi
                    ? 'सीटें पूर्ण'
                    : 'Capacity Full'
                  : formatStatusLabel(camp.status, language);
              return (
                <div key={camp.id} className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between shadow-sm">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[11px] font-mono font-semibold text-slate-500">{camp.camp_code}</span>
                      <StatusBadge status={camp.status} />
                    </div>
                    <h3 className="text-base font-bold text-[#0B1F33]">{camp.name}</h3>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2">{camp.description}</p>
                    <div className="mt-3 space-y-1 text-xs text-slate-600">
                      <div className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-emerald-700" /> {camp.location}</div>
                      <div className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5 text-emerald-700" /> {camp.camp_date} ({camp.start_time}–{camp.end_time})</div>
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-xs text-slate-500">{camp.registrations_count} / {camp.capacity} {isHi ? 'पंजीकृत' : 'registered'}</span>
                    {isOpen ? (
                      <Link
                        to={user?.role === 'PATIENT' ? `/register?campId=${camp.id}` : `/login?next=${encodeURIComponent(`/register?campId=${camp.id}`)}&requirePatient=1`}
                        className="px-3 py-1.5 rounded-lg bg-[#0B1F33] text-white text-xs font-semibold hover:bg-slate-800"
                      >
                        {isHi ? 'पंजीकरण करें' : 'Register'}
                      </Link>
                    ) : (
                      <span className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-500 text-xs font-semibold">
                        {closedLabel}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* End-to-End Care Workflow */}
      <section id="workflow" className="py-12 px-4 md:px-8 bg-white border-y border-slate-200">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-2xl font-bold text-[#0B1F33] mb-6">{isHi ? 'संपूर्ण मरीज़ देखभाल प्रक्रिया' : 'End-to-End Patient Journey'}</h2>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            {[
              { step: '01', title: isHi ? 'संवादात्मक पंजीकरण' : 'Conversational Intake', desc: isHi ? 'आवाज़ या चैट से विवरण; Python नियमों से सटीक जांच।' : 'AI extracts details via voice or chat; deterministic Python checks validate inputs.' },
              { step: '02', title: isHi ? 'UiPath पंजीकरण' : 'UiPath Registration', desc: isHi ? 'UiRobot Excel अपडेट करता है, सत्यापन कर QR पास जारी करता है।' : 'UiRobot updates Excel cleanly, verifies cell readback, and issues a signed QR pass.' },
              { step: '03', title: isHi ? 'QR चेक-इन व कतार' : 'QR Check-in & Queue', desc: isHi ? 'कर्मचारी QR स्कैन कर कतार टोकन आवंटित करते हैं।' : 'Staff scans QR token to prevent duplicates and assign station queue numbers.' },
              { step: '04', title: isHi ? 'डॉक्टर व पर्चा' : 'Clinician & Rx Portal', desc: isHi ? 'डॉक्टर परामर्श दर्ज करते हैं और डिजिटल पर्चा पोर्टल पर भेजते हैं।' : 'Doctors record consultations or analyze uploaded prescriptions cleanly.' },
              { step: '05', title: isHi ? 'रिकवरी व दवा पालन' : 'Recovery & Adherence', desc: isHi ? 'दवा समय अलर्ट सक्रिय होते हैं और खुराक का पालन ट्रैक होता है।' : 'Confirmed reminder schedules trigger persistent alerts and track adherence.' },
            ].map((item) => (
              <div key={item.step} className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-mono font-bold text-emerald-700">{isHi ? `चरण ${item.step}` : `STAGE ${item.step}`}</span>
                <h3 className="text-sm font-bold text-[#0B1F33] mt-1">{item.title}</h3>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Privacy & Responsible AI */}
      <section id="safety" className="py-12 px-4 md:px-8 max-w-7xl mx-auto w-full">
        <div className="rounded-2xl bg-slate-900 text-slate-100 p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>{isHi ? 'गोपनीयता एवं उत्तरदायी AI नीति' : 'Privacy & Non-Negotiable Medical Safety Policy'}</span>
            </div>
            <h3 className="text-xl font-bold">{isHi ? 'मानव-निरीक्षित चिकित्सकीय शासन' : 'Human-in-the-Loop Clinical Governance'}</h3>
            <p className="text-xs md:text-sm text-slate-300 leading-relaxed">
              {isHi
                ? 'CampPulse AI एक प्रशासनिक स्वास्थ्य शिविर स्वचालन व दवा-सहायता मंच है। AI स्वयं बीमारी का निदान नहीं करता, दवा नहीं लिखता, न खुराक बदलता है।'
                : 'CampPulse AI is an administrative healthcare automation and medication-support tool—not an autonomous clinical decision system. AI never diagnoses diseases, prescribes drugs, alters dosages, or triggers reminders without verified records or explicit confirmation.'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-300 shrink-0 bg-slate-800 px-4 py-3 rounded-xl border border-slate-700">
            <Lock className="w-4 h-4 text-emerald-400" />
            <span>{isHi ? 'सुरक्षित हस्ताक्षरित QR • मरीज़ डेटा पृथक्करण' : 'Opaque Signed QR Tokens • Patient Record Isolation'}</span>
          </div>
        </div>
      </section>

      <footer className="mt-auto py-5 px-4 border-t border-slate-200 bg-white text-center text-xs text-slate-500">
        {isHi ? 'कैंपपल्स AI' : 'CampPulse AI'}
      </footer>
    </div>
  );
}
