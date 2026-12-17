import fs from 'node:fs';
import path from 'node:path';

const LEGACY_CUTOFF_ISO = '2026-12-10T06:50:00.000Z';
const GRACE_DAYS = 3;

function loadEnvLocal(rootDir) {
  const envPath = path.join(rootDir, '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error(`.env.local not found at ${envPath}`);
  }
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function supabaseRest(baseUrl, serviceKey, restPath, init = {}) {
  const res = await fetch(`${baseUrl}/rest/v1/${restPath}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      'User-Agent': 'academicprep-server/1.0',
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) {
    throw new Error(`Supabase REST ${res.status}: ${typeof json === 'string' ? json : JSON.stringify(json)}`);
  }
  return json;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const rootDir = process.cwd();
  loadEnvLocal(rootDir);

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  }

  const nowIso = new Date().toISOString();
  const query = [
    'select=id,phone_number,full_name,has_full_access,access_type,access_expires_at',
    'access_expires_at=not.is.null',
    `access_expires_at=gte.${encodeURIComponent(LEGACY_CUTOFF_ISO)}`,
    `access_expires_at=lte.${encodeURIComponent(nowIso)}`,
    'order=access_expires_at.asc',
    'limit=1000',
  ].join('&');

  const rows = await supabaseRest(supabaseUrl, serviceKey, `students?${query}`);
  const expiredRows = Array.isArray(rows) ? rows : [];

  console.log(`Mode: ${apply ? 'APPLY' : 'DRY-RUN'}`);
  console.log(`Found ${expiredRows.length} expired student(s) eligible for retroactive ${GRACE_DAYS}-day grace.`);

  if (expiredRows.length === 0) {
    return;
  }

  const activationMs = Date.now() - 1000;
  const activationIso = new Date(activationMs).toISOString();
  const graceEndsIso = new Date(activationMs + GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString();

  for (const r of expiredRows) {
    console.log(
      ` - ${r.phone_number} | ${r.full_name} | old_exp=${r.access_expires_at} -> grace_ends=${graceEndsIso}`
    );
  }

  if (!apply) {
    console.log('\nDry-run only. Re-run with --apply to activate grace access in Supabase.');
    return;
  }

  let updatedCount = 0;
  for (const r of expiredRows) {
    const updated = await supabaseRest(
      supabaseUrl,
      serviceKey,
      `students?id=eq.${encodeURIComponent(r.id)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          has_full_access: true,
          access_type: 'Grace Period',
          access_expires_at: activationIso,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    if (Array.isArray(updated) && updated.length === 1) {
      updatedCount += 1;
    }
  }

  console.log(`\nSuccessfully activated ${GRACE_DAYS}-day grace period (GH₵ 25 renewal timer) for ${updatedCount} student(s).`);
}

main().catch((err) => {
  console.error('Error:', err.message || err);
  process.exit(1);
});
