/**
 * Client-side adapter for Google Gemini Multimodal Live API (Bidirectional WebSocket)
 * Handles PCM 24kHz audio playback, native speech-to-text recognition (es-MX),
 * realtime turn synchronization, and live conversational transcripts.
 */

const GEMINI_LIVE_MODELS = [
  'models/gemini-4-live',
  'models/gemini-3.8-live'
] as const;
const SETUP_WATCHDOG_MS = 7000;

export interface GeminiLiveSessionConfig {
  wsUrl: string;
  systemPrompt: string;
  firstMessage?: string;
  voiceName?: string; // 'Puck' | 'Charon' | 'Aoede' | 'Fenrir' | 'Kore'
  inputDeviceId?: string;
  outputDeviceId?: string;
  onConnect?: (info: { conversationId: string }) => void;
  onDisconnect?: () => void;
  onError?: (error: any) => void;
  onMessage?: (msg: { source: 'ai' | 'user'; message: string }) => void;
  onUserSpeaking?: (speaking: boolean, volume: number) => void;
  onAiSpeaking?: (speaking: boolean) => void;
  onInterimSpeech?: (interimText: string) => void;
  onMicStatus?: (status: 'listening' | 'speaking' | 'idle' | 'error', details?: string) => void;
}

export class GeminiLiveSession {
  private ws: WebSocket | null = null;
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private recognition: any = null;
  private silenceTimer: any = null;
  private pendingInterimText: string = '';
  
  // Audio playback state
  private audioQueue: AudioBufferSourceNode[] = [];
  private nextPlayTime: number = 0;
  private isAiSpeaking: boolean = false;
  private currentTranscript: { source: 'ai' | 'user'; message: string }[] = [];
  private currentAiTextBuffer: string = '';

  // Fallback raw mic streaming (only used if SpeechRecognition is not supported)
  private mediaStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private muteGain: GainNode | null = null;

  // Call Recording state (MediaRecorder on mixed destination)
  private recordingDest: MediaStreamAudioDestinationNode | null = null;
  private recordingMicStream: MediaStream | null = null;
  private recordingMicSource: MediaStreamAudioSourceNode | null = null;
  private mediaRecorder: any = null;
  private recordedBlobs: Blob[] = [];

  private config: GeminiLiveSessionConfig;
  private isConnected: boolean = false;
  private isSetupComplete: boolean = false;
  private isIntentionallyClosed: boolean = false;
  private isListeningActive: boolean = false;
  private modelCandidateIndex: number = 0;
  private setupWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private isSwitchingModel: boolean = false;
  private sessionId: string;
  private isMuted: boolean = false;
  private isAiSuppressed: boolean = false;
  private lastAiSpeechEndTime: number = 0;
  private userSpeechHangoverUntil: number = 0;
  private consecutiveLoudBargeInFrames: number = 0;
  private userIntentionallyBargedIn: boolean = false;

  constructor(config: GeminiLiveSessionConfig) {
    this.config = config;
    this.sessionId = 'gemini_' + Math.random().toString(36).substring(2, 11);
  }

  private isMobileDevice(): boolean {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    return (
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    );
  }

  public async start(): Promise<void> {
    try {
      this.isIntentionallyClosed = false;
      this.isListeningActive = false;
      this.modelCandidateIndex = 0;
      this.isSwitchingModel = false;

      // 1. Initialize Web Audio Context for output playback
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      this.audioCtx = new AudioCtxClass();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }

      // Master output gain for AI playback
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.setValueAtTime(1.0, this.audioCtx.currentTime);
      this.masterGain.connect(this.audioCtx.destination);

      // Initialize Call Recording (Mix AI audio + User mic into MediaRecorder)
      if (typeof (this.audioCtx as any).createMediaStreamDestination === 'function' && typeof window !== 'undefined' && (window as any).MediaRecorder) {
        try {
          this.recordingDest = this.audioCtx.createMediaStreamDestination();
          this.masterGain.connect(this.recordingDest);

          // Open a single unified getUserMedia stream with autoGainControl disabled
          // so mobile phones do not amplify distant room conversations, and share it cleanly with the PCM stream.
          if (navigator.mediaDevices?.getUserMedia) {
            try {
              this.recordingMicStream = await navigator.mediaDevices.getUserMedia({
                audio: {
                  channelCount: 1,
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: false,
                  ...(this.config.inputDeviceId ? { deviceId: { exact: this.config.inputDeviceId } } : {})
                }
              });
              this.recordingMicSource = this.audioCtx.createMediaStreamSource(this.recordingMicStream);
              this.recordingMicSource.connect(this.recordingDest);
            } catch (micErr) {
              console.warn('[Gemini Live Recorder] Mic not attached to recorder:', micErr);
            }
          }

          const MediaRec = (window as any).MediaRecorder;
          const mimeType = MediaRec.isTypeSupported?.('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus'
            : MediaRec.isTypeSupported?.('audio/mp4')
              ? 'audio/mp4'
              : 'audio/webm';

          this.mediaRecorder = new MediaRec(this.recordingDest.stream, { mimeType });
          this.recordedBlobs = [];

          this.mediaRecorder.ondataavailable = (e: any) => {
            if (e.data && e.data.size > 0) {
              this.recordedBlobs.push(e.data);
            }
          };

          this.mediaRecorder.start(1000);
          console.log('[Gemini Live Recorder] Call recording started (' + mimeType + ')');
        } catch (recErr) {
          console.warn('[Gemini Live Recorder] Failed to start recorder:', recErr);
        }
      }

      // Support specific output device if requested and supported
      if (this.config.outputDeviceId && typeof (this.audioCtx as any).setSinkId === 'function') {
        try {
          await (this.audioCtx as any).setSinkId(this.config.outputDeviceId);
        } catch (sinkErr) {
          console.warn('[Gemini Live] setSinkId not applied:', sinkErr);
        }
      }

      // 2. Connect to Gemini Live WebSocket (with automatic fallback between models)
      this.connectWebSocket();

    } catch (err) {
      console.error('[Gemini Live start failed]', err);
      if (this.config.onError) this.config.onError(err);
      this.end();
      throw err;
    }
  }

  private clearSetupWatchdog(): void {
    if (this.setupWatchdogTimer) {
      clearTimeout(this.setupWatchdogTimer);
      this.setupWatchdogTimer = null;
    }
  }

  private tryFallbackModel(reason: string): boolean {
    this.clearSetupWatchdog();
    if (
      this.isIntentionallyClosed ||
      this.isSetupComplete ||
      this.modelCandidateIndex + 1 >= GEMINI_LIVE_MODELS.length
    ) {
      return false;
    }

    const currentModel = GEMINI_LIVE_MODELS[this.modelCandidateIndex];
    const nextModel = GEMINI_LIVE_MODELS[this.modelCandidateIndex + 1];
    console.warn(
      `[Gemini Live] Model ${currentModel} failed before setupComplete (${reason}). Falling back to ${nextModel}...`
    );

    this.isSwitchingModel = true;
    const oldWs = this.ws;
    this.ws = null;
    if (oldWs) {
      oldWs.onopen = null;
      oldWs.onmessage = null;
      oldWs.onerror = null;
      oldWs.onclose = null;
      try { oldWs.close(); } catch (_) {}
    }

    this.isConnected = false;
    this.modelCandidateIndex += 1;
    this.isSwitchingModel = false;
    this.connectWebSocket();
    return true;
  }

  private connectWebSocket(): void {
    const activeModel = GEMINI_LIVE_MODELS[this.modelCandidateIndex];
    const ws = new WebSocket(this.config.wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws || this.isIntentionallyClosed) return;
      this.isConnected = true;
      this.clearSetupWatchdog();
      this.setupWatchdogTimer = setTimeout(() => {
        if (!this.isSetupComplete && !this.isIntentionallyClosed) {
          const switched = this.tryFallbackModel(`setup timeout on ${activeModel}`);
          if (!switched && this.config.onError) {
            this.config.onError(
              new Error(`La conexión con ${activeModel} tardó demasiado en iniciar.`)
            );
          }
        }
      }, SETUP_WATCHDOG_MS);
      // Step 1: Send setup frame FIRST, then wait for setupComplete before sending audio/input
      this.sendSetupFrame();
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      this.handleServerMessage(event.data);
    };

    ws.onerror = (err) => {
      if (this.ws !== ws || this.isSwitchingModel) return;
      const canFallback =
        !this.isSetupComplete &&
        this.modelCandidateIndex + 1 < GEMINI_LIVE_MODELS.length;
      if (canFallback) {
        console.warn(`[Gemini Live WS Error on ${activeModel}, awaiting close/fallback]`, err);
        return;
      }
      console.error('[Gemini Live WS Error]', err);
      if (this.config.onError && !this.isIntentionallyClosed) {
        this.config.onError(err);
      }
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws || this.isSwitchingModel) return;
      this.clearSetupWatchdog();
      console.log(`[Gemini Live WS Closed] (${activeModel})`, ev.code, ev.reason);
      const wasReady = this.isSetupComplete;
      this.isConnected = false;
      this.isSetupComplete = false;

      // Clean close or intentional user hangup
      if (this.isIntentionallyClosed || ev.code === 1000) {
        if (this.config.onDisconnect) this.config.onDisconnect();
        return;
      }

      // If the call was already established and running, treat as disconnect
      if (wasReady) {
        if (this.config.onDisconnect) this.config.onDisconnect();
        return;
      }

      if (this.tryFallbackModel(`close ${ev.code}: ${ev.reason || 'no reason'}`)) {
        return;
      }

      // Only report an error if all model candidates failed before setupComplete
      const msg = ev.reason || (ev.code === 1007 || ev.code === 1008
        ? `API Key o permisos de Gemini no válidos (Código ${ev.code})`
        : `La conexión con Gemini se cerró antes de iniciar (Código ${ev.code})`);

      if (this.config.onError) {
        this.config.onError(new Error(msg));
      }
    };
  }

  private sendSetupFrame(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const voice = this.config.voiceName || 'Puck';
    const modelName = GEMINI_LIVE_MODELS[this.modelCandidateIndex];
    console.log(`[Gemini Live] Sending setup frame for ${modelName} (voice: ${voice})`);

    const setupPayload = {
      setup: {
        model: modelName,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: voice
              }
            }
          }
        },
        outputAudioTranscription: {},
        inputAudioTranscription: {},
        systemInstruction: {
          parts: [
            {
              text: `${this.config.systemPrompt}
IMPORTANTE: Habla siempre en español de México con tono y modismos ejecutivos realistas. Sé conciso y natural en tus respuestas (1 a 2 oraciones máximo por turno como en una conversación real). NUNCA rompas el personaje, NO hagas coaching ni digas que eres una IA.`
            }
          ]
        }
      }
    };

    this.ws.send(JSON.stringify(setupPayload));
  }

  private sendInitialTriggerTurn(greeting: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    // Trigger the model to speak the greeting aloud upon connection
    const triggerTurn = {
      clientContent: {
        turns: [
          {
            role: 'user',
            parts: [
              {
                text: `[La interacción acaba de comenzar. Di en voz alta de inmediato únicamente tu saludo inicial: "${greeting}"]`
              }
            ]
          }
        ],
        turnComplete: true
      }
    };

    try {
      this.ws.send(JSON.stringify(triggerTurn));
    } catch (err) {
      console.error('[Gemini Live trigger turn error]', err);
    }
  }

  /**
   * Public method to send a user utterance (voice transcript or typed test message)
   * into the active Gemini Live session with turnComplete: true.
   */
  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (muted) {
      if (this.silenceTimer) {
        clearTimeout(this.silenceTimer);
        this.silenceTimer = null;
      }
      this.pendingInterimText = '';
      if (this.config.onInterimSpeech) this.config.onInterimSpeech('');
      if (this.config.onUserSpeaking) this.config.onUserSpeaking(false, 0);
    }
    if (this.config.onMicStatus) {
      this.config.onMicStatus(muted ? 'idle' : 'listening', muted ? 'Micrófono en pausa' : undefined);
    }
  }

  public isUserMuted(): boolean {
    return this.isMuted;
  }

  public suppressAiOutput(suppress: boolean): void {
    this.isAiSuppressed = suppress;
    if (suppress) {
      this.stopAiAudioPlayback();
      this.currentAiTextBuffer = '';
      if (this.config.onAiSpeaking) this.config.onAiSpeaking(false);
    }
  }

  public stopAiPlayback(): void {
    this.stopAiAudioPlayback();
  }

  public sendUserTurn(text: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.warn('[Gemini Live] Cannot send user turn, WebSocket is not open.');
      return;
    }

    const trimmed = text.trim();
    if (!trimmed) return;

    console.log('[Gemini Live] Sending User Turn to Model:', trimmed);

    // 1. Clear any pending interim speech display
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    this.pendingInterimText = '';
    if (this.config.onInterimSpeech) {
      this.config.onInterimSpeech('');
    }

    // 2. Add message to local transcript and trigger onMessage callback
    const lastMsg = this.currentTranscript[this.currentTranscript.length - 1];
    if (!lastMsg || lastMsg.source !== 'user' || lastMsg.message !== trimmed) {
      this.currentTranscript.push({ source: 'user', message: trimmed });
      if (this.config.onMessage) {
        this.config.onMessage({ source: 'user', message: trimmed });
      }
    }

    // 3. Send turn over WebSocket
    const userTurn = {
      clientContent: {
        turns: [
          {
            role: 'user',
            parts: [{ text: trimmed }]
          }
        ],
        turnComplete: true
      }
    };

    try {
      this.ws.send(JSON.stringify(userTurn));
    } catch (err) {
      console.error('[Gemini Live sendUserTurn error]', err);
    }
  }

  /**
   * Starts user voice listening after Alfonso finishes greeting.
   * Uses Web Speech API for zero-collision native speech recognition (es-MX)
   * with fallback to raw PCM getUserMedia if SpeechRecognition is unavailable.
   */
  private startVoiceListening(): void {
    if (this.isListeningActive || this.isIntentionallyClosed) return;
    this.isListeningActive = true;

    // En dispositivos móviles (Android / iOS), usar directamente el stream PCM unificado
    // para evitar la colisión de hardware entre MediaRecorder y webkitSpeechRecognition (error audio-capture).
    if (this.isMobileDevice()) {
      console.log('[Gemini Live] Mobile device detected: using unified raw PCM mic stream with anti-echo & noise gate.');
      this.startRawPcmMicStream();
      return;
    }

    const SpeechRecClass = typeof window !== 'undefined' && 
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

    if (SpeechRecClass) {
      this.startNativeSpeechRecognition(SpeechRecClass);
    } else {
      console.log('[Gemini Live] SpeechRecognition not supported on this browser, using raw PCM audio stream.');
      this.startRawPcmMicStream();
    }
  }

  private startNativeSpeechRecognition(SpeechRecClass: any): void {
    try {
      this.recognition = new SpeechRecClass();
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.lang = 'es-MX';
      this.recognition.maxAlternatives = 1;

      this.recognition.onstart = () => {
        console.log('[Gemini Live] Native Speech Recognition is listening (es-MX)...');
        if (this.config.onMicStatus) {
          this.config.onMicStatus('listening');
        }
      };

      this.recognition.onspeechstart = () => {
        if (this.isMuted || this.isAiSpeaking || Date.now() - this.lastAiSpeechEndTime < 450) return;
        if (this.config.onUserSpeaking) this.config.onUserSpeaking(true, 0.7);
        if (this.config.onMicStatus) this.config.onMicStatus('speaking');
      };

      this.recognition.onspeechend = () => {
        if (this.config.onUserSpeaking) this.config.onUserSpeaking(false, 0);
        if (this.config.onMicStatus) this.config.onMicStatus('listening');

        // If the user stopped speaking and we have a pending utterance, commit it now!
        if (this.pendingInterimText && !this.isAiSpeaking && Date.now() - this.lastAiSpeechEndTime >= 450) {
          const toSend = this.pendingInterimText;
          this.pendingInterimText = '';
          if (this.silenceTimer) {
            clearTimeout(this.silenceTimer);
            this.silenceTimer = null;
          }
          this.sendUserTurn(toSend);
        }
      };

      this.recognition.onresult = (event: any) => {
        // Candado Anti-Eco: mientras el prospecto habla por el altavoz (o en los 450ms posteriores),
        // ignorar lo que capte el micrófono para que el prospecto jamás se transcriba ni se corte a sí mismo.
        if (this.isMuted || this.isAiSpeaking || Date.now() - this.lastAiSpeechEndTime < 450) {
          this.pendingInterimText = '';
          if (this.silenceTimer) {
            clearTimeout(this.silenceTimer);
            this.silenceTimer = null;
          }
          return;
        }

        let interimText = '';
        let finalUtterance = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal) {
            finalUtterance += item[0].transcript;
          } else {
            interimText += item[0].transcript;
          }
        }

        const currentText = (finalUtterance || interimText).trim();

        // Broadcast interim speech to UI for real-time visualization as user speaks
        if (currentText && this.config.onInterimSpeech) {
          this.config.onInterimSpeech(currentText);
        }

        if (interimText || finalUtterance) {
          if (this.config.onUserSpeaking) this.config.onUserSpeaking(true, 0.8);
        }

        // If recognizer gave a final utterance, commit immediately
        if (finalUtterance.trim()) {
          this.pendingInterimText = '';
          if (this.silenceTimer) {
            clearTimeout(this.silenceTimer);
            this.silenceTimer = null;
          }
          this.sendUserTurn(finalUtterance.trim());
        } else if (interimText.trim()) {
          // If only interim text, store it and set silence debounce timer (1100ms)
          this.pendingInterimText = interimText.trim();
          if (this.silenceTimer) clearTimeout(this.silenceTimer);
          this.silenceTimer = setTimeout(() => {
            if (this.pendingInterimText && !this.isAiSpeaking) {
              const toSend = this.pendingInterimText;
              this.pendingInterimText = '';
              this.sendUserTurn(toSend);
            }
          }, 1100);
        }
      };

      this.recognition.onerror = (err: any) => {
        if (err.error !== 'no-speech' && err.error !== 'aborted') {
          console.warn('[Gemini Live SpeechRecognition Error]:', err.error);
        }
        // En Android/iOS, si MediaRecorder ya ocupa el micrófono, SpeechRecognition lanza audio-capture o service-not-allowed.
        // En ese caso conmutamos automáticamente al stream PCM directo hacia Gemini Live.
        if (err.error === 'audio-capture' || err.error === 'service-not-allowed') {
          console.log('[Gemini Live] Switching to raw PCM mic stream after SpeechRecognition conflict:', err.error);
          try { this.recognition?.stop(); } catch (_) {}
          this.recognition = null;
          this.startRawPcmMicStream();
          return;
        }
        if (err.error === 'not-allowed') {
          if (this.config.onMicStatus) {
            this.config.onMicStatus('error', 'Permiso de micrófono no otorgado en el navegador.');
          }
        }
      };

      this.recognition.onend = () => {
        if (this.config.onUserSpeaking) this.config.onUserSpeaking(false, 0);

        // If there was any pending uncommitted speech, commit it
        if (this.pendingInterimText && !this.isAiSpeaking) {
          const toSend = this.pendingInterimText;
          this.pendingInterimText = '';
          if (this.silenceTimer) {
            clearTimeout(this.silenceTimer);
            this.silenceTimer = null;
          }
          this.sendUserTurn(toSend);
        }

        // Automatically restart speech recognition while call is active
        if (this.isConnected && !this.isIntentionallyClosed && this.isListeningActive && this.recognition) {
          try {
            setTimeout(() => {
              if (this.isConnected && !this.isIntentionallyClosed && this.isListeningActive && this.recognition) {
                this.recognition?.start();
              }
            }, 120);
          } catch (_) {}
        }
      };

      this.recognition.start();
    } catch (e) {
      console.warn('[Gemini Live] Failed to start native SpeechRecognition, falling back to raw PCM:', e);
      this.startRawPcmMicStream();
    }
  }

  private async startRawPcmMicStream(): Promise<void> {
    if (!this.audioCtx || this.processor) return;

    try {
      if (this.recordingMicStream && this.recordingMicStream.active) {
        this.mediaStream = this.recordingMicStream;
      } else {
        const micConstraints: MediaStreamConstraints = {
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: false,
            ...(this.config.inputDeviceId ? { deviceId: { exact: this.config.inputDeviceId } } : {})
          }
        };
        this.mediaStream = await navigator.mediaDevices.getUserMedia(micConstraints);
      }

      if (this.config.onMicStatus) {
        this.config.onMicStatus('listening');
      }

      this.micSource = this.audioCtx.createMediaStreamSource(this.mediaStream);
      this.processor = this.audioCtx.createScriptProcessor(2048, 1, 1);

      // Umbral de Noise Gate (ignora pláticas lejanas de fondo en la habitación)
      const NOISE_GATE_RMS = 0.035;
      // Umbral alto para interrupción voluntaria (barge-in hablando fuerte pegado al teléfono)
      const BARGE_IN_RMS = 0.22;

      this.processor.onaudioprocess = (e) => {
        if (!this.isConnected || !this.isSetupComplete || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
          return;
        }

        const inputBuffer = e.inputBuffer.getChannelData(0);
        const inputRate = this.audioCtx?.sampleRate || 48000;
        const targetLen = Math.floor(inputBuffer.length / (inputRate / 16000));

        if (this.isMuted) {
          if (this.config.onUserSpeaking) this.config.onUserSpeaking(false, 0);
          return;
        }

        let sum = 0;
        for (let i = 0; i < inputBuffer.length; i++) {
          sum += inputBuffer[i] * inputBuffer[i];
        }
        const rms = Math.sqrt(sum / inputBuffer.length);

        const inAiEchoWindow = this.isAiSpeaking || (Date.now() - this.lastAiSpeechEndTime < 450);

        if (inAiEchoWindow) {
          // Candado Half-Duplex Anti-Eco: mientras Mariana habla por el altavoz del celular,
          // bloqueamos el retorno acústico del altavoz enviando silencio digital puro,
          // salvo que el usuario hable muy fuerte durante >= 5 cuadros seguidos para interrumpir.
          if (rms >= BARGE_IN_RMS) {
            this.consecutiveLoudBargeInFrames++;
          } else {
            this.consecutiveLoudBargeInFrames = 0;
          }

          if (this.consecutiveLoudBargeInFrames >= 5) {
            this.userIntentionallyBargedIn = true;
            this.consecutiveLoudBargeInFrames = 0;
            this.stopAiAudioPlayback();
            if (this.config.onAiSpeaking) this.config.onAiSpeaking(false);
          } else {
            if (this.config.onUserSpeaking) this.config.onUserSpeaking(false, 0);
            const silentPcm = new Int16Array(targetLen);
            this.sendPcm16Chunk(silentPcm);
            return;
          }
        } else {
          this.consecutiveLoudBargeInFrames = 0;
        }

        // Compuerta de Ruido (Noise Gate): filtra conversaciones ajenas de fondo en el cuarto
        if (rms >= NOISE_GATE_RMS) {
          this.userSpeechHangoverUntil = Date.now() + 500;
        }

        const isUserVoiceActive = rms >= NOISE_GATE_RMS || Date.now() < this.userSpeechHangoverUntil;

        if (this.config.onUserSpeaking) {
          this.config.onUserSpeaking(rms >= NOISE_GATE_RMS, rms >= NOISE_GATE_RMS ? Math.min(1, rms * 5) : 0);
        }
        if (this.config.onMicStatus) {
          this.config.onMicStatus(rms >= NOISE_GATE_RMS ? 'speaking' : 'listening');
        }

        // Si solo hay ruido/plática de fondo por debajo del umbral y ya pasó la ventana de 500ms,
        // enviamos silencio digital puro (ceros) para que Gemini detecte de inmediato el fin de turno y conteste.
        const pcm16 = isUserVoiceActive
          ? this.downsampleTo16k(inputBuffer, inputRate)
          : new Int16Array(targetLen);

        this.sendPcm16Chunk(pcm16);
      };

      this.muteGain = this.audioCtx.createGain();
      this.muteGain.gain.setValueAtTime(0, this.audioCtx.currentTime);

      this.micSource.connect(this.processor);
      this.processor.connect(this.muteGain);
      this.muteGain.connect(this.audioCtx.destination);
    } catch (err) {
      console.error('[Gemini Live startRawPcmMicStream error]', err);
    }
  }

  private sendPcm16Chunk(pcm16: Int16Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64Audio = btoa(binary);

    const mediaChunk = {
      realtimeInput: {
        mediaChunks: [
          {
            mimeType: 'audio/pcm;rate=16000',
            data: base64Audio
          }
        ]
      }
    };

    try {
      this.ws.send(JSON.stringify(mediaChunk));
    } catch (_) {}
  }

  private downsampleTo16k(input: Float32Array, inputRate: number): Int16Array {
    if (inputRate === 16000) {
      const pcm16 = new Int16Array(input.length);
      for (let i = 0; i < input.length; i++) {
        const s = Math.max(-1, Math.min(1, input[i]));
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return pcm16;
    }

    const ratio = inputRate / 16000;
    const newLength = Math.floor(input.length / ratio);
    const pcm16 = new Int16Array(newLength);

    for (let i = 0; i < newLength; i++) {
      const originIndex = i * ratio;
      const indexFloor = Math.floor(originIndex);
      const indexCeil = Math.min(input.length - 1, indexFloor + 1);
      const fraction = originIndex - indexFloor;
      const sample = (input[indexFloor] || 0) * (1 - fraction) + (input[indexCeil] || 0) * fraction;
      const s = Math.max(-1, Math.min(1, sample));
      pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }

    return pcm16;
  }

  private async handleServerMessage(data: any): Promise<void> {
    try {
      let rawText = '';
      if (typeof data === 'string') {
        rawText = data;
      } else if (data instanceof Blob) {
        rawText = await data.text();
      } else if (data instanceof ArrayBuffer) {
        rawText = new TextDecoder().decode(data);
      } else {
        return;
      }

      let json: any;
      try {
        json = JSON.parse(rawText);
      } catch (parseErr) {
        console.warn('[Gemini Live] Message parse error, rawText:', rawText, parseErr);
        return;
      }

      // Check for errors
      if (json.error) {
        const errText = JSON.stringify(json.error);
        if (!this.isSetupComplete && this.tryFallbackModel(errText)) {
          return;
        }
        console.error('[Gemini Live Server Error]', json.error);
        if (this.config.onError && !this.isIntentionallyClosed) {
          this.config.onError(json.error);
        }
        return;
      }

      // 1. Setup complete handshake acknowledgment
      if (json.setupComplete) {
        this.clearSetupWatchdog();
        console.log(
          `[Gemini Live] Setup complete acknowledged by server (${GEMINI_LIVE_MODELS[this.modelCandidateIndex]})! Answering call...`
        );
        this.isSetupComplete = true;

        if (this.config.onConnect) {
          this.config.onConnect({ conversationId: this.sessionId });
        }

        // Trigger prospect's spoken greeting FIRST.
        // Voice listening starts cleanly after Alfonso finishes greeting.
        const greeting = this.config.firstMessage || '¿Bueno? ¿Quién habla?';
        this.sendInitialTriggerTurn(greeting);
        return;
      }

      // 2. Interruption detection (barge-in): Gemini detected user speaking
      if (json.serverContent?.interrupted) {
        if ((this.isAiSpeaking || Date.now() - this.lastAiSpeechEndTime < 450) && !this.userIntentionallyBargedIn) {
          console.log('[Gemini Live] Ignored false server interruption (speaker echo protection)');
          return;
        }
        console.log('[Gemini Live] Interruption detected (barge-in)!');
        this.userIntentionallyBargedIn = false;
        this.stopAiAudioPlayback();
        if (this.config.onAiSpeaking) this.config.onAiSpeaking(false);
        return;
      }

      // Extract input audio transcription if sent by Gemini (when using raw PCM mic stream)
      const inputTranscriptionText =
        json.serverContent?.inputTranscription?.text ||
        json.serverContent?.inputAudioTranscription?.text ||
        json.inputTranscription?.text;

      if (inputTranscriptionText && !this.recognition) {
        this.pendingInterimText = (this.pendingInterimText + ' ' + inputTranscriptionText).trim();
        if (this.config.onInterimSpeech) {
          this.config.onInterimSpeech(this.pendingInterimText);
        }
      }

      // Extract output audio transcription if sent by Gemini
      const outputTranscriptionText =
        json.serverContent?.outputTranscription?.text ||
        json.serverContent?.outputAudioTranscription?.text ||
        json.outputTranscription?.text ||
        json.outputAudioTranscription?.text;

      if (outputTranscriptionText) {
        if (this.pendingInterimText && !this.recognition) {
          const userSpoken = this.pendingInterimText.trim();
          this.pendingInterimText = '';
          if (this.config.onInterimSpeech) this.config.onInterimSpeech('');
          if (userSpoken) {
            this.currentTranscript.push({ source: 'user', message: userSpoken });
            if (this.config.onMessage) {
              this.config.onMessage({ source: 'user', message: userSpoken });
            }
          }
        }
        this.currentAiTextBuffer += outputTranscriptionText;
      }

      // 3. Model Turn: Audio output & text transcripts
      const modelTurn = json.serverContent?.modelTurn;
      if (modelTurn?.parts) {
        if (this.isAiSuppressed) {
          return;
        }
        for (const part of modelTurn.parts) {
          // A. Audio Chunk
          if (part.inlineData && part.inlineData.mimeType?.includes('audio/pcm')) {
            const rawBase64 = part.inlineData.data;
            this.playPcmAudioChunk(rawBase64);
          }

          // B. Text Transcript from model
          if (part.text) {
            this.currentAiTextBuffer += part.text;
          }
        }
      }

      // 4. Turn complete
      if (json.serverContent?.turnComplete) {
        console.log('[Gemini Live] Model turn complete.');
        let aiText = this.currentAiTextBuffer.trim();

        // If turn ended without explicit text part (native audio mode), fallback to firstMessage or recorded prompt
        if (!aiText && this.currentTranscript.length === 0) {
          aiText = this.config.firstMessage || '¿Bueno? ¿Quién habla?';
        }

        if (aiText) {
          console.log('[Gemini Live AI Turn Transcript]:', aiText);
          this.currentTranscript.push({ source: 'ai', message: aiText });
          if (this.config.onMessage) {
            this.config.onMessage({ source: 'ai', message: aiText });
          }
        }
        this.currentAiTextBuffer = '';

        // Start listening to user voice once initial greeting turn has completed!
        if (!this.isListeningActive) {
          this.startVoiceListening();
        }
      }

    } catch (err) {
      console.error('[Gemini Live Parse Error]', err);
    }
  }

  private playPcmAudioChunk(base64Pcm: string): void {
    if (this.isAiSuppressed || !this.audioCtx) return;

    try {
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }

      const binaryStr = atob(base64Pcm);
      const byteLen = binaryStr.length;
      if (byteLen < 2) return;

      const bytes = new Uint8Array(byteLen);
      for (let i = 0; i < byteLen; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }

      // Safe 16-bit PCM little-endian conversion using DataView
      const sampleCount = Math.floor(byteLen / 2);
      const dataView = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
      const audioBuffer = this.audioCtx.createBuffer(1, sampleCount, 24000);
      const channelData = audioBuffer.getChannelData(0);

      for (let i = 0; i < sampleCount; i++) {
        const int16 = dataView.getInt16(i * 2, true);
        channelData[i] = int16 / 32768.0;
      }

      const sourceNode = this.audioCtx.createBufferSource();
      sourceNode.buffer = audioBuffer;
      sourceNode.connect(this.masterGain || this.audioCtx.destination);

      const currentTime = this.audioCtx.currentTime;
      if (this.nextPlayTime < currentTime) {
        this.nextPlayTime = currentTime;
      }

      sourceNode.start(this.nextPlayTime);
      this.nextPlayTime += audioBuffer.duration;

      this.audioQueue.push(sourceNode);

      if (!this.isAiSpeaking) {
        this.isAiSpeaking = true;
        if (this.config.onAiSpeaking) this.config.onAiSpeaking(true);
      }

      sourceNode.onended = () => {
        const idx = this.audioQueue.indexOf(sourceNode);
        if (idx !== -1) this.audioQueue.splice(idx, 1);
        if (this.audioQueue.length === 0) {
          this.isAiSpeaking = false;
          this.lastAiSpeechEndTime = Date.now();
          if (this.config.onAiSpeaking) this.config.onAiSpeaking(false);
        }
      };

    } catch (err) {
      console.error('[Play PCM Audio Chunk Error]', err);
    }
  }

  private stopAiAudioPlayback(): void {
    for (const node of this.audioQueue) {
      try { node.stop(); } catch (_) {}
    }
    this.audioQueue = [];
    if (this.audioCtx) {
      this.nextPlayTime = this.audioCtx.currentTime;
    }
    this.isAiSpeaking = false;
  }

  /**
   * Finalizes call recording and returns the full mixed WebM audio Blob
   */
  public async stopRecording(): Promise<Blob | null> {
    return new Promise<Blob | null>((resolve) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
        if (this.recordedBlobs.length > 0) {
          const type = this.recordedBlobs[0].type || 'audio/webm';
          resolve(new Blob(this.recordedBlobs, { type }));
        } else {
          resolve(null);
        }
        return;
      }

      let resolved = false;
      const timeout = setTimeout(() => {
        if (resolved) return;
        resolved = true;
        if (this.recordedBlobs.length > 0) {
          const type = this.recordedBlobs[0].type || 'audio/webm';
          resolve(new Blob(this.recordedBlobs, { type }));
        } else {
          resolve(null);
        }
      }, 1500);

      this.mediaRecorder.onstop = () => {
        if (resolved) return;
        resolved = true;
        clearTimeout(timeout);
        if (this.recordedBlobs.length > 0) {
          const type = this.recordedBlobs[0].type || 'audio/webm';
          const finalBlob = new Blob(this.recordedBlobs, { type });
          console.log('[Gemini Live Recorder] Call recording finalized, size:', finalBlob.size, 'bytes');
          resolve(finalBlob);
        } else {
          resolve(null);
        }
      };

      try {
        this.mediaRecorder.stop();
      } catch (err) {
        console.warn('[Gemini Live Recorder] Error stopping recorder:', err);
        if (!resolved) {
          resolved = true;
          clearTimeout(timeout);
          if (this.recordedBlobs.length > 0) {
            const type = this.recordedBlobs[0].type || 'audio/webm';
            resolve(new Blob(this.recordedBlobs, { type }));
          } else {
            resolve(null);
          }
        }
      }
    });
  }

  public end(): void {
    this.isIntentionallyClosed = true;
    this.isListeningActive = false;
    this.clearSetupWatchdog();
    this.stopAiAudioPlayback();

    // Clean up Call Recording resources
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try { this.mediaRecorder.stop(); } catch (_) {}
    }
    this.mediaRecorder = null;

    if (this.recordingMicStream) {
      this.recordingMicStream.getTracks().forEach((t) => t.stop());
      this.recordingMicStream = null;
    }
    if (this.recordingMicSource) {
      try { this.recordingMicSource.disconnect(); } catch (_) {}
      this.recordingMicSource = null;
    }
    if (this.recordingDest) {
      try { this.recordingDest.disconnect(); } catch (_) {}
      this.recordingDest = null;
    }

    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    this.pendingInterimText = '';

    if (this.recognition) {
      try { this.recognition.stop(); } catch (_) {}
      this.recognition = null;
    }

    if (this.processor) {
      try { this.processor.disconnect(); } catch (_) {}
      this.processor = null;
    }

    if (this.muteGain) {
      try { this.muteGain.disconnect(); } catch (_) {}
      this.muteGain = null;
    }

    if (this.micSource) {
      try { this.micSource.disconnect(); } catch (_) {}
      this.micSource = null;
    }

    if (this.masterGain) {
      try { this.masterGain.disconnect(); } catch (_) {}
      this.masterGain = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }

    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      try { this.audioCtx.close(); } catch (_) {}
      this.audioCtx = null;
    }

    if (this.ws) {
      try { this.ws.close(); } catch (_) {}
      this.ws = null;
    }

    this.isConnected = false;
    this.isSetupComplete = false;
  }

  public getTranscript(): { source: 'ai' | 'user'; message: string }[] {
    return this.currentTranscript;
  }
}
