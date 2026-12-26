/* Visit counter for saano-io.pages.dev. It adds one to a daily total and keeps nothing about the visitor:
   no name, no IP address, no visitor number, no cookie. What it counts is listed on /privacy/. */
const KEEP_TOTALS_DAYS = 365, KEEP_TRIAL_DAYS = 90;
const STEPS = new Set(['half-read', 'end-read', 'prices-seen', 'sample', 'code-box', 'own-file',
  'result-sample', 'result-own', 'error-sample', 'error-own', 'trial-ended', 'saved', 'list-kept', 'video-play', 'tour-play',
  /* the answer picked under "What is going wrong?", and the sector opened under "For you" */
  ...['calls', 'sunset', 'power', 'pay', 'otp', 'claims', 'water', 'app', 'bus', 'other'].map(x => 'need-' + x),
  ...['op', 'ven', 'bank', 'ins', 'util', 'gov', 'move', 'inv', 'start'].map(x => 'for-' + x)]);
const CLICKS = new Set(['whatsapp', 'email', 'call', 'prices', 'github', 'github-star', 'linkedin', 'linkedin-follow', 'youtube', 'youtube-channel', 'youtube-subscribe', 'download']);
const BOT = /bot|crawl|spider|slurp|preview|fetch|scan|monitor|headless|lighthouse|python|curl|wget|externalhit|whatsapp\/|gptbot|claude|perplexity/i;
const SITES = [[/(^|\.)linkedin\.|^lnkd\.in$|linkedin/, 'LinkedIn'], [/(^|\.)youtube\.|^youtu\.be$/, 'YouTube'],
  [/(^|\.)google\.|googlequicksearch/, 'Google'], [/(^|\.)bing\.com$/, 'Bing'], [/duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)github\.com$/, 'GitHub'], [/fkamanzi\.github\.io$/, 'Old address'], [/^saano-io\.github\.io$/, 'SAANO on GitHub Pages'], [/telecomhall\.net$/, 'telecomHall'],
  [/chatgpt\.com$|openai\.com$/, 'ChatGPT'], [/perplexity\.ai$/, 'Perplexity'], [/claude\.ai$/, 'Claude'],
  [/copilot\.microsoft\.com$/, 'Copilot'], [/whatsapp/, 'WhatsApp'], [/facebook\.com$|fb\.com$/, 'Facebook'],
  [/^t\.co$|(^|\.)x\.com$|twitter\.com$/, 'X'], [/devpost\.com$/, 'Devpost'], [/mail\.|gmail|outlook/, 'Mail']];
const known = new Set();
const back = days => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);

function source(s) {
  s = String(s || '').toLowerCase();
  if (s === '' || s === 'direct') return 'Direct';
  if (s === 'inside') return 'Inside the site';
  if (s === 'trial-link') return 'Trial link';
  if (!/^[a-z0-9.-]{3,60}$/.test(s)) return 'Other';
  for (const [re, name] of SITES) if (re.test(s)) return name;
  return s.replace(/^www\./, '');
}
function device(ua) {
  if (/ipad|tablet|android(?!.*mobile)/i.test(ua)) return 'tablet';
  return /mobi|iphone|android/i.test(ua) ? 'phone' : 'computer';
}
async function isPage(p, context) {
  if (p === '/not-found') return true;
  if (!/^\/[A-Za-z0-9_./-]{0,90}$/.test(p) || p.startsWith('/t/')) return false;
  if (known.has(p)) return true;
  const r = await context.env.ASSETS.fetch(new Request(new URL(p, context.request.url), { method: 'HEAD' }));
  if (r.status !== 200 || !/text\/html/.test(r.headers.get('content-type') || '')) return false;
  known.add(p);
  return true;
}

export async function onRequestPost(context) {
  const { request, env } = context, h = request.headers, done = () => new Response(null, { status: 204 });
  try {
    if (h.get('sec-gpc') === '1' || h.get('dnt') === '1') return done();
    if (h.get('origin') !== new URL(request.url).origin) return done();
    const text = await request.text();
    if (text.length > 400) return done();
    const e = JSON.parse(text), p = String(e.p || '');
    if (!(await isPage(p, context))) return done();
    const ua = h.get('user-agent') || '', now = new Date().toISOString(), day = now.slice(0, 10);
    const who = e.own === 1 ? 'own' : (e.auto === 1 || !ua || BOT.test(ua)) ? 'bot' : 'visitor';
    const add = (d, kind, page, what, src) => env.VISITS.prepare(
      'INSERT INTO tally(day,kind,page,what,src,who,n) VALUES(?1,?2,?3,?4,?5,?6,1) ON CONFLICT DO UPDATE SET n=n+1')
      .bind(d, kind, page, what, src, who);
    const jobs = [];
    if (e.k === 'open') {
      let tag = /^[a-z0-9-]{1,24}$/.test(e.v || '') ? e.v : '';
      if (p === '/not-found') tag = /^\/[a-z0-9-]{1,24}\/?$/.test(e.v || '') ? e.v : '';
      const src = source(e.s), cc = (request.cf && request.cf.country) || '';
      jobs.push(add(day, 'open', p, tag, src));
      if (src !== 'Inside the site') jobs.push(add(day, 'device', '', device(ua), ''),
        add(day.slice(0, 7), 'country', '', /^[A-Z]{2}$/.test(cc) ? cc : '??', ''));
      jobs.push(env.VISITS.prepare('DELETE FROM tally WHERE day < ?1').bind(back(KEEP_TOTALS_DAYS)),
        env.VISITS.prepare('DELETE FROM trial WHERE day < ?1').bind(back(KEEP_TRIAL_DAYS)));
    } else if (e.k === 'step' && (STEPS.has(e.w) || /^script-error-\d{1,6}$/.test(e.w || ''))) {
      jobs.push(add(day, 'step', p, e.w, ''));
    } else if (e.k === 'click' && CLICKS.has(e.w)) {
      jobs.push(add(day, 'click', p, e.w, ''));
    } else if (e.k === 'trial' && who === 'visitor' && /^[A-Za-z0-9]{4,12}$/.test(e.c || '') && (e.w === 'result' || e.w === 'error')) {
      jobs.push(env.VISITS.prepare('INSERT INTO trial(day,hour,code,tool,outcome,n) SELECT ?1,?2,code,?4,?5,1 FROM trial_codes WHERE code=?3 ON CONFLICT DO UPDATE SET n=n+1')
        .bind(day, Number(now.slice(11, 13)), e.c, p, e.w));
    }
    if (jobs.length) await env.VISITS.batch(jobs);
  } catch (err) { /* a failed count never affects the page */ }
  return done();
}
