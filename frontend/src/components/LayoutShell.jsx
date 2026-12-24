import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, Bell, Bot, Calendar, CheckCircle2, ClipboardCheck, Database,
  FileSearch, FileText, HeartPulse, Home, LayoutDashboard, LogOut, Menu,
  Moon, Pill, QrCode, Search, ShieldAlert, Stethoscope,
  Sun, Type, X, Sparkles
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import FloatingAssistant from './FloatingAssistant';
import { formatMealInstruction } from './StatusBadge';

const ROLE_MENUS = {
  PATIENT: [
    { label: 'Home', labelHi: 'होम', path: '/portal/patient', icon: Home },
    { label: 'Find Health Camps', labelHi: 'स्वास्थ्य शिविर', path: '/portal/camps', icon: Calendar },
    { label: 'AI / Form Registration', labelHi: 'पंजीकरण', path: '/register', icon: Sparkles },
    { label: 'My Health Passes', labelHi: 'हेल्थ पास', path: '/portal/passes', icon: QrCode },
    { label: 'Prescription Upload & Vault', labelHi: 'प्रिस्क्रिप्शन वॉल्ट', path: '/portal/prescriptions', icon: FileSearch },
    { label: 'Medicines & AI Assistant', labelHi: 'दवाइयाँ व सहायक', path: '/portal/medicines', icon: Pill },
    { label: 'Schedule & Adherence', labelHi: 'दवा समय व पालन', path: '/portal/adherence', icon: HeartPulse },
    { label: 'Follow-ups', labelHi: 'फॉलो-अप', path: '/portal/follow-ups', icon: Calendar },
  ],
  DOCTOR: [
    { label: 'Doctor Overview', labelHi: 'डॉक्टर डैशबोर्ड', path: '/portal/doctor', icon: Stethoscope },
    { label: 'Live Patient Queue', labelHi: 'रोगी कतार', path: '/portal/queue', icon: ClipboardCheck },
    { label: 'Prescription Vault', labelHi: 'प्रिस्क्रिप्शन वॉल्ट', path: '/portal/prescriptions', icon: FileText },
    { label: 'Medicine Formulary', labelHi: 'दवा संदर्भ', path: '/portal/medicines', icon: Pill },
  ],
  ADMIN: [
    { label: 'Analytics & Copilot', labelHi: 'एनालिटिक्स व कोपायलट', path: '/portal/analytics', icon: LayoutDashboard },
    { label: 'Health Camps Admin', labelHi: 'शिविर प्रबंधन', path: '/portal/camps-admin', icon: Calendar },
    { label: 'Check-in & Live Queue', labelHi: 'क्यूआर व कतार', path: '/portal/queue', icon: QrCode },
    { label: 'RPA Mission Control', labelHi: 'RPA मिशन कंट्रोल', path: '/portal/rpa', icon: Bot },
    { label: 'Users, Roles & Audit', labelHi: 'उपयोगकर्ता व ऑडिट', path: '/portal/admin-users', icon: Database },
  ],
};

export default function LayoutShell({ children }) {
  const { user, logout, darkMode, setDarkMode, largeText, setLargeText, language, setLanguage } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [globalSearch, setGlobalSearch] = useState('');
  const seenCallNotifIdsRef = useRef(new Set());
  const initialNotifLoadRef = useRef(true);

  const menu = ROLE_MENUS[user?.role] || ROLE_MENUS.PATIENT;
  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const activeCallNotifs = notifications.filter((n) => !n.is_read && n.category === 'QUEUE_CALL');

  const fetchNotifications = useCallback(() => {
    if (!user) return;
    apiFetch('/api/v1/notifications')
      .then((rows) => {
        const list = Array.isArray(rows) ? rows : [];
        setNotifications(list);

        if (initialNotifLoadRef.current) {
          list.forEach((n) => seenCallNotifIdsRef.current.add(n.id));
          initialNotifLoadRef.current = false;
        } else {
          list.forEach((n) => {
            if (!n.is_read && n.category === 'QUEUE_CALL' && !seenCallNotifIdsRef.current.has(n.id)) {
              seenCallNotifIdsRef.current.add(n.id);
              if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
                try {
                  new window.Notification(n.title, { body: n.body });
                } catch {
                  // ignore browser notification errors
                }
              }
            }
          });
        }
      })
      .catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    initialNotifLoadRef.current = true;
    seenCallNotifIdsRef.current = new Set();
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    fetchNotifications();
    const timer = setInterval(fetchNotifications, 8000);
    return () => clearInterval(timer);
  }, [user, location.pathname, fetchNotifications]);

  const markRead = async (id) => {
    try {
      await apiFetch(`/api/v1/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    if (unreadCount === 0) return;
    try {
      await apiFetch('/api/v1/notifications/read-all', { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch {
      // ignore
    }
  };

  const cleanNotificationText = (text, isHindiMode) => {
    if (!text) return '';
    return String(text)
      .replace(/\b(BEFORE_MEAL|AFTER_MEAL|WITH_MEAL|WITH_FOOD|AT_BEDTIME|BEDTIME|ANY_TIME|ANYTIME)\b/g, (code) =>
        formatMealInstruction(code === 'WITH_FOOD' ? 'WITH_MEAL' : code === 'ANY_TIME' ? 'ANYTIME' : code, isHindiMode ? 'hi' : 'en')
      )
      .replace(/\bat (\d{1,2}):(\d{2})\b/g, (_, hRaw, mRaw) => {
        const h = Number(hRaw);
        const suffix = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 || 12;
        return `at ${h12}:${mRaw} ${suffix}`;
      });
  };

  const getNotifPresentation = (n, isHindiMode) => {
    const cat = String(n.category || '').toUpperCase();
    if (cat === 'MEDICATION_REMINDER') {
      return {
        label: isHindiMode ? 'दवा रिमाइंडर' : 'Dose Reminder',
        badgeCls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
        iconCls: 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300',
        Icon: Pill,
        targetPath: user?.role === 'PATIENT' ? '/portal/adherence' : null,
      };
    }
    if (cat === 'QUEUE_CALL') {
      return {
        label: isHindiMode ? 'कतार सूचना' : 'Queue Alert',
        badgeCls: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
        iconCls: 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300',
        Icon: Bell,
        targetPath: user?.role === 'PATIENT' ? '/portal/patient' : '/portal/queue',
      };
    }
    if (cat === 'PRESCRIPTION_READY') {
      return {
        label: isHindiMode ? 'डिजिटल पर्चा' : 'Digital Rx',
        badgeCls: 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800',
        iconCls: 'bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300',
        Icon: FileText,
        targetPath: user?.role === 'PATIENT' ? '/portal/prescriptions' : null,
      };
    }
    return {
      label: isHindiMode ? 'स्वास्थ्य अपडेट' : 'Health Alert',
      badgeCls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
      iconCls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
      Icon: Activity,
      targetPath: null,
    };
  };

  const formatNotifChannel = (ch, isHindiMode) => {
    const key = String(ch || '').toUpperCase();
    if (key === 'LOCAL_TEST_ADAPTER') return isHindiMode ? 'डेमो अलर्ट' : 'Test Alert';
    if (key === 'EMAIL') return isHindiMode ? 'ईमेल' : 'Email';
    if (key === 'WEB_PUSH' || key === 'FCM') return isHindiMode ? 'पुश अलर्ट' : 'Push';
    return isHindiMode ? 'पोर्टल अलर्ट' : 'In-App Alert';
  };

  const formatNotifTime = (iso) => {
    if (!iso) return '';
    try {
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return '';
      return dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const isHi = language === 'hi';
  const filteredMenu = globalSearch.trim()
    ? menu.filter(
        (m) =>
          m.label.toLowerCase().includes(globalSearch.toLowerCase()) ||
          (m.labelHi && m.labelHi.toLowerCase().includes(globalSearch.toLowerCase()))
      )
    : menu;

  return (
    <div className={`min-h-screen md:h-screen md:overflow-hidden print:h-auto print:overflow-visible flex ${darkMode ? 'bg-[#09111d] text-slate-100' : 'bg-[#F7FAFD] text-[#181C1E]'}`}>
      {/* Sidebar Navigation — locked on viewport */}
      <aside
        className={`${sidebarOpen ? 'w-64' : 'w-16'} hidden md:flex md:sticky md:top-0 md:h-screen flex-col bg-[#0B1F33] text-slate-100 transition-all duration-200 border-r border-slate-800/80 shrink-0 no-print`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800/80">
          <Link to="/" className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <HeartPulse className="w-5 h-5 text-emerald-400" />
            </div>
            {sidebarOpen && (
              <div className="leading-tight">
                <span className="font-bold text-sm tracking-tight text-white block">CAMPPULSE AI</span>
                <span className="text-[10px] text-emerald-300/90 font-medium">
                  {user?.role === 'ADMIN'
                    ? isHi ? 'स्वास्थ्य शिविर संचालन' : 'Healthcare Operations'
                    : user?.role === 'DOCTOR'
                    ? isHi ? 'चिकित्सकीय कार्यक्षेत्र' : 'Clinical Workspace'
                    : isHi ? 'रोगी देखभाल पोर्टल' : 'Patient Care Portal'}
                </span>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 cursor-pointer"
            title={isHi ? 'मेनू टॉगल करें' : 'Toggle navigation'}
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 py-4 px-2.5 space-y-1 overflow-y-auto">
          {filteredMenu.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                title={isHi ? item.labelHi : item.label}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30 shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {sidebarOpen && <span className="truncate">{isHi ? item.labelHi : item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800 text-xs">
          {sidebarOpen && user && (
            <div className="mb-2 px-2 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800">
              <div className="font-semibold text-white truncate">{user.full_name}</div>
              <div className="text-[10px] text-emerald-400 font-mono">
                {isHi ? (user.role === 'ADMIN' ? 'प्रशासक (ADMIN)' : user.role === 'DOCTOR' ? 'डॉक्टर (DOCTOR)' : 'मरीज़ (PATIENT)') : user.role}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-200 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            {sidebarOpen && <span>{isHi ? 'साइन आउट' : 'Sign Out'}</span>}
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen md:h-screen md:overflow-hidden print:h-auto print:overflow-visible">
        {/* Top Utility Header */}
        <header className={`h-16 px-4 md:px-6 border-b flex items-center justify-between gap-3 sticky top-0 z-30 shrink-0 no-print ${darkMode ? 'bg-slate-900/95 border-slate-800' : 'bg-white/95 border-slate-200'} backdrop-blur`}>
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/" className="md:hidden font-bold text-sm text-[#0B1F33] dark:text-white flex items-center gap-1.5">
              <HeartPulse className="w-5 h-5 text-emerald-600" />
              CampPulse
            </Link>
            <div className={`hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs w-64 ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder={isHi ? 'वर्कस्पेस विकल्प खोजें...' : 'Filter workspace tools...'}
                className="bg-transparent outline-none w-full text-xs"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Language Toggle */}
            <div className={`flex rounded-lg border p-0.5 text-xs ${darkMode ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-slate-100'}`}>
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${language === 'en' ? 'bg-[#0B1F33] text-white' : 'text-slate-500'}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLanguage('hi')}
                className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${language === 'hi' ? 'bg-emerald-600 text-white' : 'text-slate-500'}`}
              >
                हिन्दी
              </button>
            </div>

            <button
              type="button"
              onClick={() => setLargeText(!largeText)}
              title={isHi ? 'बड़ा पठनीय टेक्स्ट टॉगल करें' : 'Toggle large accessible text'}
              className={`p-2 rounded-lg border cursor-pointer ${largeText ? 'bg-emerald-600 text-white border-emerald-600' : darkMode ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'}`}
            >
              <Type className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              title={isHi ? 'लाइट/डार्क मोड बदलें' : 'Toggle light/dark mode'}
              className={`p-2 rounded-lg border cursor-pointer ${darkMode ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'}`}
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
            </button>

            {/* Notifications Drawer Trigger */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen(!notifOpen)}
                aria-label={isHi ? 'सूचनाएं' : 'Notifications'}
                className={`p-2 rounded-lg border relative cursor-pointer ${darkMode ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'}`}
                title={isHi ? 'सूचनाएं' : 'Notifications'}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label={isHi ? 'सूचना पैनल' : 'Notifications panel'}
                  className={`absolute right-0 mt-2 w-96 max-w-[calc(100vw-1.5rem)] rounded-2xl shadow-2xl border z-50 overflow-hidden ${darkMode ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'}`}
                >
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-800/60">
                    <div className="flex items-center gap-2 min-w-0">
                      <Bell className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span className="text-xs font-bold text-[#0B1F33] dark:text-white truncate">
                        {isHi ? 'सूचनाएं' : 'Notifications'}
                      </span>
                      {unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                          {isHi ? `${unreadCount} अपठित` : `${unreadCount} unread`}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllRead}
                          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          {isHi ? 'सभी पठित करें' : 'Mark all read'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label={isHi ? 'सूचनाएं बंद करें' : 'Close notifications'}
                        className="p-1 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-xs text-slate-500 text-center space-y-2">
                        <div className="w-9 h-9 mx-auto rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                          <Bell className="w-4 h-4" />
                        </div>
                        <p>{isHi ? 'अभी तक कोई नई सूचना नहीं है।' : 'All caught up! No notifications yet.'}</p>
                      </div>
                    ) : (
                      notifications.map((n) => {
                        const meta = getNotifPresentation(n, isHi);
                        const Icon = meta.Icon;
                        const cleanTitle = cleanNotificationText(n.title, isHi);
                        const cleanBody = cleanNotificationText(n.body, isHi);
                        const timeLabel = formatNotifTime(n.created_at);
                        return (
                          <div
                            key={n.id}
                            onClick={() => {
                              if (!n.is_read) markRead(n.id);
                              if (meta.targetPath) {
                                setNotifOpen(false);
                                navigate(meta.targetPath);
                              }
                            }}
                            className={`p-3.5 text-xs transition-colors ${meta.targetPath ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70' : ''} ${
                              !n.is_read ? 'bg-emerald-50/45 dark:bg-emerald-950/20' : ''
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${meta.iconCls}`}>
                                <Icon className="w-3.5 h-3.5" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-start justify-between gap-2">
                                  <span className="font-semibold text-[#0B1F33] dark:text-white leading-snug">
                                    {cleanTitle}
                                  </span>
                                  {!n.is_read && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        markRead(n.id);
                                      }}
                                      className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold hover:underline shrink-0 cursor-pointer"
                                    >
                                      {isHi ? 'पठित करें' : 'Mark read'}
                                    </button>
                                  )}
                                </div>
                                <p className="text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                                  {cleanBody}
                                </p>
                                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`px-2 py-0.5 rounded-full border font-semibold ${meta.badgeCls}`}>
                                      {meta.label}
                                    </span>
                                    <span className="text-slate-400 font-medium">
                                      {formatNotifChannel(n.channel, isHi)}
                                    </span>
                                  </div>
                                  <span className="text-slate-400 flex items-center gap-1">
                                    {!n.is_read && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                                    {timeLabel || (!n.is_read ? (isHi ? 'नया' : 'New') : (isHi ? 'पठित' : 'Read'))}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 md:p-6 pb-20 md:pb-8 md:overflow-y-auto print:overflow-visible">
          <div className="max-w-7xl mx-auto">
            {activeCallNotifs.length > 0 && (
              <div className="mb-5 space-y-2.5 no-print" role="alert">
                {activeCallNotifs.slice(0, 2).map((callNotif) => (
                  <div
                    key={callNotif.id}
                    className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/70 border-2 border-emerald-500/70 text-emerald-950 dark:text-emerald-100 shadow-sm flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <Bell className="w-4 h-4 animate-bounce" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold flex items-center gap-2">
                          <span>{callNotif.title}</span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-wider">
                            {isHi ? 'कतार कॉल' : 'Live Call'}
                          </span>
                        </div>
                        <p className="text-xs text-emerald-900 dark:text-emerald-200 mt-0.5">{callNotif.body}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => markRead(callNotif.id)}
                      className="px-3.5 py-1.5 rounded-xl bg-[#0B1F33] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer shrink-0"
                    >
                      {isHi ? 'ठीक है' : 'Acknowledge'}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {children}
          </div>
        </main>

        {/* Mobile Bottom Nav for quick patient / operational access */}
        <nav className={`md:hidden fixed bottom-0 left-0 right-0 h-14 border-t flex items-center justify-around px-2 z-40 no-print ${darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          {menu.slice(0, 5).map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.path;
            const txt = isHi ? item.labelHi : item.label;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex flex-col items-center gap-0.5 text-[10px] font-medium ${active ? 'text-emerald-600 font-bold' : 'text-slate-500'}`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-[64px]">{txt.split(' ')[0]}</span>
              </Link>
            );
          })}
        </nav>

        {/* Role-aware Hovering Assistant (collapsed to bottom-right icon until opened) */}
        <FloatingAssistant />
      </div>
    </div>
  );
}
