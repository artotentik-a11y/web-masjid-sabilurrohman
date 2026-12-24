
import { createClient } from '@supabase/supabase-js';

export const prerender = false;

const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function authorize(request) {
  const authorization = request.headers.get('Authorization') || '';
  const token = authorization.replace(/^Bearer\s+/i, '').trim();

  if (!token || token === authorization) {
    return { error: json({ error: 'Sesi login diperlukan.' }, 401) };
  }

  const client = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await client.auth.getUser(token);

  if (error || !data?.user) {
    return { error: json({ error: 'Sesi tidak valid.' }, 401) };
  }

  const { data: allowed, error: permissionError } =
    await client.rpc('has_cms_permission', {
      requested_permission: 'news.manage',
      requested_unit_slug: null,
    });

  if (permissionError || allowed !== true) {
    return {
      error: json({
        error: 'Tidak memiliki izin impor berita.',
      }, 403),
    };
  }

  return { client, user: data.user };
}

// =====================================================
// DECODE HTML
// =====================================================

function decodeHTML(value = '') {
  return String(value)
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => {
      const code = parseInt(n, 16);
      return code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .trim();
}

// =====================================================
// AMBIL ATRIBUT HTML
// =====================================================

function getAttributes(tag) {
  const attrs = {};

  for (const match of tag.matchAll(
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g
  )) {
    attrs[match[1].toLowerCase()] =
      match[2] ?? match[3] ?? match[4] ?? '';
  }

  return attrs;
}

// =====================================================
// AMBIL META TAG
// =====================================================

function getMeta(html, key) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];

  for (const tag of tags) {
    const attrs = getAttributes(tag);

    if (
      (attrs.property || '').toLowerCase() === key.toLowerCase() ||
      (attrs.name || '').toLowerCase() === key.toLowerCase()
    ) {
      return decodeHTML(attrs.content || '');
    }
  }

  return '';
}

// =====================================================
// AMBIL ELEMEN BERDASARKAN CLASS
// =====================================================

function findElementByClass(input, className) {
  const regex = new RegExp(
    `<(article|div|section)\\b[^>]*class=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`,
    'i'
  );

  const match = regex.exec(input);

  if (!match) return '';

  const tag = match[1];
  const start = match.index;
  const openingEnd = start + match[0].length;

  const tagRegex = new RegExp(
    `<\\/?${tag}\\b[^>]*>`,
    'gi'
  );

  tagRegex.lastIndex = openingEnd;

  let depth = 1;
  let current;

  while ((current = tagRegex.exec(input))) {
    if (/^<\//.test(current[0])) {
      depth--;
    } else if (!/\/>$/.test(current[0])) {
      depth++;
    }

    if (depth === 0) {
      return input.slice(start, tagRegex.lastIndex);
    }
  }

  return '';
}

// =====================================================
// EKSTRAKSI GAMBAR ARTIKEL
// =====================================================

export function extractArticleImage(html, articleUrl) {
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];

  let imageUrl = '';

  // Prioritas Open Graph.
  for (const tag of metaTags) {
    const attrs = getAttributes(tag);

    const property = (attrs.property || '').toLowerCase();
    const name = (attrs.name || '').toLowerCase();

    if (
      property === 'og:image' ||
      property === 'og:image:url' ||
      name === 'twitter:image' ||
      name === 'twitter:image:src'
    ) {
      imageUrl = attrs.content || '';

      if (imageUrl) break;
    }
  }

  // Jika tidak ada metadata, cari gambar dalam artikel.
  if (!imageUrl) {
    const articleMatch = html.match(
      /<article\b[^>]*>[\s\S]*?<\/article\s*>/i
    );

    const searchHtml = articleMatch
      ? articleMatch[0]
      : html;

    const imageTags = searchHtml.match(/<img\b[^>]*>/gi) || [];

    for (const tag of imageTags) {
      const attrs = getAttributes(tag);

      imageUrl =
        attrs['data-src'] ||
        attrs['data-lazy-src'] ||
        attrs.src ||
        '';

      if (imageUrl && !imageUrl.startsWith('data:')) {
        break;
      }

      imageUrl = '';
    }
  }

  if (!imageUrl) return null;

  try {
    const resolved = new URL(imageUrl, articleUrl);

    if (resolved.protocol !== 'https:') return null;

    return resolved.href;
  } catch {
    return null;
  }
}

// =====================================================
// EKSTRAKSI ISI ARTIKEL
// Fungsi ini juga digunakan oleh sync.js
// =====================================================

export function extractArticleContent(html, articleUrl) {
  if (!html || typeof html !== 'string') return '';

  let source = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(script|style|noscript|iframe|svg|form|nav|footer|header|aside)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      ' '
    );

  // Prioritaskan struktur artikel.
  let content = '';

  const articleMatch = source.match(
    /<article\b[^>]*>[\s\S]*?<\/article\s*>/i
  );

  if (articleMatch) {
    content = articleMatch[0];
  }

  // Jika tidak ada article, cari class WordPress.
  if (!content) {
    const classes = [
      'entry-content',
      'post-content',
      'article-content',
      'td-post-content',
      'elementor-widget-theme-post-content',
    ];

    for (const className of classes) {
      content = findElementByClass(source, className);

      if (content) break;
    }
  }

  if (!content) return '';

  // Bersihkan elemen tambahan.
  content = content
    .replace(
      /<(script|style|noscript|iframe|form|nav|footer|header|aside)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      ' '
    )
    .replace(
      /<(div|section)\b[^>]*class=["'][^"']*(?:share|social|related|advert|breadcrumb|navigation)[^"']*["'][^>]*>[\s\S]*?<\/\1\s*>/gi,
      ' '
    );

  // Hapus elemen gambar pelacak dan konten yang tidak diperlukan.
  content = content.replace(
    /<img\b[^>]*>/gi,
    (tag) => {
      const attrs = getAttributes(tag);

      const src =
        attrs['data-src'] ||
        attrs['data-lazy-src'] ||
        attrs.src ||
        '';

      if (!src || src.startsWith('data:')) return '';

      try {
        const imageUrl = new URL(src, articleUrl);

        if (imageUrl.protocol !== 'https:') return '';

        const alt = decodeHTML(attrs.alt || '')
          .replace(/["<>]/g, '');

        return `<img src="${imageUrl.href}" alt="${alt}">`;
      } catch {
        return '';
      }
    }
  );

  // Sanitasi HTML.
  const allowed = [
    'p', 'br', 'strong', 'b', 'em', 'i',
    'u', 'blockquote', 'h2', 'h3', 'h4',
    'ul', 'ol', 'li', 'figure', 'figcaption',
    'img', 'a', 'hr',
  ];

  content = content.replace(
    /<\/?([a-z0-9]+)\b([^>]*)>/gi,
    (original, tag, attrs) => {
      tag = tag.toLowerCase();

      if (!allowed.includes(tag)) return '';

      if (/^<\//.test(original)) {
        return `</${tag}>`;
      }

      if (tag === 'img') {
        return original;
      }

      if (tag === 'a') {
        const linkAttrs = getAttributes(original);
        const href = linkAttrs.href || '';

        if (!href) return '<a>';

        try {
          const url = new URL(href, articleUrl);

          if (url.protocol !== 'https:') return '<a>';

          return `<a href="${url.href}" target="_blank" rel="noopener noreferrer">`;
        } catch {
          return '<a>';
        }
      }

      return `<${tag}>`;
    }
  );

  // Periksa apakah isi artikel benar-benar tersedia.
  const plainText = content
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (plainText.length < 100) return '';

  return content.slice(0, 100000);
}

// =====================================================
// VALIDASI URL
// =====================================================

function isValidSourceHost(articleUrl, websiteUrl) {
  try {
    const article = new URL(articleUrl);
    const website = new URL(websiteUrl);

    const normalizeHost = (host) =>
      host.toLowerCase().replace(/^www\./, '');

    return (
      article.protocol === 'https:' &&
      website.protocol === 'https:' &&
      normalizeHost(article.hostname) ===
        normalizeHost(website.hostname)
    );
  } catch {
    return false;
  }
}

// =====================================================
// API IMPORT BERITA MANUAL
// =====================================================

export async function POST({ request }) {
  let controller;
  let timeout;

  try {
    if (!supabaseUrl || !supabaseAnonKey) {
      return json({
        error: 'Konfigurasi Supabase belum tersedia.',
      }, 500);
    }

    const auth = await authorize(request);

    if (auth.error) return auth.error;

    const body = await request.json();

    const { source_id, article_url } = body;

    if (!source_id || !article_url) {
      return json({
        error: 'ID sumber dan URL artikel wajib diisi.',
      }, 400);
    }

    let articleUrl;

    try {
      articleUrl = new URL(article_url);
    } catch {
      return json({
        error: 'URL artikel tidak valid.',
      }, 400);
    }

    if (articleUrl.protocol !== 'https:') {
      return json({
        error: 'URL artikel harus menggunakan HTTPS.',
      }, 400);
    }

    // Ambil sumber berita.
    const { data: source, error: sourceError } =
      await auth.client
        .from('news_sources')
        .select('id, name, website_url, is_active')
        .eq('id', source_id)
        .single();

    if (sourceError || !source || !source.is_active) {
      return json({
        error: 'Sumber berita tidak ditemukan atau tidak aktif.',
      }, 400);
    }

    // Pastikan domain sesuai sumber.
    if (
      !isValidSourceHost(
        articleUrl.href,
        source.website_url
      )
    ) {
      return json({
        error: 'URL artikel harus berasal dari website sumber yang dipilih.',
      }, 400);
    }

    // Periksa duplikasi.
    const { data: existing, error: existingError } =
      await auth.client
        .from('news_inbox')
        .select('id')
        .eq('article_url', articleUrl.href)
        .maybeSingle();

    if (existingError) {
      throw existingError;
    }

    if (existing) {
      return json({
        error: 'Berita ini sudah pernah diimpor.',
        duplicate: true,
      }, 409);
    }

    // Ambil halaman artikel.
    controller = new AbortController();

    timeout = setTimeout(
      () => controller.abort(),
      15000
    );

    const response = await fetch(articleUrl.href, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'User-Agent': 'SabilurrohmanNewsBot/1.0',
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (!response.ok) {
      return json({
        error: `Website sumber tidak dapat diakses. HTTP ${response.status}.`,
      }, 400);
    }

    const contentType =
      response.headers.get('content-type') || '';

    if (!contentType.toLowerCase().includes('text/html')) {
      return json({
        error: 'URL tersebut bukan halaman artikel HTML.',
      }, 400);
    }

    const contentLength = Number(
      response.headers.get('content-length') || 0
    );

    if (contentLength > 3 * 1024 * 1024) {
      return json({
        error: 'Ukuran halaman terlalu besar.',
      }, 400);
    }

    const html = await response.text();

    if (html.length > 3 * 1024 * 1024) {
      return json({
        error: 'Ukuran halaman terlalu besar.',
      }, 400);
    }

    // Ambil metadata artikel.
    const title =
      getMeta(html, 'og:title') ||
      getMeta(html, 'twitter:title') ||
      decodeHTML(
        html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''
      );

    const excerpt =
      getMeta(html, 'og:description') ||
      getMeta(html, 'description') ||
      getMeta(html, 'twitter:description');

    // Ambil konten lengkap.
    const articleContent = extractArticleContent(
      html,
      articleUrl.href
    );

    // Ambil gambar utama.
    const imageUrl = extractArticleImage(
      html,
      articleUrl.href
    );

    const author =
      getMeta(html, 'author') ||
      getMeta(html, 'article:author');

    const published =
      getMeta(html, 'article:published_time') ||
      getMeta(html, 'date');

    const category =
      getMeta(html, 'article:section');

    if (!title) {
      return json({
        error: 'Judul artikel tidak ditemukan. Periksa URL atau masukkan artikel lain.',
      }, 400);
    }

    if (!articleContent && !excerpt) {
      return json({
        error: 'Isi artikel tidak berhasil ditemukan. Silakan periksa halaman sumber.',
      }, 400);
    }

    const safeExcerpt = excerpt
      ? excerpt.slice(0, 2000)
      : null;

    const fallbackContent = safeExcerpt
      ? `<p>${safeExcerpt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`
      : '';

    const publishedAt =
      published && !Number.isNaN(Date.parse(published))
        ? new Date(published).toISOString()
        : null;

    // Simpan ke antrean berita.
    const { data: saved, error: saveError } =
      await auth.client
        .from('news_inbox')
        .insert({
          source_id: source.id,
          title: title.slice(0, 1000),
          article_url: articleUrl.href,
          content: articleContent || fallbackContent,
          excerpt: safeExcerpt,
          image_url: imageUrl,
          author_name: author || null,
          published_at: publishedAt,
          source_name: source.name,
          category: category || null,
          status: 'pending',
        })
        .select()
        .single();

    if (saveError) {
      if (saveError.code === '23505') {
        return json({
          error: 'Berita sudah pernah diimpor.',
        }, 409);
      }

      throw saveError;
    }

    return json({
      success: true,
      message: 'Berita berhasil dimasukkan ke antrean pemeriksaan.',
      data: saved,
    }, 201);

  } catch (error) {
    console.error('[NEWS IMPORT ERROR]', error);

    return json({
      error: error.name === 'AbortError'
        ? 'Website sumber terlalu lama merespons.'
        : error.message || 'Terjadi kesalahan saat mengimpor berita.',
    }, error.name === 'AbortError' ? 504 : 500);

  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
