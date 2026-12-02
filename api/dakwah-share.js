import fs from 'node:fs';
import path from 'node:path';

const SITE_ORIGIN = 'https://masjidsabilurrohman.or.id';
const DEFAULT_IMAGE = `${SITE_ORIGIN}/images/mosque-hero.webp`;
const DEFAULT_TITLE = 'Dakwah & Artikel — Masjid Sabilurrohman Kauman Wiradesa';
const DEFAULT_DESC = 'Portal dakwah, khutbah Jumat, dan kajian keislaman Masjid Sabilurrohman Kauman Wiradesa.';

function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function extractFirstParagraph(content) {
  if (!content) return DEFAULT_DESC;
  const plain = String(content)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return DEFAULT_DESC;
  const sentences = plain.split(/(?<=[.!?])\s+/);
  const firstPart = sentences.slice(0, 2).join(' ').trim() || plain;
  return firstPart.length > 190 ? `${firstPart.slice(0, 187).trim()}...` : firstPart;
}

function resolveImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return DEFAULT_IMAGE;
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${SITE_ORIGIN}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

async function fetchArticleByParam(param) {
  const supabaseUrl = process.env.PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey || !param) return null;

  const base = supabaseUrl.replace(/\/+$/, '');
  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    Accept: 'application/json',
  };

  try {
    const byIdRes = await fetch(`${base}/rest/v1/articles?id=eq.${encodeURIComponent(param)}&select=*&limit=1`, { headers });
    if (byIdRes.ok) {
      const rowsById = await byIdRes.json();
      if (Array.isArray(rowsById) && rowsById[0]) return rowsById[0];
    }

    const bySlugRes = await fetch(`${base}/rest/v1/articles?slug=eq.${encodeURIComponent(param)}&select=*&limit=1`, { headers });
    if (bySlugRes.ok) {
      const rowsBySlug = await bySlugRes.json();
      if (Array.isArray(rowsBySlug) && rowsBySlug[0]) return rowsBySlug[0];
    }
  } catch {
    return null;
  }

  return null;
}

export default async function handler(req, res) {
  const distHtmlPath = path.resolve(process.cwd(), 'dist/dakwah/index.html');
  let html = '';

  try {
    html = fs.readFileSync(distHtmlPath, 'utf8');
  } catch {
    res.status(500).send('Halaman /dakwah belum di-build.');
    return;
  }

  const artikelParam = (req.query && req.query.artikel) ? String(req.query.artikel) : '';
  if (!artikelParam) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).send(html);
    return;
  }

  const article = await fetchArticleByParam(artikelParam);
  const title = article && article.title
    ? `${article.title} — Masjid Sabilurrohman Kauman Wiradesa`
    : DEFAULT_TITLE;
  const description = article
    ? extractFirstParagraph(article.content || article.excerpt || article.summary || '')
    : DEFAULT_DESC;
  const imageUrl = article
    ? resolveImageUrl(article.image_url || article.cover_url || article.thumbnail_url || '')
    : DEFAULT_IMAGE;
  const pageUrl = `${SITE_ORIGIN}/dakwah?artikel=${encodeURIComponent(artikelParam)}`;

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeAttr(title)}</title>`);
  html = html.replace(
    /<meta\s+property="og:title"[^>]*>/i,
    `<meta property="og:title" content="${escapeAttr(title)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"[^>]*>/i,
    `<meta property="og:description" content="${escapeAttr(description)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image"[^>]*>/i,
    `<meta property="og:image" content="${escapeAttr(imageUrl)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"[^>]*>/i,
    `<meta property="og:url" content="${escapeAttr(pageUrl)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"[^>]*>/i,
    `<meta name="twitter:title" content="${escapeAttr(title)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"[^>]*>/i,
    `<meta name="twitter:description" content="${escapeAttr(description)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:image"[^>]*>/i,
    `<meta name="twitter:image" content="${escapeAttr(imageUrl)}" />`
  );

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=120');
  res.status(200).send(html);
}