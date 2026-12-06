import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConversationMode, JarvisSettings } from '../../shared/types.ts';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string; confidence: number };
    };
  };
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

export type MicPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';

export function useVoiceEngine(params: {
  settings: JarvisSettings;
  mode: ConversationMode;
  onTranscriptFinal: (transcript: string) => void;
}) {
  const { settings, mode, onTranscriptFinal } = params;
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [wakeArmed, setWakeArmed] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [micPermission, setMicPermission] = useState<MicPermissionState>('prompt');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const customAudioRef = useRef<HTMLAudioElement | null>(null);
  const onFinalRef = useRef(onTranscriptFinal);
  onFinalRef.current = onTranscriptFinal;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const shouldKeepListeningRef = useRef(false);

  const sttSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    if (!sttSupported) {
      setMicPermission('unsupported');
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const loadVoices = () => {
        setAvailableVoices(window.speechSynthesis.getVoices());
      };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, [sttSupported]);

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startAudioMeter = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      setMicPermission('granted');

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length / 255;
        setAudioLevel(Math.min(1, avg * 2.4));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicPermission('denied');
        setVoiceError('Microphone permission denied. Allow microphone access in your browser settings.');
      } else {
        setVoiceError('Could not access microphone audio stream.');
      }
      throw err;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (customAudioRef.current) {
      customAudioRef.current.pause();
      customAudioRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const stopListening = useCallback(() => {
    shouldKeepListeningRef.current = false;
    setWakeArmed(false);
    setIsListening(false);
    setInterimTranscript('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    stopAudioMeter();
  }, [stopAudioMeter]);

  const startListening = useCallback(
    async (continuous = false) => {
      if (!settingsRef.current.micEnabled) {
        setVoiceError('Microphone is disabled in Privacy Settings.');
        return;
      }
      if (!sttSupported) {
        setVoiceError('Browser SpeechRecognition is unavailable. Use Chrome/Edge or configure a custom STT URL.');
        return;
      }

      setVoiceError(null);
      // Barge-in: interrupt active speech when user starts listening
      stopSpeaking();

      try {
        await startAudioMeter();
      } catch {
        return;
      }

      const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Ctor) return;

      const recognition = new Ctor();
      recognition.continuous = continuous || modeRef.current === 'hands-free';
      recognition.interimResults = true;
      recognition.lang =
        settingsRef.current.language === 'auto' ? 'en-US' : settingsRef.current.language;

      shouldKeepListeningRef.current = continuous || modeRef.current !== 'text';
      recognitionRef.current = recognition;
      setIsListening(true);
      setWakeArmed(modeRef.current === 'hands-free');

      let activeWakeWindowUntil = 0;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const txt = res[0]?.transcript || '';
          if (res.isFinal) {
            finalText += txt + ' ';
          } else {
            interim += txt;
          }
        }

        // Barge-in if user starts speaking during TTS
        if ((interim.trim() || finalText.trim()) && window.speechSynthesis?.speaking) {
          stopSpeaking();
        }

        setInterimTranscript(interim.trim());

        const cleanFinal = finalText.trim();
        if (!cleanFinal) return;

        if (modeRef.current === 'hands-free') {
          const wakePhrase = (settingsRef.current.wakeWord || 'Hey JARVIS').toLowerCase();
          const lower = cleanFinal.toLowerCase();
          const now = Date.now();
          const hasWake = lower.includes(wakePhrase) || lower.includes('jarvis');
          if (hasWake) {
            const stripped = cleanFinal
              .replace(new RegExp(wakePhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '')
              .replace(/\bjarvis\b[,:\s]*/ig, '')
              .trim();
            activeWakeWindowUntil = now + 20000;
            if (stripped) {
              setInterimTranscript('');
              onFinalRef.current(stripped);
            } else {
              setInterimTranscript('Wake word detected — listening for command...');
            }
          } else if (now <= activeWakeWindowUntil) {
            activeWakeWindowUntil = now + 15000;
            setInterimTranscript('');
            onFinalRef.current(cleanFinal);
          }
        } else {
          setInterimTranscript('');
          onFinalRef.current(cleanFinal);
          if (!continuous && modeRef.current === 'text') {
            stopListening();
          }
        }
      };

      recognition.onerror = (ev) => {
        if (ev.error === 'no-speech' && shouldKeepListeningRef.current) {
          return;
        }
        if (ev.error === 'not-allowed') {
          setMicPermission('denied');
          setVoiceError('Microphone access was blocked by the browser.');
          stopListening();
          return;
        }
        if (ev.error !== 'aborted') {
          setVoiceError(`Speech recognition error: ${ev.error}`);
        }
      };

      recognition.onend = () => {
        if (shouldKeepListeningRef.current && settingsRef.current.micEnabled) {
          try {
            recognition.start();
          } catch {
            setIsListening(false);
            stopAudioMeter();
          }
        } else {
          setIsListening(false);
          stopAudioMeter();
        }
      };

      try {
        recognition.start();
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Unable to start speech recognition.');
        stopListening();
      }
    },
    [startAudioMeter, stopAudioMeter, stopListening, stopSpeaking, sttSupported]
  );

  const speakText = useCallback(
    async (rawText: string) => {
      if (!settingsRef.current.ttsEnabled) return;
      const cleanText = rawText
        .replace(/```[\s\S]*?```/g, ' code block omitted ')
        .replace(/[#*`_>\[\]]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleanText) return;

      stopSpeaking();

      // Custom TTS endpoint (e.g., Piper TTS server)
      if (settingsRef.current.ttsEngine === 'custom' && settingsRef.current.customTtsUrl.trim()) {
        try {
          setIsSpeaking(true);
          const resp = await fetch('/api/voice/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: cleanText,
              speed: settingsRef.current.ttsSpeed,
              voice: settingsRef.current.ttsVoiceName,
            }),
          });
          if (!resp.ok) throw new Error('Custom TTS request failed.');
          const blob = await resp.blob();
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          customAudioRef.current = audio;
          audio.onended = () => {
            setIsSpeaking(false);
            URL.revokeObjectURL(url);
          };
          audio.onerror = () => {
            setIsSpeaking(false);
            URL.revokeObjectURL(url);
          };
          await audio.play();
          return;
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Custom TTS error.');
          setIsSpeaking(false);
          return;
        }
      }

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.rate = Math.min(2, Math.max(0.6, settingsRef.current.ttsSpeed || 1.05));

      const hasUrduChars = /[\u0600-\u06FF]/.test(cleanText);
      const desiredLang = hasUrduChars
        ? 'ur'
        : settingsRef.current.language === 'ur-PK'
          ? 'ur'
          : 'en';

      const voices = window.speechSynthesis.getVoices();
      const chosen =
        voices.find((v) => v.name === settingsRef.current.ttsVoiceName) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(desiredLang)) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));

      if (chosen) utterance.voice = chosen;
      utterance.lang = hasUrduChars ? 'ur-PK' : 'en-US';

      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);

      window.speechSynthesis.speak(utterance);
    },
    [stopSpeaking]
  );

  // Stop mic immediately if privacy kill-switch turned off
  useEffect(() => {
    if (!settings.micEnabled && isListening) {
      stopListening();
    }
  }, [settings.micEnabled, isListening, stopListening]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  return {
    isListening,
    isSpeaking,
    wakeArmed,
    interimTranscript,
    audioLevel,
    micPermission,
    voiceError,
    sttSupported,
    availableVoices,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
    clearVoiceError: () => setVoiceError(null),
  };
}
