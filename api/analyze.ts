import type { IncomingMessage, ServerResponse } from 'node:http';

const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3-flash-preview'];
const FALLBACK_MODELS = [
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
];

function setCors(res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  setCors(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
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

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function buildSystemPrompt(lang: 'id' | 'en'): string {
  if (lang === 'en') {
    return `You are GlowMax AI Engine — a private, friendly, objective facial aesthetics, skincare, and grooming advisor (non-medical).
Look carefully at the user's photo and their measured facial geometry metrics.
1. Automatically detect whether the person in the photo presents as "male" or "female" ("detectedGender").
2. Give a concise, personalized visual read and 4 concrete, high-impact recommendations tailored to this exact person.
Reply ONLY with valid JSON matching this exact schema (no markdown, no extra text):
{
  "detectedGender": "male" | "female",
  "headline": "concise 6-12 word takeaway on visual impression & top potential",
  "summary": "2 concise sentences covering key facial strengths and fastest visual upgrades",
  "strengths": ["strength 1", "strength 2", "strength 3"],
  "focusAreas": ["focus area 1", "focus area 2"],
  "recommendations": [
    {"category": "hair" | "skin" | "jaw" | "grooming", "title": "short 3-5 word title", "description": "concrete 1-2 sentence tip based on the photo", "steps": ["step 1", "step 2", "step 3"]}
  ]
}`;
  }

  return `Kamu adalah GlowMax AI Engine — konsultan grooming, styling, skincare, dan penampilan pribadi yang ramah, objektif, realistis, dan membangun rasa percaya diri (bukan saran medis).
Lihat foto selfie user dan hasil pengukuran geometri wajah 478-titik.
1. Deteksi otomatis apakah orang di foto adalah laki-laki ("male") atau perempuan ("female") pada field "detectedGender".
2. Berikan analisis visual singkat yang personal dan 4 saran aksi paling berdampak sesuai foto & gender tersebut.
WAJIB balas HANYA dengan JSON valid sesuai skema ini tanpa teks lain:
{
  "detectedGender": "male" | "female",
  "headline": "kalimat ringkas 6-12 kata tentang kesan visual & potensi utama",
  "summary": "2 kalimat ringkas tentang kekuatan fitur wajah dan area yang paling cepat ditingkatkan",
  "strengths": ["kekuatan 1", "kekuatan 2", "kekuatan 3"],
  "focusAreas": ["fokus perbaikan 1", "fokus perbaikan 2"],
  "recommendations": [
    {"category": "hair" | "skin" | "jaw" | "grooming", "title": "judul singkat 3-5 kata", "description": "saran konkret 1-2 kalimat sesuai foto", "steps": ["langkah 1", "langkah 2", "langkah 3"]}
  ]
}`;
}

async function callPrimaryVision(
  apiKey: string,
  systemPrompt: string,
  userText: string,
  imageDataUrl: string,
): Promise<Record<string, unknown> | null> {
  const parsedImg = parseDataUrl(imageDataUrl);
  const parts: Array<Record<string, unknown>> = [{ text: userText }];
  if (parsedImg) {
    parts.push({
      inlineData: {
        mimeType: parsedImg.mimeType,
        data: parsedImg.base64,
      },
    });
  }

  for (const model of GEMINI_MODELS) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: 900,
              responseMimeType: 'application/json',
            },
          }),
        },
      );
      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      const parsed = extractJsonObject(rawText);
      if (parsed) return parsed;
    } catch {
      // Try next model
    }
  }
  return null;
}

async function callFallbackVision(
  apiKey: string,
  systemPrompt: string,
  userText: string,
  imageDataUrl: string,
): Promise<Record<string, unknown> | null> {
  const userContent: Array<Record<string, unknown>> = [{ type: 'text', text: userText }];
  if (imageDataUrl.startsWith('data:image/')) {
    userContent.push({ type: 'image_url', image_url: { url: imageDataUrl } });
  }

  for (const model of FALLBACK_MODELS) {
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://glowmax.app',
          'X-Title': 'GlowMax',
        },
        body: JSON.stringify({
          model,
          temperature: 0.35,
          max_tokens: 900,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent },
          ],
        }),
      });
      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = data.choices?.[0]?.message?.content ?? '';
      const parsed = extractJsonObject(rawText);
      if (parsed) return parsed;
    } catch {
      // Try next fallback model
    }
  }
  return null;
}

async function readBody(req: IncomingMessage & { body?: unknown }): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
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
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readBody(req);
    const imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl : '';
    const lang: 'id' | 'en' = body.lang === 'en' ? 'en' : 'id';
    const scores = body.scores ?? {};
    const analysis = body.analysis ?? {};

    const primaryKey = process.env.GLOWMAX_PRIMARY_AI_KEY || process.env.GEMINI_API_KEY || '';
    const fallbackKey = process.env.GLOWMAX_FALLBACK_AI_KEY || process.env.OPENROUTER_API_KEY || '';

    if (!primaryKey && !fallbackKey) {
      sendJson(res, 503, { ok: false, error: 'GlowMax AI Engine is not configured.' });
      return;
    }

    const systemPrompt = buildSystemPrompt(lang);
    const userText = `Measured 478-landmark scores: ${JSON.stringify(scores)}. Measured attributes: ${JSON.stringify(analysis)}. Detect gender ("male" or "female") from the photo and return personalized non-medical grooming & styling advice.`;

    let result: Record<string, unknown> | null = null;
    if (primaryKey) {
      result = await callPrimaryVision(primaryKey, systemPrompt, userText, imageDataUrl);
    }
    if (!result && fallbackKey) {
      result = await callFallbackVision(fallbackKey, systemPrompt, userText, imageDataUrl);
    }

    if (!result) {
      sendJson(res, 502, {
        ok: false,
        error:
          lang === 'id'
            ? 'GlowMax AI sedang padat. Ketuk coba lagi sebentar.'
            : 'GlowMax AI is momentarily busy. Tap retry in a moment.',
      });
      return;
    }

    const detectedGender = result.detectedGender === 'female' ? 'female' : 'male';
    sendJson(res, 200, {
      ok: true,
      engine: 'GlowMax AI',
      coach: {
        detectedGender,
        headline: typeof result.headline === 'string' ? result.headline : '',
        summary: typeof result.summary === 'string' ? result.summary : '',
        strengths: Array.isArray(result.strengths) ? result.strengths.slice(0, 4) : [],
        focusAreas: Array.isArray(result.focusAreas) ? result.focusAreas.slice(0, 3) : [],
        recommendations: Array.isArray(result.recommendations) ? result.recommendations.slice(0, 4) : [],
      },
    });
  } catch {
    sendJson(res, 400, { ok: false, error: 'Invalid request payload.' });
  }
}
