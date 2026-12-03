// Muat .env dan TIMPA variabel yang sudah ada di environment proses.
// Tanpa override, nilai kosong yang terbawa PM2 (mis. GEMINI_API_KEY="") akan menutupi isi .env.
import dotenv from 'dotenv';
dotenv.config({ override: true, quiet: true } as any);
