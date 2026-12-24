import React, { useEffect, useRef, useState } from 'react';
import { Bot, Loader2, Send, Sparkles, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import FormattedChatText from './FormattedChatText';

const ROLE_PRESETS = {
  PATIENT: {
    en: [
      'What is my live queue position?',
      'Show my camp registrations & passes',
      'When is my next medicine reminder?',
      'What are my scheduled follow-ups?',
    ],
    hi: [
      'मेरी लाइव कतार स्थिति क्या है?',
      'मेरे शिविर पंजीकरण व पास दिखाएं',
      'मेरी अगली दवा का रिमाइंडर कब है?',
      'मेरे आगामी फॉलो-अप कौन से हैं?',
    ],
  },
  DOCTOR: {
    en: [
      'Who is waiting in the live queue?',
      'How many consultations have I completed?',
      'Which health camps are open now?',
      'Show upcoming follow-ups',
    ],
    hi: [
      'लाइव कतार में कौन-कौन प्रतीक्षा कर रहा है?',
      'मैंने आज कितने परामर्श पूरे किए?',
      'अभी कौन-से स्वास्थ्य शिविर सक्रिय हैं?',
      'आगामी फॉलो-अप दिखाएं',
    ],
  },
  ADMIN: {
    en: [
      'How many patients registered today?',
      'Which camp has the highest attendance?',
      'How many RPA jobs failed?',
      'Summarize camp operations',
    ],
    hi: [
      'आज कितने रोगी पंजीकृत हुए?',
      'किस शिविर में सर्वाधिक उपस्थिति है?',
      'कितने RPA जॉब असफल हुए?',
      'शिविर संचालन का सारांश दें',
    ],
  },
};

function buildWelcomeMessage(user, lang) {
  const isHi = lang === 'hi';
  const name = user?.full_name || 'there';
  const role = user?.role || 'PATIENT';

  if (role === 'ADMIN') {
    return isHi
      ? `नमस्ते ${name}! मैं **AI शिविर कोपायलट** हूँ — शिविर पंजीकरण, उपस्थिति, लाइव कतार और UiPath RPA जॉब्स के बारे में कुछ भी पूछें।`
      : `Hello ${name}! I am **AI Camp Copilot** — grounded in live camp registrations, attendance, queue metrics, and UiPath RPA jobs.`;
  }
  if (role === 'DOCTOR') {
    return isHi
      ? `नमस्ते ${name}! आप कतार में प्रतीक्षारत रोगियों, आज के परामर्श, या सक्रिय शिविरों के बारे में पूछ सकते हैं।`
      : `Hello ${name}! Ask me about waiting patients in your queue, today's consultations, or active camps.`;
  }
  return isHi
    ? `नमस्ते ${name}! अपने हेल्थ पास, कतार टोकन, दवाइयों, रिमाइंडर या फॉलो-अप के बारे में पूछें।`
    : `Hi ${name}! Ask me about your health passes, live queue token, medicines, reminders, or follow-ups.`;
}

export default function FloatingAssistant() {
  const { user, language } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef(null);

  const role = user?.role || 'PATIENT';
  const langKey = language === 'hi' ? 'hi' : 'en';
  const presets = (ROLE_PRESETS[role] || ROLE_PRESETS.PATIENT)[langKey];

  // Reset thread whenever signed-in user or role changes so sessions stay strictly isolated
  useEffect(() => {
    if (!user) return;
    setMessages([
      {
        sender: 'bot',
        text: buildWelcomeMessage(user, langKey),
      },
    ]);
  }, [user?.id, user?.role, langKey]);

  useEffect(() => {
    if (isOpen && typeof bottomRef.current?.scrollIntoView === 'function') {
      bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, isOpen]);

  const askAssistant = async (questionText) => {
    const q = (questionText || '').trim();
    if (!q || loading) return;

    setMessages((prev) => [...prev, { sender: 'user', text: q }]);
    setInput('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/v1/portal-assistant/ask', {
        method: 'POST',
        body: JSON.stringify({ question: q, language: langKey }),
      });
      setMessages((prev) => [
        ...prev,
        {
          sender: 'bot',
          text: res.answer || 'No response received.',
          escalated: Boolean(res.safety_escalated),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          sender: 'bot',
          text: `Assistant notice: ${err.message}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handleExternalOpen = (evt) => {
      setIsOpen(true);
      const nextPrompt = evt?.detail?.prompt;
      if (nextPrompt && typeof nextPrompt === 'string') {
        setTimeout(() => {
          askAssistant(nextPrompt);
        }, 0);
      }
    };
    window.addEventListener('camppulse:open-assistant', handleExternalOpen);
    return () => window.removeEventListener('camppulse:open-assistant', handleExternalOpen);
  });

  if (!user) return null;

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label="Open CampPulse Assistant"
        title="CampPulse Assistant"
        className="fixed bottom-20 md:bottom-5 right-5 z-50 w-13 h-13 rounded-full bg-[#0B1F33] hover:bg-emerald-700 text-white shadow-xl border border-emerald-400/40 flex items-center justify-center transition-transform hover:scale-105 cursor-pointer no-print"
      >
        <Bot className="w-6 h-6 text-emerald-300" />
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="CampPulse Portal Assistant"
      className="fixed bottom-20 md:bottom-5 right-5 z-50 w-[370px] max-w-[calc(100vw-2rem)] h-[490px] max-h-[calc(100vh-6rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden no-print"
    >
      {/* Header */}
      <div className="px-4 py-3 bg-[#0B1F33] text-white flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4 text-emerald-300" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold flex items-center gap-1.5">
              <span>
                {role === 'ADMIN'
                  ? (langKey === 'hi' ? 'AI शिविर कोपायलट' : 'AI Camp Copilot')
                  : (langKey === 'hi' ? 'कैंपपल्स सहायक' : 'CampPulse Assistant')}
              </span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono">
                {role === 'ADMIN' ? 'READ-ONLY SAFE' : role}
              </span>
            </div>
            <div className="text-[10px] text-slate-300 truncate">{user.full_name}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsOpen(false)}
          aria-label="Close assistant"
          title="Close assistant"
          className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Role-Specific Predesigned Quick Questions */}
      <div className="px-3 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 shrink-0 space-y-1.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
          <Sparkles className="w-3 h-3 text-emerald-600" />
          <span>{langKey === 'hi' ? 'त्वरित प्रश्न' : 'Quick Questions'}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((qText) => (
            <button
              key={qText}
              type="button"
              disabled={loading}
              onClick={() => askAssistant(qText)}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-700 hover:text-white text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-medium transition-colors text-left cursor-pointer"
            >
              {qText}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation Messages */}
      <div className="flex-1 p-3 overflow-y-auto space-y-2.5 text-xs">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] px-3 py-2 rounded-xl leading-relaxed ${
                m.sender === 'user'
                  ? 'bg-[#0B1F33] text-white rounded-br-sm'
                  : m.escalated
                  ? 'bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-bl-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm'
              }`}
            >
              <FormattedChatText text={m.text} />
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
              <span>{langKey === 'hi' ? 'जानकारी खोज रहा हूँ...' : 'Checking your records...'}</span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input Footer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          askAssistant(input);
        }}
        className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={langKey === 'hi' ? 'अपना प्रश्न पूछें...' : 'Ask a question...'}
          className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs outline-none focus:border-emerald-600"
        />
        <button
          type="submit"
          disabled={!input.trim() || loading}
          aria-label="Send question"
          className="p-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
