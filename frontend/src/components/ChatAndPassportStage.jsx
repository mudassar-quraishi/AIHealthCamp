import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  AlertCircle,
  ArrowRight,
  AudioLines,
  BadgeCheck,
  Bot,
  CheckCircle2,
  Clock,
  Droplets,
  Eye,
  HeartPulse,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  Smile,
  Sparkles,
  Square,
  Stethoscope,
  Volume2,
  VolumeX,
} from "lucide-react";
import { TRANSLATIONS } from "../translations";
import FormattedChatText from "./FormattedChatText";

const SERVICE_ICON_MAP = {
  "General Checkup": Stethoscope,
  "Blood Pressure Check": HeartPulse,
  "Diabetes Check": Droplets,
  "Eye Checkup": Eye,
  "Dental Checkup": Smile,
};

export default function ChatAndPassportStage({
  messages,
  registrationData,
  onSendMessage,
  onSetHealthService,
  onApplyProfileDefaults,
  onClearField,
  alreadyRegisteredInCamp = false,
  user,
  selectedCamp,
  isLoading,
  onProceedToReview,
  onReset,
  isCompletedFlow = false,
  language = "en",
  onLanguageChange,
}) {
  const t = TRANSLATIONS[language]?.chat || TRANSLATIONS.en.chat;
  const isHindiMode = language === "hi";

  const [inputText, setInputText] = useState("");
  const chatBottomRef = useRef(null);
  const inputRef = useRef(null);

  // ── Voice-to-Text State ────────────────────────────────
  const [voiceState, setVoiceState] = useState("idle"); // "idle" | "recording" | "transcribing"
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState("");
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const recognitionRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const accumulatedTranscriptRef = useRef("");
  const hasSentVoiceRef = useRef(false);

  // ── Bot Voice Narration (Single Natural Male Voice: Edge TTS) ──────────
  const [isBotSpeaking, setIsBotSpeaking] = useState(false);
  const [currentSpeakingIndex, setCurrentSpeakingIndex] = useState(null);
  const currentSpeakingIndexRef = useRef(null);
  const lastSpokenKeyRef = useRef("");
  const activeAudioRef = useRef(null);

  const stopBotSpeech = useCallback(() => {
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.onplay = null;
        activeAudioRef.current.onended = null;
        activeAudioRef.current.onerror = null;
        activeAudioRef.current.pause();
        activeAudioRef.current.currentTime = 0;
        activeAudioRef.current.src = "";
      } catch {}
      activeAudioRef.current = null;
    }

    if (typeof window !== "undefined" && window.__campPulseActiveAudio) {
      try {
        window.__campPulseActiveAudio.onplay = null;
        window.__campPulseActiveAudio.onended = null;
        window.__campPulseActiveAudio.onerror = null;
        window.__campPulseActiveAudio.pause();
        window.__campPulseActiveAudio.currentTime = 0;
        window.__campPulseActiveAudio.src = "";
      } catch {}
      window.__campPulseActiveAudio = null;
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }

    currentSpeakingIndexRef.current = null;
    setIsBotSpeaking(false);
    setCurrentSpeakingIndex(null);
  }, []);

  const speakBotMessage = useCallback(
    (text, index = null) => {
      if (activeAudioRef.current && currentSpeakingIndexRef.current === index) {
        stopBotSpeech();
        return;
      }

      stopBotSpeech();

      const rawText = (text || "").trim();
      if (!rawText) return;

      const hasDevanagari = /[\u0900-\u097F]/.test(rawText);
      const isHindi = language === "hi" || hasDevanagari;

      const ttsUrl = `/api/voice/tts?text=${encodeURIComponent(rawText)}&language=${
        isHindi ? "hi" : "en"
      }&gender=male`;
      const audio = new Audio(ttsUrl);
      activeAudioRef.current = audio;
      currentSpeakingIndexRef.current = index;
      if (typeof window !== "undefined") {
        window.__campPulseActiveAudio = audio;
      }

      audio.onplay = () => {
        setIsBotSpeaking(true);
        setCurrentSpeakingIndex(index);
      };

      audio.onended = () => {
        activeAudioRef.current = null;
        currentSpeakingIndexRef.current = null;
        if (typeof window !== "undefined") {
          window.__campPulseActiveAudio = null;
        }
        setIsBotSpeaking(false);
        setCurrentSpeakingIndex(null);
      };

      audio.onerror = () => {
        activeAudioRef.current = null;
        currentSpeakingIndexRef.current = null;
        if (typeof window !== "undefined") {
          window.__campPulseActiveAudio = null;
        }
        setIsBotSpeaking(false);
        setCurrentSpeakingIndex(null);
      };

      Promise.resolve(audio.play()).catch(() => {
        activeAudioRef.current = null;
        currentSpeakingIndexRef.current = null;
        setIsBotSpeaking(false);
        setCurrentSpeakingIndex(null);
      });
    },
    [language, stopBotSpeech]
  );

  // Auto-read newly arrived bot questions once per message
  useEffect(() => {
    if (!messages || messages.length === 0) return;
    const lastMsg = messages[messages.length - 1];

    if (lastMsg && lastMsg.sender === "bot") {
      const msgKey = `${messages.length - 1}_${lastMsg.text || ""}`;
      if (lastSpokenKeyRef.current === msgKey) return;
      lastSpokenKeyRef.current = msgKey;

      const timer = setTimeout(() => {
        speakBotMessage(lastMsg.text, messages.length - 1);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [messages, speakBotMessage]);

  useEffect(() => {
    return () => {
      stopBotSpeech();
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onresult = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.stop();
        } catch {}
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, [stopBotSpeech]);

  const startMediaRecorderRecording = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setVoiceNotice(
        isHindiMode
          ? "इस ब्राउज़र में माइक्रोफ़ोन समर्थित नहीं है।"
          : "Microphone recording is not supported in this browser."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      let options = {};
      if (typeof MediaRecorder !== "undefined") {
        if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
          options = { mimeType: "audio/webm;codecs=opus" };
        } else if (MediaRecorder.isTypeSupported("audio/webm")) {
          options = { mimeType: "audio/webm" };
        } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
          options = { mimeType: "audio/mp4" };
        }
      }

      const mediaRecorder = new MediaRecorder(stream, options);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }

        const audioBlob = new Blob(audioChunksRef.current, {
          type: mediaRecorder.mimeType || "audio/webm",
        });

        if (audioBlob.size < 400) {
          setVoiceState("idle");
          setVoiceNotice(
            isHindiMode
              ? "कोई आवाज़ नहीं सुनी गई। कृपया दोबारा बोलें।"
              : "No voice detected. Please try speaking again."
          );
          setTimeout(() => setVoiceNotice(""), 3500);
          return;
        }

        setVoiceState("transcribing");

        const reader = new FileReader();
        reader.readAsDataURL(audioBlob);
        reader.onloadend = async () => {
          try {
            const base64Audio = (reader.result || "").toString().split(",")[1];
            const response = await fetch("/api/voice/transcribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                audio_base64: base64Audio,
                mime_type: audioBlob.type || "audio/webm",
                language: language === "hi" ? "hi" : "en",
              }),
            });

            if (!response.ok) {
              const errData = await response.json().catch(() => ({}));
              throw new Error(errData.detail || "Transcription failed");
            }

            const data = await response.json();
            const transcribed = (data.text || "").trim();

            if (transcribed) {
              onSendMessage(transcribed);
              setInputText("");
            } else {
              setVoiceNotice(
                isHindiMode
                  ? "आवाज़ स्पष्ट सुनाई नहीं दी। कृपया दोबारा बोलें।"
                  : "Could not clearly hear speech. Please try again."
              );
              setTimeout(() => setVoiceNotice(""), 3500);
            }
          } catch (err) {
            setVoiceNotice(
              isHindiMode
                ? "ट्रांसक्रिप्शन त्रुटि: " + err.message
                : "Voice transcription error: " + err.message
            );
            setTimeout(() => setVoiceNotice(""), 4500);
          } finally {
            setVoiceState("idle");
            setRecordingDuration(0);
          }
        };
      };

      mediaRecorder.start(250);
      setVoiceState("recording");
      setRecordingDuration(0);

      timerRef.current = setInterval(() => {
        setRecordingDuration((prev) => prev + 1);
      }, 1000);
    } catch {
      setVoiceNotice(
        isHindiMode
          ? "माइक्रोफ़ोन अनुमति अस्वीकृत या अनुपलब्ध।"
          : "Microphone permission denied or unavailable."
      );
      setVoiceState("idle");
      setTimeout(() => setVoiceNotice(""), 4000);
    }
  };

  const commitVoiceTranscript = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const textToSend = (accumulatedTranscriptRef.current || "").trim();

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }

    setVoiceState("idle");
    setRecordingDuration(0);

    if (textToSend && !hasSentVoiceRef.current) {
      hasSentVoiceRef.current = true;
      onSendMessage(textToSend);
      setInputText("");
      accumulatedTranscriptRef.current = "";
    } else if (!textToSend && !hasSentVoiceRef.current) {
      setVoiceNotice(
        isHindiMode
          ? "कोई आवाज़ नहीं सुनी गई। कृपया दोबारा बोलें।"
          : "No speech detected. Please try again."
      );
      setTimeout(() => setVoiceNotice(""), 3000);
    }
  }, [isHindiMode, onSendMessage]);

  const startVoiceRecording = () => {
    stopBotSpeech();
    if (isLoading || voiceState !== "idle") return;
    setVoiceNotice("");
    accumulatedTranscriptRef.current = "";
    hasSentVoiceRef.current = false;

    const SpeechRecognition =
      typeof window !== "undefined"
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : null;

    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = language === "hi" ? "hi-IN" : "en-IN";
        recognition.maxAlternatives = 1;
        recognitionRef.current = recognition;

        let finalPart = "";

        recognition.onstart = () => {
          setVoiceState("recording");
          setRecordingDuration(0);
          timerRef.current = setInterval(() => {
            setRecordingDuration((prev) => prev + 1);
          }, 1000);
        };

        recognition.onresult = (event) => {
          let interimPart = "";
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            const transcript = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              finalPart += transcript + " ";
            } else {
              interimPart += transcript;
            }
          }

          const combined = (finalPart + interimPart).trim();
          if (combined) {
            accumulatedTranscriptRef.current = combined;
            setInputText(combined);

            if (silenceTimerRef.current) {
              clearTimeout(silenceTimerRef.current);
            }
            silenceTimerRef.current = setTimeout(() => {
              commitVoiceTranscript();
            }, 3000);
          }
        };

        recognition.onerror = (event) => {
          if (event.error === "no-speech") return;
          if (silenceTimerRef.current) {
            clearTimeout(silenceTimerRef.current);
            silenceTimerRef.current = null;
          }
          if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
          }
          recognitionRef.current = null;

          if (accumulatedTranscriptRef.current.trim()) {
            commitVoiceTranscript();
          } else {
            startMediaRecorderRecording();
          }
        };

        recognition.onend = () => {
          if (accumulatedTranscriptRef.current.trim()) {
            commitVoiceTranscript();
          } else {
            setVoiceState("idle");
            setRecordingDuration(0);
            recognitionRef.current = null;
          }
        };

        recognition.start();
        return;
      } catch {
        // Fallback below
      }
    }

    startMediaRecorderRecording();
  };

  const handleVoiceToggle = () => {
    if (voiceState === "recording") {
      commitVoiceTranscript();
    } else if (voiceState === "idle") {
      startVoiceRecording();
    }
  };

  useEffect(() => {
    if (typeof chatBottomRef.current?.scrollIntoView === "function") {
      chatBottomRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, isLoading]);

  useEffect(() => {
    if (!isLoading) {
      inputRef.current?.focus();
    }
  }, [messages, isLoading]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (voiceState === "recording") {
      commitVoiceTranscript();
      return;
    }
    if (!inputText.trim() || isLoading) return;
    stopBotSpeech();
    onSendMessage(inputText);
    setInputText("");
  };

  const handleChipClick = (serviceItem) => {
    if (isLoading) return;
    stopBotSpeech();
    const serviceName = typeof serviceItem === "object" ? serviceItem.canonical : serviceItem;
    const displayLabel = typeof serviceItem === "object" ? serviceItem.label : serviceItem;

    if (onSetHealthService) {
      onSetHealthService(serviceName);
    }
    const message =
      language === "hi"
        ? `मैं ${displayLabel} के लिए पंजीकरण कराना चाहता हूँ`
        : `I would like to register for ${serviceName}`;
    onSendMessage(message, { health_service: serviceName });
  };

  const fields = [
    {
      key: "full_name",
      label: t.fieldLabels?.full_name || (isHindiMode ? "पूरा नाम" : "Full Name"),
      value: registrationData.full_name,
    },
    {
      key: "age",
      label: t.fieldLabels?.age || (isHindiMode ? "उम्र" : "Age"),
      value: registrationData.age
        ? `${registrationData.age} ${t.yearsSuffix || (isHindiMode ? "वर्ष" : "Years")}`
        : null,
    },
    {
      key: "gender",
      label: t.fieldLabels?.gender || (isHindiMode ? "जेंडर" : "Gender"),
      value: registrationData.gender,
    },
    {
      key: "mobile_number",
      label: t.fieldLabels?.mobile_number || (isHindiMode ? "मोबाइल" : "Mobile"),
      value: registrationData.mobile_number,
    },
    {
      key: "address",
      label: t.fieldLabels?.address || (isHindiMode ? "पता" : "Address"),
      value: registrationData.address,
    },
    {
      key: "health_service",
      label: t.fieldLabels?.health_service || (isHindiMode ? "स्वास्थ्य सेवा" : "Service"),
      value: registrationData.health_service,
    },
    {
      key: "symptoms",
      label: t.fieldLabels?.symptoms || (isHindiMode ? "लक्षण / समस्या" : "Symptoms / Concern"),
      value: registrationData.symptoms,
    },
    {
      key: "additional_details",
      label: t.fieldLabels?.additional_details || (isHindiMode ? "अतिरिक्त जानकारी" : "Medical Notes / Allergies"),
      value: registrationData.additional_details,
    },
  ];

  const totalFields = fields.length;
  const completedCount = fields.filter((f) => Boolean(f.value)).length;
  const isComplete = completedCount === totalFields;

  const wasCompleteOnMount = useRef(isComplete);
  const [isAutoProceeding, setIsAutoProceeding] = useState(false);
  const hasAutoProceededRef = useRef(false);

  useEffect(() => {
    if (
      isComplete &&
      !alreadyRegisteredInCamp &&
      !wasCompleteOnMount.current &&
      !hasAutoProceededRef.current &&
      !isLoading &&
      !isCompletedFlow
    ) {
      setIsAutoProceeding(true);
      const timer = setTimeout(() => {
        hasAutoProceededRef.current = true;
        setIsAutoProceeding(false);
        stopBotSpeech();
        onProceedToReview();
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, [isComplete, alreadyRegisteredInCamp, isLoading, onProceedToReview, isCompletedFlow, stopBotSpeech]);

  const quickServices = isHindiMode
    ? [
        { label: "जनरल चेकअप", canonical: "General Checkup" },
        { label: "ब्लड प्रेशर (बीपी)", canonical: "Blood Pressure Check" },
        { label: "शुगर चेकअप", canonical: "Diabetes Check" },
        { label: "आंख चेकअप", canonical: "Eye Checkup" },
        { label: "दांत चेकअप", canonical: "Dental Checkup" },
      ]
    : [
        { label: "General Checkup", canonical: "General Checkup" },
        { label: "Blood Pressure Check", canonical: "Blood Pressure Check" },
        { label: "Diabetes Check", canonical: "Diabetes Check" },
        { label: "Eye Checkup", canonical: "Eye Checkup" },
        { label: "Dental Checkup", canonical: "Dental Checkup" },
      ];

  const getInitials = (name) => {
    const raw = name || user?.full_name || "P";
    return raw
      .split(" ")
      .filter(Boolean)
      .map((w) => w[0])
      .join("")
      .substring(0, 2)
      .toUpperCase();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch lg:h-[calc(100vh-15.5rem)] lg:min-h-[540px]">
      {/* Left Column: Conversational AI Assistant (~66%) */}
      <section className="lg:col-span-8 flex flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] overflow-hidden min-h-[480px] h-full">
        {/* Card Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-50/60 dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="relative w-9 h-9 rounded-xl bg-[#0B1F33] text-emerald-400 flex items-center justify-center shrink-0">
              <Stethoscope className="w-4 h-4" />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-500 rounded-full ring-2 ring-white dark:ring-slate-900" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[#0B1F33] dark:text-white">
                  {t.assistantName || "AI Health-Camp Assistant"}
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800 text-[10px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  {t.onlineStatus || "Online"}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {selectedCamp ? selectedCamp.name : "Community Health Screening Desk"} • Bilingual Voice &amp; Chat
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onLanguageChange && (
              <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5 border border-slate-200 dark:border-slate-700 text-xs select-none">
                <button
                  type="button"
                  onClick={() => onLanguageChange("en")}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    language === "en"
                      ? "bg-[#0B1F33] text-white"
                      : "text-slate-600 dark:text-slate-300 hover:text-[#0B1F33]"
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => onLanguageChange("hi")}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    language === "hi"
                      ? "bg-emerald-700 text-white"
                      : "text-slate-600 dark:text-slate-300 hover:text-[#0B1F33]"
                  }`}
                >
                  हिन्दी
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onReset}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
              title={t.restartTooltip || (isHindiMode ? "पंजीकरण दोबारा शुरू करें" : "Restart registration")}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.restartBtn || (isHindiMode ? "रीस्टार्ट" : "Restart")}</span>
            </button>
          </div>
        </div>

        {/* Chat Stream */}
        <div className="flex-1 p-4 sm:p-5 overflow-y-auto flex flex-col gap-3 min-h-0">
          {messages.map((msg, index) => {
            const isBot = msg.sender === "bot";
            const speakingThis = isBotSpeaking && currentSpeakingIndex === index;
            return (
              <div
                key={index}
                className={`flex items-start gap-2.5 max-w-[88%] ${
                  isBot ? "self-start" : "self-end flex-row-reverse"
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center text-xs font-bold ${
                    isBot
                      ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800"
                      : "bg-[#0B1F33] text-white"
                  }`}
                >
                  {isBot ? <Bot className="w-4 h-4" /> : getInitials(registrationData.full_name)}
                </div>

                <div className={`flex flex-col gap-1 ${isBot ? "items-start" : "items-end"}`}>
                  <div
                    className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                      isBot
                        ? "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-tl-sm"
                        : "bg-[#0B1F33] text-white rounded-tr-sm"
                    }`}
                  >
                    <FormattedChatText text={msg.text} />
                  </div>
                  <div className="flex items-center gap-1.5 px-1">
                    <span className="text-[10px] text-slate-400 font-medium">
                      {isBot ? t.assistantSpeaker || "Camp Assistant" : t.participantSpeaker || "Participant"} •{" "}
                      {msg.timestamp || t.justNow || "Just now"}
                    </span>
                    {isBot && (
                      <button
                        type="button"
                        onClick={() => speakBotMessage(msg.text, index)}
                        className={`p-0.5 rounded transition-colors cursor-pointer ${
                          speakingThis
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-slate-400 hover:text-emerald-700"
                        }`}
                        title={
                          speakingThis
                            ? isHindiMode
                              ? "ऑडियो बंद करें"
                              : "Stop audio"
                            : isHindiMode
                            ? "प्रश्न सुनें"
                            : "Listen aloud"
                        }
                      >
                        {speakingThis ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Quick Service Selection Chips */}
          {!registrationData.health_service && (
            <div className="self-start max-w-[92%] ml-10 flex flex-col gap-2 pt-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
                {t.quickServicePrompt || (isHindiMode ? "त्वरित स्वास्थ्य सेवा चयन:" : "Quick Service Selection:")}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {quickServices.map((svc) => {
                  const IconComp = SERVICE_ICON_MAP[svc.canonical] || Stethoscope;
                  return (
                    <button
                      key={svc.label}
                      type="button"
                      onClick={() => handleChipClick(svc)}
                      className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-emerald-700 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <IconComp className="w-3.5 h-3.5" />
                      <span>{svc.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quick Operational Triage Chips: Symptoms */}
          {registrationData.health_service && !registrationData.symptoms && (
            <div className="self-start max-w-[92%] ml-10 flex flex-col gap-2 pt-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
                {isHindiMode ? "त्वरित लक्षण चयन (या नीचे लिखें):" : "Quick Symptoms / Reason (or type below):"}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(isHindiMode
                  ? [
                      "सामान्य जांच (कोई लक्षण नहीं)",
                      "बुखार / सर्दी / खांसी",
                      "सिरदर्द / चक्कर / बीपी",
                      "आंखों में धुंधलापन",
                      "दांत में दर्द",
                    ]
                  : [
                      "Routine Checkup (No Symptoms)",
                      "Fever / Cold / Cough",
                      "BP / Headache / Dizziness",
                      "Eye Strain / Blurred Vision",
                      "Tooth Pain",
                    ]
                ).map((symLabel) => (
                  <button
                    key={symLabel}
                    type="button"
                    onClick={() => {
                      stopBotSpeech();
                      onSendMessage(symLabel, { symptoms: symLabel });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-emerald-700 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    {symLabel}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quick Operational Chips: Additional Medical Details / Allergies */}
          {registrationData.health_service && registrationData.symptoms && !registrationData.additional_details && (
            <div className="self-start max-w-[92%] ml-10 flex flex-col gap-2 pt-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
                {isHindiMode ? "अतिरिक्त स्वास्थ्य जानकारी:" : "Quick Additional Details:"}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(isHindiMode
                  ? ["कोई एलर्जी या पुरानी बीमारी नहीं", "शुगर / बीपी की समस्या", "नियमित दवा चल रही है"]
                  : ["No Known Allergies / None", "Diabetes / BP History", "Taking Regular Medicines"]
                ).map((noteLabel) => (
                  <button
                    key={noteLabel}
                    type="button"
                    onClick={() => {
                      stopBotSpeech();
                      onSendMessage(noteLabel, { additional_details: noteLabel });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-emerald-700 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    {noteLabel}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Typing Indicator */}
          {isLoading && (
            <div className="flex items-center gap-2.5 self-start">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800 flex items-center justify-center">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
              <div className="bg-slate-100 dark:bg-slate-800 px-3.5 py-2.5 rounded-2xl rounded-tl-sm text-xs text-slate-600 dark:text-slate-300 font-medium">
                {t.typingIndicator || "Assistant is preparing response..."}
              </div>
            </div>
          )}

          <div ref={chatBottomRef} />
        </div>

        {/* Input & Voice Controls Footer */}
        <div className="p-3.5 bg-slate-50/70 dark:bg-slate-900/90 border-t border-slate-100 dark:border-slate-800 space-y-2 shrink-0">
          {voiceNotice && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{voiceNotice}</span>
            </div>
          )}

          {isBotSpeaking && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
              <div className="flex items-center gap-2 font-medium">
                <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                <span>{t.botSpeakingNotice || "Assistant is asking the question aloud..."}</span>
              </div>
              <button
                type="button"
                onClick={stopBotSpeech}
                className="px-2.5 py-0.5 rounded-lg bg-emerald-700 text-white font-semibold text-[11px] cursor-pointer"
              >
                {t.muteAudioBtn || "Mute / Answer Now"}
              </button>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className={`flex items-center gap-2 bg-white dark:bg-slate-950 p-1.5 pl-2.5 rounded-xl border transition-all ${
              voiceState === "recording"
                ? "border-rose-500 ring-2 ring-rose-500/20"
                : voiceState === "transcribing"
                ? "border-emerald-500 ring-2 ring-emerald-500/20"
                : "border-slate-200 dark:border-slate-700 focus-within:ring-2 focus-within:ring-emerald-600/30 focus-within:border-emerald-600"
            }`}
          >
            <button
              type="button"
              onClick={handleVoiceToggle}
              disabled={isLoading || voiceState === "transcribing"}
              className={`relative p-2 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                voiceState === "recording"
                  ? "bg-rose-600 text-white animate-pulse"
                  : voiceState === "transcribing"
                  ? "bg-emerald-50 text-emerald-700 cursor-wait"
                  : "text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-slate-800"
              }`}
              title={
                voiceState === "recording"
                  ? t.micTitleRecord || "Click to finish speaking"
                  : voiceState === "transcribing"
                  ? t.micTitleTranscribing || "Transcribing voice..."
                  : t.micTitleIdle || "Tap microphone to answer by voice"
              }
            >
              {voiceState === "recording" ? (
                <Square className="w-4 h-4 fill-current" />
              ) : voiceState === "transcribing" ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            <input
              ref={inputRef}
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                voiceState === "recording"
                  ? `${
                      isHindiMode
                        ? "सुन रहा हूँ... बोलें या रोकें"
                        : "Listening... speak clearly (auto-sends on pause)"
                    } (${recordingDuration}s)`
                  : voiceState === "transcribing"
                  ? t.placeholderTranscribing ||
                    (isHindiMode ? "आवाज़ पहचानी जा रही है..." : "Transcribing your voice...")
                  : t.placeholderIdle ||
                    (isHindiMode ? "यहाँ लिखें या माइक दबाकर बोलें..." : "Type your answer or tap the microphone to speak...")
              }
              disabled={isLoading || voiceState === "transcribing"}
              autoFocus
              className="flex-1 !border-0 !bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-sm outline-none px-1 py-1"
            />

            <button
              type="submit"
              disabled={(!inputText.trim() && voiceState !== "recording") || isLoading || voiceState === "transcribing"}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                voiceState === "recording"
                  ? "bg-rose-600 hover:bg-rose-700 text-white"
                  : "bg-[#0B1F33] hover:bg-emerald-800 disabled:opacity-40 text-white"
              }`}
            >
              <span>
                {voiceState === "recording"
                  ? isHindiMode
                    ? "भेजें"
                    : "Send Voice"
                  : t.sendBtn || (isHindiMode ? "भेजें" : "Send")}
              </span>
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>

          <div className="flex items-center justify-between px-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
              <AudioLines className="w-3.5 h-3.5" />
              <span>{t.voiceAgentLabel || (isHindiMode ? "कन्वर्सेशनल वॉइस एजेंट" : "Conversational Voice Intake")}</span>
            </span>
            <span className="hidden sm:inline">
              {voiceState === "recording"
                ? `${t.recordingActive || "Listening"} (${recordingDuration}s)`
                : isHindiMode
                ? "Enter दबाएं या माइक से उत्तर दें"
                : "Press Enter to send or tap mic to speak"}
            </span>
          </div>
        </div>
      </section>

      {/* Right Column: Live Registration Passport (~34%) */}
      <aside className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_0_rgba(11,31,51,0.04)] overflow-hidden flex flex-col justify-between h-full">
        <div>
          <div className="bg-[#0B1F33] px-4 py-3.5 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BadgeCheck className="w-4 h-4 text-emerald-400" />
              <span className="text-sm font-bold">{t.passportTitle || "Registration Passport"}</span>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {t.liveSync || "LIVE SYNC"}
            </span>
          </div>

          {/* Candidate Header + Progress Bar */}
          <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block">
                  {t.candidateRef || "Candidate Profile"}
                </span>
                <span className="text-sm font-bold text-[#0B1F33] dark:text-white truncate block">
                  {registrationData.full_name || user?.full_name || t.awaitingIntake || "Awaiting Intake..."}
                </span>
              </div>
              {onApplyProfileDefaults && !registrationData.full_name && user?.full_name && (
                <button
                  type="button"
                  onClick={onApplyProfileDefaults}
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold flex items-center gap-1 hover:bg-emerald-100 cursor-pointer shrink-0"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{isHindiMode ? "प्रोफ़ाइल भरें" : "Use Profile"}</span>
                </button>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  {t.requiredFields || "Operational Intake"}
                </span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {completedCount} / {totalFields}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                  style={{ width: `${(completedCount / totalFields) * 100}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Live Captured Operational Fields */}
        <div className="p-3.5 flex-1 overflow-y-auto space-y-2">
          {fields.map((f) => {
            const hasVal = Boolean(f.value);
            return (
              <div
                key={f.key}
                className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                  hasVal
                    ? "bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/60"
                    : "bg-slate-50/80 dark:bg-slate-800/40 border-slate-200/70 dark:border-slate-800"
                }`}
              >
                <div className="min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold block">
                    {f.label}
                  </span>
                  <span
                    className={`text-xs font-semibold truncate block mt-0.5 ${
                      hasVal ? "text-[#0B1F33] dark:text-white" : "text-slate-400 italic font-normal"
                    }`}
                  >
                    {f.value || t.notProvidedYet || "Not provided yet"}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      hasVal
                        ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                    }`}
                  >
                    {hasVal ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                    <span>{hasVal ? t.captured || "Captured" : t.pending || "Pending"}</span>
                  </span>
                  {hasVal && onClearField && (
                    <button
                      type="button"
                      onClick={() => onClearField(f.key)}
                      title={`Clear ${f.label} to re-enter`}
                      className="text-[10px] px-1.5 py-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer CTA */}
        <div className="p-3.5 bg-slate-50/80 dark:bg-slate-800/60 border-t border-slate-100 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => {
              stopBotSpeech();
              onProceedToReview();
            }}
            disabled={completedCount === 0 || alreadyRegisteredInCamp}
            className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              alreadyRegisteredInCamp
                ? "bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed"
                : isComplete
                ? "bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm"
                : completedCount > 0
                ? "bg-[#0B1F33] hover:bg-slate-800 text-white"
                : "bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed"
            }`}
          >
            <span>
              {alreadyRegisteredInCamp
                ? isHindiMode
                  ? "इस शिविर में पहले से पंजीकृत"
                  : "Already Registered in This Camp"
                : isComplete
                ? isAutoProceeding
                  ? t.autoProceeding || "All Details Captured • Proceeding..."
                  : t.proceedToReview || "Proceed to Review"
                : t.reviewDetails || "Review Collected Details"}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </aside>
    </div>
  );
}
