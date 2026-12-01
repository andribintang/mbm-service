import { Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import { authenticate } from '../auth';

const r = Router();

const PLATE_RE = /\b([A-Z]{1,2})\s?(\d{1,4})\s?([A-Z]{0,3})\b/;

/**
 * POST /api/scan-plate — OCR plat nomor via Gemini Vision.
 * GEMINI_API_KEY hanya dibaca di server. Jika tidak ada → 503 (UI meminta input manual).
 */
r.post('/scan-plate', authenticate, async (req, res) => {
  const raw = String(req.body?.imageBase64 || '');
  if (!raw) return res.status(400).json({ error: 'Image data (imageBase64) is required.' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'Fitur Scan Plat AI belum dikonfigurasi (GEMINI_API_KEY kosong). Silakan input No. Polisi secara manual.',
      plateNumber: null,
      confidence: 0,
    });
  }

  const m = raw.match(/^data:(image\/[a-zA-Z+.-]+);base64,(.*)$/s);
  const mimeType = m ? m[1] : 'image/jpeg';
  const data = m ? m[2] : raw;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data } },
            {
              text:
                'Baca plat nomor kendaraan Indonesia pada foto ini. Balas HANYA JSON: ' +
                '{"plateNumber": "B 1234 ABC", "confidence": 0.0-1.0}. ' +
                'Format plateNumber: kode wilayah, spasi, angka, spasi, huruf seri. ' +
                'Jika tidak terbaca, isi plateNumber dengan null dan confidence 0. Jangan menebak.',
            },
          ],
        },
      ],
      config: { responseMimeType: 'application/json', temperature: 0 },
    });
    const text = (result.text || '').trim();
    let plateNumber: string | null = null;
    let confidence = 0;
    try {
      const j = JSON.parse(text.replace(/^```(json)?|```$/g, ''));
      plateNumber = j.plateNumber ? String(j.plateNumber).toUpperCase().trim() : null;
      confidence = Number(j.confidence) || 0;
    } catch {
      const mm = text.toUpperCase().match(PLATE_RE);
      if (mm) {
        plateNumber = [mm[1], mm[2], mm[3]].filter(Boolean).join(' ');
        confidence = 0.5;
      }
    }
    if (plateNumber) {
      const mm = plateNumber.replace(/[^A-Z0-9 ]/g, '').match(PLATE_RE);
      plateNumber = mm ? [mm[1], mm[2], mm[3]].filter(Boolean).join(' ') : plateNumber;
    }
    res.json({ plateNumber, confidence, rawText: text });
  } catch (e: any) {
    console.error('[scan-plate]', e?.message || e);
    res.status(502).json({ error: 'Gagal memproses gambar dengan AI. Silakan input manual.', plateNumber: null, confidence: 0 });
  }
});

export default r;
