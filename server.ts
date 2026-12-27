import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Dedicated module-scope Live API client configured for v1beta.
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Shared default client for Interactions API (text translation).
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated module-scope audio client for TTS (requires v1beta).
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const LANG_CODE_REGEX = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/;
const SOURCE_LANG_CODE_REGEX = /^(auto|[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?)$/;
const VOICE_NAME_REGEX = /^[a-zA-Z0-9_\- ]{1,64}$/;

type VoiceOption = {
  id: string;
  display_name: string;
  description?: string;
  gender?: string;
  language_code?: string;
  accent?: string;
};

let cachedVoices: { voices: VoiceOption[]; fetchedAt: number } | null = null;
const VOICES_CACHE_TTL_MS = 10 * 60 * 1000;

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    const msg = err.message;
    if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
      return 'Unable to authorize the Gemini API key. Check your key in Settings > Secrets.';
    }
    if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
      return 'Gemini API quota reached. Please wait a moment or check your billing tier in Settings > Secrets.';
    }
    return msg;
  }
  return 'Unexpected server error during translation.';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/translate-text', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
        });
        return;
      }

      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!rawText) {
        res.status(400).json({ error: 'Please enter text to translate.' });
        return;
      }
      const text = rawText.slice(0, 4000);

      const rawSource =
        typeof req.body?.sourceLanguageCode === 'string'
          ? req.body.sourceLanguageCode.trim()
          : 'auto';
      const sourceLang = SOURCE_LANG_CODE_REGEX.test(rawSource) ? rawSource : 'auto';

      const rawTarget =
        typeof req.body?.targetLanguageCode === 'string'
          ? req.body.targetLanguageCode.trim()
          : '';
      if (!LANG_CODE_REGEX.test(rawTarget)) {
        res.status(400).json({ error: `Invalid target language code: "${rawTarget}".` });
        return;
      }

      const glossary =
        typeof req.body?.glossary === 'string' ? req.body.glossary.trim().slice(0, 400) : '';

      const systemParts = [
        'You are a precise, natural translator.',
        sourceLang === 'auto'
          ? `Detect the source language and translate the user text into the language with BCP-47 code "${rawTarget}".`
          : `Translate the user text from language "${sourceLang}" into language "${rawTarget}".`,
        'Preserve tone, formatting, line breaks, names, and nuance. Do not explain or add commentary. Return JSON matching the schema with detectedLanguageCode (a concise BCP-47 code like "en", "es", "ja", "fr") and translatedText.',
      ];
      if (glossary) {
        systemParts.push(`Glossary (use these exact renderings when relevant): ${glossary}`);
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: text,
        system_instruction: systemParts.join(' '),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedLanguageCode: {
                type: 'string',
                description: 'Detected BCP-47 source language code, e.g. en, es, ja.',
              },
              translatedText: {
                type: 'string',
                description: 'Natural translation in the target language.',
              },
            },
            required: ['detectedLanguageCode', 'translatedText'],
          },
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Translation returned an empty response.' });
        return;
      }

      let parsed: { detectedLanguageCode?: unknown; translatedText?: unknown };
      try {
        parsed = JSON.parse(rawOutput);
      } catch {
        res.json({
          detectedLanguageCode: sourceLang,
          translatedText: rawOutput.slice(0, 4000),
        });
        return;
      }

      const translatedText =
        typeof parsed.translatedText === 'string' ? parsed.translatedText.trim().slice(0, 4000) : '';
      if (!translatedText) {
        res.status(502).json({ error: 'Translation returned an empty response.' });
        return;
      }

      const rawDetected =
        typeof parsed.detectedLanguageCode === 'string'
          ? parsed.detectedLanguageCode.trim()
          : '';
      const detectedLanguageCode = SOURCE_LANG_CODE_REGEX.test(rawDetected)
        ? rawDetected
        : sourceLang;

      res.json({ detectedLanguageCode, translatedText });
    } catch (err) {
      res.status(500).json({ error: formatErrorMessage(err) });
    }
  });

  app.post('/api/tts', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
        });
        return;
      }

      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!rawText) {
        res.status(400).json({ error: 'No text provided to read aloud.' });
        return;
      }
      const text = rawText.slice(0, 4000);

      const rawLang =
        typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim() : '';
      const validLang = rawLang && rawLang !== 'auto' && LANG_CODE_REGEX.test(rawLang) ? rawLang : '';

      const rawVoice =
        typeof req.body?.voiceName === 'string' ? req.body.voiceName.trim() : '';
      const voice =
        rawVoice && rawVoice !== 'mirror' && VOICE_NAME_REGEX.test(rawVoice) ? rawVoice : 'Kore';

      const speechEntry: { voice: string; language?: string } = { voice };
      if (validLang) {
        speechEntry.language = validLang;
      }

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Natural, clear, conversational pronunciation',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [speechEntry],
        },
        store: false,
      });

      const outAudio = interaction.output_audio;
      if (!outAudio?.data) {
        res.status(502).json({ error: 'Speech synthesis returned no audio.' });
        return;
      }

      res.json({
        audio: outAudio.data,
        mimeType: outAudio.mime_type || 'audio/wav',
      });
    } catch (err) {
      res.status(500).json({ error: formatErrorMessage(err) });
    }
  });

  const ALLOWED_AUDIO_MIME_TYPES = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/ogg',
    'audio/wav',
    'audio/x-wav',
    'audio/mp3',
    'audio/mpeg',
    'audio/aac',
    'audio/m4a',
    'audio/x-m4a',
    'audio/flac',
  ]);

  app.post('/api/transcribe', express.json({ limit: '12mb' }), async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
        });
        return;
      }

      const rawAudio = typeof req.body?.audio === 'string' ? req.body.audio.trim() : '';
      if (!rawAudio) {
        res.status(400).json({ error: 'No audio recording was provided.' });
        return;
      }
      if (rawAudio.length > 10_000_000) {
        res.status(413).json({ error: 'Recording is too long. Please keep clips under 60 seconds.' });
        return;
      }

      const rawMime =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
      const normalizedMime = rawMime === 'audio/m4a' || rawMime === 'audio/x-m4a' ? 'audio/mp4' : rawMime;
      const mimeType = ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime) ? normalizedMime : 'audio/webm';

      const rawLang =
        typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim() : '';
      const validLang = rawLang && rawLang !== 'auto' && LANG_CODE_REGEX.test(rawLang) ? rawLang : '';

      const instruction = validLang
        ? `Transcribe this spoken audio verbatim. Expected language code: ${validLang}. Return only the transcribed words with natural punctuation and no extra commentary.`
        : 'Transcribe this spoken audio verbatim in the language spoken. Return only the transcribed words with natural punctuation and no extra commentary.';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: rawAudio,
            mime_type: mimeType,
          },
          {
            type: 'text',
            text: instruction,
          },
        ],
        store: false,
      });

      const text = interaction.output_text?.trim() || '';
      res.json({ text });
    } catch (err) {
      res.status(500).json({ error: formatErrorMessage(err) });
    }
  });

  app.get('/api/voices', async (_req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      if (cachedVoices && Date.now() - cachedVoices.fetchedAt < VOICES_CACHE_TTL_MS) {
        res.json({ voices: cachedVoices.voices });
        return;
      }

      const response = await liveAi.voices.list({
        type: ['prebuilt'],
        page_size: 100,
      });

      const voices: VoiceOption[] = (response.voices ?? [])
        .filter((v) => Boolean(v.id))
        .map((v) => ({
          id: String(v.id),
          display_name: String(v.display_name || v.id),
          description: v.description ? String(v.description) : undefined,
          gender: v.gender ? String(v.gender) : undefined,
          language_code: v.language_code ? String(v.language_code) : undefined,
          accent: v.accent ? String(v.accent) : undefined,
        }));

      cachedVoices = { voices, fetchedAt: Date.now() };
      res.json({ voices });
    } catch (err) {
      res.status(500).json({ error: formatErrorMessage(err) });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const transcribeWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname === '/ws/live-translate') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else if (url.pathname === '/ws/transcribe') {
      transcribeWss.handleUpgrade(request, socket, head, (ws) => {
        transcribeWss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (clientWs) => {
    let activeSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let sessionPromise: Promise<Awaited<ReturnType<typeof liveAi.live.connect>>> | null = null;
    let isClosing = false;
    let connectionGeneration = 0;

    const closeGeminiSession = () => {
      connectionGeneration += 1;
      const sessionToClose = activeSession;
      activeSession = null;
      sessionPromise = null;
      if (sessionToClose) {
        try {
          sessionToClose.close();
        } catch {
          // Session may already be closed.
        }
      }
    };

    clientWs.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        sendJson(clientWs, { type: 'error', message: 'Invalid JSON payload.' });
        return;
      }

      const type = msg.type;

      if (type === 'start') {
        if (!process.env.GEMINI_API_KEY) {
          sendJson(clientWs, {
            type: 'error',
            message: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
          });
          return;
        }

        const rawTarget = typeof msg.targetLanguageCode === 'string' ? msg.targetLanguageCode.trim() : '';
        if (!LANG_CODE_REGEX.test(rawTarget)) {
          sendJson(clientWs, {
            type: 'error',
            message: `Invalid target language code: "${rawTarget}".`,
          });
          return;
        }

        const echoTargetLanguage = Boolean(msg.echoTargetLanguage);
        const rawVoice = typeof msg.voiceName === 'string' ? msg.voiceName.trim() : 'mirror';
        const usePresetVoice = rawVoice && rawVoice !== 'mirror' && VOICE_NAME_REGEX.test(rawVoice);
        const rawGlossary = typeof msg.glossary === 'string' ? msg.glossary.trim().slice(0, 400) : '';

        closeGeminiSession();
        const myGeneration = connectionGeneration;

        const config: Record<string, unknown> = {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode: rawTarget,
            echoTargetLanguage,
          },
        };

        if (usePresetVoice) {
          config.speechConfig = {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: rawVoice } },
          };
        }

        if (rawGlossary) {
          config.systemInstruction = `Translation glossary terms (use these exact renderings when relevant): ${rawGlossary}`;
        }

        sendJson(clientWs, { type: 'connecting' });

        try {
          const connecting = liveAi.live.connect({
            model: 'gemini-4-live-translate',
            config,
            callbacks: {
              onopen: () => {
                if (myGeneration !== connectionGeneration || isClosing) return;
                sendJson(clientWs, { type: 'ready' });
              },
              onmessage: (message: LiveServerMessage) => {
                if (myGeneration !== connectionGeneration || isClosing) return;
                const content = message.serverContent;
                if (content?.inputTranscription?.text) {
                  sendJson(clientWs, {
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  });
                }
                if (content?.outputTranscription?.text) {
                  sendJson(clientWs, {
                    type: 'outputTranscript',
                    text: content.outputTranscription.text,
                  });
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson(clientWs, {
                      type: 'audio',
                      data: part.inlineData.data,
                    });
                  }
                }
                if (content?.interrupted) {
                  sendJson(clientWs, { type: 'interrupted' });
                }
                if (content?.turnComplete) {
                  sendJson(clientWs, { type: 'turnComplete' });
                }
              },
              onerror: (err: ErrorEvent) => {
                if (myGeneration !== connectionGeneration || isClosing) return;
                sendJson(clientWs, {
                  type: 'error',
                  message: err?.message || 'Live translation stream error.',
                });
              },
              onclose: (event: CloseEvent) => {
                if (myGeneration !== connectionGeneration || isClosing) return;
                activeSession = null;
                sessionPromise = null;
                sendJson(clientWs, {
                  type: 'closed',
                  code: event?.code,
                  reason: event?.reason || '',
                });
              },
            },
          });

          sessionPromise = connecting;
          const resolvedSession = await connecting;
          if (myGeneration !== connectionGeneration || isClosing) {
            try {
              resolvedSession.close();
            } catch {
              // Ignore close errors for superseded session.
            }
            return;
          }
          activeSession = resolvedSession;
        } catch (err) {
          if (myGeneration !== connectionGeneration || isClosing) return;
          activeSession = null;
          sessionPromise = null;
          sendJson(clientWs, {
            type: 'error',
            message: formatErrorMessage(err),
          });
        }
        return;
      }

      if (type === 'audio') {
        if (typeof msg.data !== 'string' || !msg.data) return;
        const audioData = msg.data;
        if (activeSession) {
          try {
            activeSession.sendRealtimeInput({
              audio: { data: audioData, mimeType: 'audio/pcm;rate=16000' },
            });
          } catch (err) {
            sendJson(clientWs, { type: 'error', message: formatErrorMessage(err) });
          }
        } else if (sessionPromise) {
          const myGeneration = connectionGeneration;
          sessionPromise
            .then((sess) => {
              if (myGeneration !== connectionGeneration || isClosing) return;
              sess.sendRealtimeInput({
                audio: { data: audioData, mimeType: 'audio/pcm;rate=16000' },
              });
            })
            .catch(() => {
              // Connection error already reported in start handler.
            });
        }
        return;
      }

      if (type === 'stop') {
        closeGeminiSession();
        sendJson(clientWs, { type: 'closed', code: 1000, reason: 'Stopped by user' });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      closeGeminiSession();
    });

    clientWs.on('error', () => {
      isClosing = true;
      closeGeminiSession();
    });
  });

  transcribeWss.on('connection', (clientWs) => {
    let activeSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let sessionPromise: Promise<Awaited<ReturnType<typeof liveAi.live.connect>>> | null = null;
    let isClosing = false;
    let connectionGeneration = 0;

    const closeTranscribeSession = () => {
      connectionGeneration += 1;
      const sessionToClose = activeSession;
      activeSession = null;
      sessionPromise = null;
      if (sessionToClose) {
        try {
          sessionToClose.close();
        } catch {
          // Session may already be closed.
        }
      }
    };

    clientWs.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        sendJson(clientWs, { type: 'error', message: 'Invalid JSON payload.' });
        return;
      }

      const type = msg.type;

      if (type === 'start') {
        if (!process.env.GEMINI_API_KEY) {
          sendJson(clientWs, {
            type: 'error',
            message: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
          });
          return;
        }

        const rawLang = typeof msg.languageCode === 'string' ? msg.languageCode.trim() : '';
        const languageCodes =
          rawLang && rawLang !== 'auto' && LANG_CODE_REGEX.test(rawLang) ? [rawLang] : [];

        closeTranscribeSession();
        const myGeneration = connectionGeneration;

        sendJson(clientWs, { type: 'connecting' });

        try {
          const connecting = liveAi.live.connect({
            model: 'gemini-3.5-transcribe-live',
            config: {
              responseModalities: [Modality.TEXT],
              inputAudioTranscription: {
                languageCodes,
              },
            },
            callbacks: {
              onopen: () => {
                if (myGeneration !== connectionGeneration || isClosing) return;
                sendJson(clientWs, { type: 'ready' });
              },
              onmessage: (message: LiveServerMessage) => {
                if (myGeneration !== connectionGeneration || isClosing) return;
                const content = message.serverContent;
                if (content?.interimInputTranscription?.text) {
                  sendJson(clientWs, {
                    type: 'interimTranscript',
                    text: content.interimInputTranscription.text,
                  });
                }
                if (content?.inputTranscription?.text) {
                  sendJson(clientWs, {
                    type: 'transcript',
                    text: content.inputTranscription.text,
                  });
                }
              },
              onerror: (err: ErrorEvent) => {
                if (myGeneration !== connectionGeneration || isClosing) return;
                sendJson(clientWs, {
                  type: 'error',
                  message: err?.message || 'Live transcription stream error.',
                });
              },
              onclose: (event: CloseEvent) => {
                if (myGeneration !== connectionGeneration || isClosing) return;
                activeSession = null;
                sessionPromise = null;
                sendJson(clientWs, {
                  type: 'closed',
                  code: event?.code,
                  reason: event?.reason || '',
                });
              },
            },
          });

          sessionPromise = connecting;
          const resolvedSession = await connecting;
          if (myGeneration !== connectionGeneration || isClosing) {
            try {
              resolvedSession.close();
            } catch {
              // Ignore close errors for superseded session.
            }
            return;
          }
          activeSession = resolvedSession;
        } catch (err) {
          if (myGeneration !== connectionGeneration || isClosing) return;
          activeSession = null;
          sessionPromise = null;
          sendJson(clientWs, {
            type: 'error',
            message: formatErrorMessage(err),
          });
        }
        return;
      }

      if (type === 'audio') {
        if (typeof msg.data !== 'string' || !msg.data) return;
        const audioData = msg.data;
        if (activeSession) {
          try {
            activeSession.sendRealtimeInput({
              audio: { data: audioData, mimeType: 'audio/pcm;rate=16000' },
            });
          } catch (err) {
            sendJson(clientWs, { type: 'error', message: formatErrorMessage(err) });
          }
        } else if (sessionPromise) {
          const myGeneration = connectionGeneration;
          sessionPromise
            .then((sess) => {
              if (myGeneration !== connectionGeneration || isClosing) return;
              sess.sendRealtimeInput({
                audio: { data: audioData, mimeType: 'audio/pcm;rate=16000' },
              });
            })
            .catch(() => {
              // Error already reported in start handler.
            });
        }
        return;
      }

      if (type === 'stop') {
        closeTranscribeSession();
        sendJson(clientWs, { type: 'closed', code: 1000, reason: 'Stopped by user' });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      closeTranscribeSession();
    });

    clientWs.on('error', () => {
      isClosing = true;
      closeTranscribeSession();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Parla server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
