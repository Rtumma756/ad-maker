/* GET /api/config — public Supabase config for the browser client.
   Returns { configured, url, key } where url/key are the publishable
   values (public by design — the same values ship inside the
   accounting app's client bundle for every visitor). No secrets here:
   the publishable key only works together with the RLS policies in
   supabase/admaker-schema.sql, and there is no service_role key
   anywhere in this project. When the env vars are missing the app
   keeps working on browser storage only. */
const { guard } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'GET') { res.status(405).json({ error: 'method_not_allowed' }); return; }
  if (!guard(req, res)) return;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  if (!url.startsWith('http') || !key) { res.status(200).json({ configured: false }); return; }
  res.status(200).json({ configured: true, url, key });
};
