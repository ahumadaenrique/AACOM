import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const LIVE_MODEL_CANDIDATES = [
  'models/gemini-4-live',
  'models/gemini-3.8-live'
] as const;

interface SingleLiveDiagnosticResult {
  success: boolean;
  events: string[];
  greetingModelAudioBytes: number;
  greetingModelText: string;
  userTurnResponseAudioBytes: number;
  userTurnResponseText: string;
  sampleAudioBase64?: string;
  error?: string;
}

async function runSingleModelDiagnostic(
  WebSocketClass: any,
  wsUrl: string,
  modelName: string,
  logs: string[],
  log: (msg: string) => void,
  timeoutMs: number
): Promise<SingleLiveDiagnosticResult> {
  return new Promise<SingleLiveDiagnosticResult>((resolve) => {
    const ws = new WebSocketClass(wsUrl);

    let step = 'connecting';
    let greetingAudioBytes = 0;
    let greetingText = '';
    let userTurnAudioBytes = 0;
    let userTurnText = '';
    let sampleAudioBase64 = '';
    let initialTurnDone = false;
    let userTurnDone = false;
    let settled = false;

    const finish = (res: SingleLiveDiagnosticResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { ws.close(); } catch (_) {}
      resolve(res);
    };

    const timeout = setTimeout(() => {
      log(`[${modelName}] TIMEOUT reached at step: ${step}`);
      finish({
        success: false,
        events: logs,
        greetingModelAudioBytes: greetingAudioBytes,
        greetingModelText: greetingText,
        userTurnResponseAudioBytes: userTurnAudioBytes,
        userTurnResponseText: userTurnText,
        error: `Test timed out at step: ${step} (${modelName})`
      });
    }, timeoutMs);

    ws.onopen = () => {
      step = 'setup';
      log(`[${modelName}] WebSocket connected (OPEN). Sending BidiGenerateContent setup frame...`);

      const setupPayload = {
        setup: {
          model: modelName,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: 'Puck'
                }
              }
            }
          },
          outputAudioTranscription: {},
          systemInstruction: {
            parts: [
              {
                text: 'Eres Alfonso Junco, un prospecto de 42 años en México. Estás en una llamada telefónica real. Responde siempre en español de México de forma natural, realista y concisa (1 o 2 oraciones).'
              }
            ]
          }
        }
      };

      ws.send(JSON.stringify(setupPayload));
    };

    ws.onmessage = async (event: any) => {
      try {
        let raw = '';
        if (typeof event.data === 'string') {
          raw = event.data;
        } else if (event.data && typeof event.data.text === 'function') {
          raw = await event.data.text();
        } else if (event.data instanceof ArrayBuffer) {
          raw = new TextDecoder().decode(event.data);
        } else if (typeof Buffer !== 'undefined' && Buffer.isBuffer(event.data)) {
          raw = event.data.toString('utf8');
        } else {
          raw = String(event.data);
        }
        const json = JSON.parse(raw);
        if (json.serverContent) {
          const sc = json.serverContent;
          log(`SC keys: [${Object.keys(sc).join(', ')}]` +
            (sc.modelTurn ? ` | parts: ${sc.modelTurn.parts?.map((p: any) => Object.keys(p).join('+')).join(', ')}` : '') +
            (sc.outputTranscription ? ` | outTranscript: ${JSON.stringify(sc.outputTranscription)}` : '') +
            (sc.outputAudioTranscription ? ` | outAudioTranscript: ${JSON.stringify(sc.outputAudioTranscription)}` : ''));
        } else {
          log(`WS Msg keys: [${Object.keys(json).join(', ')}]`);
        }

        if (json.error) {
          log(`[${modelName}] ERROR from server: ${JSON.stringify(json.error)}`);
          finish({
            success: false,
            events: logs,
            greetingModelAudioBytes: greetingAudioBytes,
            greetingModelText: greetingText,
            userTurnResponseAudioBytes: userTurnAudioBytes,
            userTurnResponseText: userTurnText,
            error: JSON.stringify(json.error)
          });
          return;
        }

        if (json.setupComplete) {
          log(`[${modelName}] setupComplete received from Google! Initializing Phase 1 (Trigger greeting)...`);
          step = 'greeting_sent';

          const triggerTurn = {
            clientContent: {
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: '[El teléfono acaba de sonar y has descolgado. Di exactamente tu saludo inicial: "¡Bueno! Sí, dígame."]'
                    }
                  ]
                }
              ],
              turnComplete: true
            }
          };

          ws.send(JSON.stringify(triggerTurn));
          return;
        }

        const transcriptionText =
          json.serverContent?.outputTranscription?.text ||
          json.serverContent?.outputAudioTranscription?.text ||
          json.outputTranscription?.text ||
          json.outputAudioTranscription?.text;

        if (transcriptionText) {
          if (!initialTurnDone) {
            greetingText += transcriptionText;
          } else {
            userTurnText += transcriptionText;
          }
        }

        const modelTurn = json.serverContent?.modelTurn;
        if (modelTurn?.parts) {
          for (const part of modelTurn.parts) {
            if (part.inlineData?.data) {
              const chunkLen = part.inlineData.data.length;
              if (!initialTurnDone) {
                greetingAudioBytes += chunkLen;
                if (sampleAudioBase64.length < 160000) {
                  sampleAudioBase64 += part.inlineData.data;
                }
              } else {
                userTurnAudioBytes += chunkLen;
              }
            }
            if (part.text) {
              if (!initialTurnDone) {
                greetingText += part.text;
              } else {
                userTurnText += part.text;
              }
            }
          }
        }

        if (json.serverContent?.interrupted) {
          log('Interruption event detected (barge-in)');
        }

        if (json.serverContent?.turnComplete) {
          if (!initialTurnDone) {
            initialTurnDone = true;
            log(`Greeting turn completed by Alfonso! (Audio Base64 bytes: ${greetingAudioBytes}, Text: "${greetingText || '(native audio)'}")`);
            log('Now sending USER TURN: "Hola Alfonso, buenas tardes, soy Enrique Ahumada..."');
            step = 'user_turn_sent';

            const userTurn = {
              clientContent: {
                turns: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: 'Hola Alfonso, buenas tardes, soy Enrique Ahumada, asesor patrimonial, ¿cómo te encuentras hoy?'
                      }
                    ]
                  }
                ],
                turnComplete: true
              }
            };

            ws.send(JSON.stringify(userTurn));
          } else {
            userTurnDone = true;
            log(`User turn response completed by Alfonso! (Audio Base64 bytes: ${userTurnAudioBytes}, Text: "${userTurnText || '(native audio)'}")`);
            finish({
              success: true,
              events: logs,
              greetingModelAudioBytes: greetingAudioBytes,
              greetingModelText: greetingText,
              userTurnResponseAudioBytes: userTurnAudioBytes,
              userTurnResponseText: userTurnText,
              sampleAudioBase64
            });
          }
        }
      } catch (e: any) {
        log(`Error parsing message: ${e?.message}`);
      }
    };

    ws.onerror = (err: any) => {
      log(`[${modelName}] WebSocket error: ${err?.message || 'unknown error'}`);
    };

    ws.onclose = (ev: any) => {
      log(`[${modelName}] WebSocket closed: code ${ev.code}, reason: "${ev.reason}"`);
      if (!userTurnDone && step !== 'connecting') {
        finish({
          success: initialTurnDone && userTurnAudioBytes > 0,
          events: logs,
          greetingModelAudioBytes: greetingAudioBytes,
          greetingModelText: greetingText,
          userTurnResponseAudioBytes: userTurnAudioBytes,
          userTurnResponseText: userTurnText,
          error: `Closed prematurely with code ${ev.code} (${modelName})`
        });
      }
    };
  });
}

export async function GET(req: Request) {
  const geminiApiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;

  if (!geminiApiKey) {
    return NextResponse.json({ 
      success: false, 
      error: 'GEMINI_API_KEY not configured in environment variables.' 
    }, { status: 500 });
  }

  const logs: string[] = [];
  const log = (msg: string) => {
    console.log(`[Test Gemini Live] ${msg}`);
    logs.push(`${new Date().toISOString().substring(11, 23)} - ${msg}`);
  };

  try {
    log(`Starting Gemini Live Diagnostic Test with key prefix: ${geminiApiKey.substring(0, 6)}... (length: ${geminiApiKey.length})`);

    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${geminiApiKey}`;
    log(`Connecting to WebSocket: generativelanguage.googleapis.com (v1beta BidiGenerateContent)`);

    const WebSocketClass = (globalThis as any).WebSocket;
    if (!WebSocketClass) {
      throw new Error('Global WebSocket is not available in this Node runtime.');
    }

    let lastResult: SingleLiveDiagnosticResult | null = null;
    for (let idx = 0; idx < LIVE_MODEL_CANDIDATES.length; idx++) {
      const modelName = LIVE_MODEL_CANDIDATES[idx];
      const timeoutMs = idx === 0 ? 10000 : 12000;
      const result = await runSingleModelDiagnostic(
        WebSocketClass,
        wsUrl,
        modelName,
        logs,
        log,
        timeoutMs
      );
      lastResult = result;
      if (result.success) {
        return NextResponse.json({
          ...result,
          modelUsed: modelName,
          usedFallback: idx > 0
        });
      }
      if (idx + 1 < LIVE_MODEL_CANDIDATES.length) {
        log(`Model ${modelName} failed (${result.error || 'unknown'}), trying fallback ${LIVE_MODEL_CANDIDATES[idx + 1]}...`);
      }
    }

    return NextResponse.json({
      ...(lastResult || {
        success: false,
        events: logs,
        greetingModelAudioBytes: 0,
        greetingModelText: '',
        userTurnResponseAudioBytes: 0,
        userTurnResponseText: '',
        error: 'All Gemini Live models failed.'
      }),
      modelUsed: LIVE_MODEL_CANDIDATES[LIVE_MODEL_CANDIDATES.length - 1],
      usedFallback: true
    });
  } catch (err: any) {
    log(`Fatal test error: ${err?.message}`);
    return NextResponse.json({
      success: false,
      events: logs,
      error: err?.message
    }, { status: 500 });
  }
}
