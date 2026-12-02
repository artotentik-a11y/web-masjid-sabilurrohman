import fs from 'node:fs';
import path from 'node:path';

const SITE_ORIGIN = 'https://web-masjid-sabilurrohman.vercel.app';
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

function extractFirstParagraph(article) {
  const raw =
    article.excerpt ||
    article.summary ||
    article.deskripsi ||
    article.ringkasan ||
    article.content ||
    article.body ||
    article.isi ||
    '';

  if (!raw) return DEFAULT_DESC;

  const htmlParagraphMatch = String(raw).match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  const sourceText = htmlParagraphMatch ? htmlParagraphMatch[1] : String(raw);

  const plain = sourceText
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!plain) return DEFAULT_DESC;
  return plain.length > 195 ? `${plain.slice(0, 192).trim()}...` : plain;
}

function resolveImageUrl(article) {
  const rawUrl =
    article.image_url ||
    article.cover_url ||
    article.thumbnail_url ||
    article.gambar_url ||
    article.foto_url ||
    '';

  if (!rawUrl || typeof rawUrl !== 'string') return DEFAULT_IMAGE;
  const trimmed = rawUrl.trim();
  if (!trimmed) return DEFAULT_IMAGE;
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

  const reqUrl = new URL(req.url || '/dakwah', SITE_ORIGIN);
  const artikelParam = (req.query && req.query.artikel)
    ? String(req.query.artikel)
    : (reqUrl.searchParams.get('artikel') || '');

  if (!artikelParam) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.status(200).send(html);
    return;
  }

  const article = await fetchArticleByParam(artikelParam);
  const rawTitle = article && (article.title || article.judul) ? String(article.title || article.judul) : '';
  const title = rawTitle
    ? `${rawTitle} — Masjid Sabilurrohman Kauman Wiradesa`
    : DEFAULT_TITLE;
  const description = article ? extractFirstParagraph(article) : DEFAULT_DESC;
  const imageUrl = article ? resolveImageUrl(article) : DEFAULT_IMAGE;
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
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.status(200).send(html);
}