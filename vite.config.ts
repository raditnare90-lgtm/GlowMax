import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';

const FREE_VISION_MODELS = [
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
];

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      // Cap body at 6MB to prevent memory abuse on huge raw uploads
      if (total > 6 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function openRouterProxyPlugin(serverApiKey: string): Plugin {
  const attachMiddleware = (middlewares: {
    use: (path: string, fn: (req: IncomingMessage, res: ServerResponse) => void) => void;
  }) => {
    middlewares.use('/api/health', (_req, res) => {
      sendJson(res, 200, { ok: true, hasServerKey: Boolean(serverApiKey) });
    });

    middlewares.use('/api/ai-coach', async (req, res) => {
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
      }

      try {
        const body = await readJsonBody(req);
        const customKey = typeof body.customApiKey === 'string' ? body.customApiKey.trim() : '';
        const apiKey = customKey || serverApiKey;
        if (!apiKey) {
          sendJson(res, 400, { error: 'API key belum dikonfigurasi.' });
          return;
        }

        const imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl : '';
        const gender = body.gender === 'female' ? 'female' : 'male';
        const lang = body.lang === 'en' ? 'en' : 'id';
        const scores = body.scores ?? {};
        const analysis = body.analysis ?? {};

        const systemPrompt =
          lang === 'id'
            ? `Kamu adalah GlowMax AI Coach — konsultan grooming, styling, skincare, dan penampilan yang ramah, objektif, realistis, dan membangun rasa percaya diri (bukan saran medis).
Tugasmu: lihat foto selfie user beserta hasil pengukuran geometri wajah 478-titik MediaPipe, lalu berikan analisis visual singkat yang personal dan 4 saran aksi paling berdampak.
WAJIB balas HANYA dengan JSON valid sesuai skema ini tanpa teks lain:
{
  "headline": "kalimat ringkas 6-12 kata tentang kesan visual & potensi utama",
  "summary": "2 kalimat ringkas tentang kekuatan fitur wajah dan area yang paling cepat ditingkatkan",
  "strengths": ["kekuatan 1", "kekuatan 2", "kekuatan 3"],
  "focusAreas": ["fokus perbaikan 1", "fokus perbaikan 2"],
  "recommendations": [
    {"category": "hair" | "skin" | "jaw" | "grooming", "title": "judul singkat 3-5 kata", "description": "saran konkret 1-2 kalimat sesuai foto", "steps": ["langkah 1", "langkah 2", "langkah 3"]}
  ]
}`
            : `You are GlowMax AI Coach — a friendly, objective, confidence-building grooming, hairstyle, and skincare advisor (non-medical).
Look at the user's selfie and their 478-point MediaPipe facial geometry metrics, then give a concise personalized visual read and 4 high-impact recommendations.
Reply ONLY with valid JSON matching this schema:
{
  "headline": "concise 6-12 word takeaway on visual impression & potential",
  "summary": "2 concise sentences covering key facial strengths and fastest visual upgrades",
  "strengths": ["strength 1", "strength 2", "strength 3"],
  "focusAreas": ["focus area 1", "focus area 2"],
  "recommendations": [
    {"category": "hair" | "skin" | "jaw" | "grooming", "title": "short 3-5 word title", "description": "concrete 1-2 sentence tip based on the photo", "steps": ["step 1", "step 2", "step 3"]}
  ]
}`;

        const userText = `Profile: ${gender}. Measured 478-landmark scores: ${JSON.stringify(scores)}. Measured attributes: ${JSON.stringify(analysis)}. Give honest, practical grooming/styling/skincare guidance matching this exact person's photo.`;

        const userContent: Array<Record<string, unknown>> = [{ type: 'text', text: userText }];
        if (imageDataUrl.startsWith('data:image/')) {
          userContent.push({ type: 'image_url', image_url: { url: imageDataUrl } });
        }

        const preferredModel =
          typeof body.model === 'string' && body.model.trim() ? [body.model.trim()] : [];
        const modelsToTry = [...new Set([...preferredModel, ...FREE_VISION_MODELS])];

        const errors: string[] = [];
        for (const model of modelsToTry) {
          try {
            const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
                'HTTP-Referer': 'http://localhost:5173',
                'X-Title': 'GlowMax',
              },
              body: JSON.stringify({
                model,
                temperature: 0.4,
                max_tokens: 900,
                messages: [
                  { role: 'system', content: systemPrompt },
                  { role: 'user', content: userContent },
                ],
              }),
            });

            const data = (await upstream.json()) as {
              choices?: Array<{ message?: { content?: string } }>;
              error?: { message?: string };
            };

            if (!upstream.ok) {
              errors.push(`${model}: HTTP ${upstream.status} ${data.error?.message ?? ''}`.trim());
              continue;
            }

            const rawText = data.choices?.[0]?.message?.content ?? '';
            const parsed = extractJsonObject(rawText);
            if (!parsed) {
              errors.push(`${model}: invalid JSON output`);
              continue;
            }

            sendJson(res, 200, { ok: true, model, coach: parsed });
            return;
          } catch (err) {
            errors.push(`${model}: ${err instanceof Error ? err.message : 'network error'}`);
          }
        }

        sendJson(res, 502, {
          ok: false,
          error: 'Semua model vision gratis sedang sibuk / rate-limit. Coba lagi sebentar.',
          details: errors,
        });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Bad request' });
      }
    });
  };

  return {
    name: 'glowmax-openrouter-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const serverApiKey = env.OPENROUTER_API_KEY || '';
  return {
    base: './',
    plugins: [react(), openRouterProxyPlugin(serverApiKey)],
    server: {
      port: 5173,
      strictPort: false,
    },
  };
});
