import { mkdir, writeFile } from 'node:fs/promises';
const dir = new URL('./', import.meta.url);
await mkdir(dir, { recursive: true });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const cfg = await fetch(`${url}/rest/v1/upstox_config?id=eq.1&select=access_token`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
if (!cfg.ok) throw new Error(`Configuration read failed: ${cfg.status}`);
const token = (await cfg.json())[0]?.access_token;
if (!token) throw new Error('No broker token');
const instruments = [
  { name: 'NIFTY', key: 'NSE_FO|58875', expiry: '2026-12-29', lot: 65, tick: 0.1 },
  { name: 'NATURALGAS', key: 'MCX_FO|578249', expiry: '2026-12-28', lot: 1250, tick: 0.1 },
];
for (const instrument of instruments) {
  const candles = new Map();
  for (let start = Date.parse('2026-10-01'); start <= Date.parse('2026-12-18'); start += 27 * 86400000) {
    const end = Math.min(start + 26 * 86400000, Date.parse('2026-12-18'));
    const from = new Date(start).toISOString().slice(0, 10), to = new Date(end).toISOString().slice(0, 10);
    const res = await fetch(`https://api.upstox.com/v3/historical-candle/${encodeURIComponent(instrument.key)}/minutes/1/${to}/${from}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`${instrument.name}: HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.data?.candles)) throw new Error('Missing candle array');
    for (const c of data.data.candles) candles.set(c[0], c);
    console.log(instrument.name, from, to, data.data.candles.length);
    await new Promise(r => setTimeout(r, 600));
  }
  const rows = [...candles.values()].sort((a,b) => Date.parse(a[0]) - Date.parse(b[0]));
  await writeFile(new URL(`${instrument.name}.json`, dir), JSON.stringify({ instrument, fetchedAt: new Date().toISOString(), candles: rows }));
  console.log(instrument.name, 'saved', rows.length);
}
