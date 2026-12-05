// GET /api/snapshot — daily snapshot writer, called by Vercel Cron
// (see vercel.json: 00:15 UTC every day). When CRON_SECRET is set, the
// caller must send it as "Authorization: Bearer <secret>"; Vercel Cron
// adds that header automatically. The handler reuses the public
// /api/recap response and stores a small summary in KV, only if the day
// has no snapshot yet.
'use strict';

const { kvConfig, putSnapshotIfMissing, summarize } = require('../lib/snapshot');

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET || '';
  if (secret && req.headers.authorization !== 'Bearer ' + secret) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!kvConfig()) {
    return res.status(200).json({ ok: false, reason: 'KV is not configured; snapshot skipped' });
  }
  try {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const r = await fetch(proto + '://' + req.headers.host + '/api/recap', { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return res.status(502).json({ ok: false, reason: 'recap fetch failed: HTTP ' + r.status });
    const data = await r.json();
    const snap = summarize(data);
    const stored = await putSnapshotIfMissing(new Date(), snap);
    return res.status(200).json({ ok: true, date: snap.date, stored });
  } catch (err) {
    return res.status(500).json({ ok: false, reason: String(err.message || err) });
  }
};
