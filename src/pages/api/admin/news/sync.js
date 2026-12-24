
import { extractArticleContent } from './import.js';
import { createClient } from '@supabase/supabase-js';

export const prerender = false;

const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
const supabaseKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;

const MAX_FEED_SIZE = 2 * 1024 * 1024;
const MAX_ARTICLE_SIZE = 3 * 1024 * 1024;
const BOT = 'SabilurrohmanNewsBot/1.0';

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function authorize(request) {
  const authorization = request.headers.get('authorization') || '';
  const token = authorization.replace(/^Bearer\s+/i, '').trim();

  if (!token) {
    return {
      error: response({
        success: false,
        message: 'Token tidak tersedia.',
      }, 401),
    };
  }

  const client = createClient(supabaseUrl, supabaseKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: userData, error: userError } =
    await client.auth.getUser(token);

  if (userError || !userData?.user) {
    return {
      error: response({
        success: false,
        message: 'Sesi login tidak valid.',
      }, 401),
    };
  }

  const { data: allowed, error: permissionError } =
    await client.rpc('has_cms_permission', {
      requested_permission: 'news.manage',
      requested_unit_slug: null,
    });

  if (permissionError || !allowed) {
    return {
      error: response({
        success: false,
        message: 'Tidak memiliki izin mengelola berita.',
      }, 403),
    };
  }

  return { client };
}

// ======================================================
// UTILITAS
// ======================================================

function normalizeHost(host) {
  return host.toLowerCase().replace(/^www\./, '');
}

function safeHttpsUrl(value, baseUrl) {
  try {
    const url = new URL(value, baseUrl);

    if (url.protocol !== 'https:') return null;

    if (
      url.username ||
      url.password ||
      !url.hostname
    ) {
      return null;
    }

    return url;
  } catch {
    return null;
  }
}

function sameSourceDomain(url, websiteUrl) {
  try {
    const website = new URL(websiteUrl);

    return (
      url.protocol === 'https:' &&
      normalizeHost(url.hostname) ===
        normalizeHost(website.hostname)
    );
  } catch {
    return false;
  }
}

function decodeXml(value = '') {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, num) => {
      try {
        return String.fromCodePoint(parseInt(num, 10));
      } catch {
        return '';
      }
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function tagValue(xml = '', tag = '') {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const match = xml.match(
    new RegExp(
      `<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}\\s*>`,
      'i'
    )
  );

  return match ? decodeXml(match[1]).trim() : '';
}

function cleanText(value = '') {
  return decodeXml(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);
}

function attributeValue(xml = '', attribute = '') {
  const escaped = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const match = xml.match(
    new RegExp(`${escaped}\\s*=\\s*["']([^"']*)["']`, 'i')
  );

  return match ? decodeXml(match[1]).trim() : '';
}

function validFeedXml(xml = '') {
  return (
    /<rss\b/i.test(xml) ||
    /<feed\b/i.test(xml) ||
    /<rdf:RDF\b/i.test(xml) ||
    /<channel\b/i.test(xml)
  );
}

// ======================================================
// DETEKSI RSS / ATOM OTOMATIS
// ======================================================

async function fetchText(url, maxSize, timeoutMs = 15000) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {
    const result = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': BOT,
        Accept:
          'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.5',
      },
    });

    if (!result.ok) {
      throw new Error(`HTTP ${result.status}`);
    }

    const finalUrl = safeHttpsUrl(result.url || url);

    if (!finalUrl) {
      throw new Error('URL hasil pengalihan tidak aman.');
    }

    const originalUrl = safeHttpsUrl(url);

    if (
      originalUrl &&
      normalizeHost(finalUrl.hostname) !==
        normalizeHost(originalUrl.hostname)
    ) {
      throw new Error('Pengalihan ke domain lain ditolak.');
    }

    const contentLength = Number(
      result.headers.get('content-length') || 0
    );

    if (contentLength > maxSize) {
      throw new Error('Ukuran file terlalu besar.');
    }

    const text = await result.text();

    if (text.length > maxSize) {
      throw new Error('Ukuran file terlalu besar.');
    }

    return {
      text,
      url: finalUrl.href,
      contentType: result.headers.get('content-type') || '',
    };
  } finally {
    clearTimeout(timeout);
  }
}

function discoverFeedCandidates(html, websiteUrl) {
  const candidates = [];
  const seen = new Set();

  function add(value) {
    const url = safeHttpsUrl(value, websiteUrl);

    if (!url || !sameSourceDomain(url, websiteUrl)) return;

    if (seen.has(url.href)) return;

    seen.add(url.href);
    candidates.push(url.href);
  }

  // Deteksi RSS/Atom melalui link rel="alternate".
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];

  for (const tag of linkTags) {
    const rel = attributeValue(tag, 'rel').toLowerCase();
    const type = attributeValue(tag, 'type').toLowerCase();
    const href = attributeValue(tag, 'href');

    if (
      rel.split(/\s+/).includes('alternate') &&
      (
        type.includes('rss') ||
        type.includes('atom') ||
        type.includes('xml')
      )
    ) {
      add(href);
    }
  }

  // Alamat feed umum WordPress dan website lainnya.
  const commonPaths = [
    '/feed/',
    '/feed',
    '/rss/',
    '/rss.xml',
    '/feed.xml',
    '/atom.xml',
    '/index.xml',
    '/?feed=rss2',
    '/?feed=atom',
  ];

  for (const path of commonPaths) {
    add(new URL(path, websiteUrl).href);
  }

  return candidates;
}

async function fetchValidFeed(feedUrl, websiteUrl) {
  const url = safeHttpsUrl(feedUrl, websiteUrl);

  if (!url || !sameSourceDomain(url, websiteUrl)) {
    throw new Error('Alamat feed tidak valid atau domain berbeda.');
  }

  const result = await fetchText(
    url.href,
    MAX_FEED_SIZE,
    15000
  );

  const finalUrl = safeHttpsUrl(result.url);

  if (!finalUrl || !sameSourceDomain(finalUrl, websiteUrl)) {
    throw new Error('Feed mengarah ke domain yang tidak diizinkan.');
  }

  if (!validFeedXml(result.text)) {
    throw new Error('Alamat tersebut bukan RSS atau Atom yang valid.');
  }

  return {
    xml: result.text,
    feedUrl: result.url,
  };
}

async function getSourceFeed(source) {
  const website = safeHttpsUrl(source.website_url);

  if (!website) {
    throw new Error('Website sumber harus menggunakan HTTPS.');
  }

  // Coba feed_url yang telah disimpan.
  if (source.feed_url) {
    try {
      return await fetchValidFeed(
        source.feed_url,
        website.href
      );
    } catch (error) {
      // Jika alamat lama ternyata bukan RSS,
      // lanjutkan dengan penemuan otomatis.
      console.warn(
        `[NEWS] Feed tersimpan gagal: ${source.name}`,
        error.message
      );
    }
  }

  // Ambil HTML halaman utama.
  const homepage = await fetchText(
    website.href,
    MAX_ARTICLE_SIZE,
    15000
  );

  const homepageUrl = safeHttpsUrl(homepage.url);

  if (
    !homepageUrl ||
    !sameSourceDomain(homepageUrl, website.href)
  ) {
    throw new Error('Homepage mengarah ke domain lain.');
  }

  const candidates = discoverFeedCandidates(
    homepage.text,
    homepage.url
  );

  const failures = [];

  // Uji satu per satu agar satu alamat gagal
  // tidak menghentikan pencarian feed berikutnya.
  for (const candidate of candidates) {
    try {
      const feed = await fetchValidFeed(
        candidate,
        website.href
      );

      return feed;
    } catch (error) {
      failures.push(
        `${candidate}: ${error.message}`
      );
    }
  }

  throw new Error(
    'RSS/Atom tidak ditemukan. ' +
    (failures.length
      ? failures.slice(0, 3).join(' | ')
      : 'Website tidak menyediakan feed yang dapat dibaca.')
  );
}

// ======================================================
// EKSTRAKSI GAMBAR ARTIKEL
// ======================================================

function extractArticleImage(html, articleUrl) {
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];

  let imageUrl = '';

  for (const tag of metaTags) {
    const property = attributeValue(tag, 'property').toLowerCase();
    const name = attributeValue(tag, 'name').toLowerCase();

    if (
      property === 'og:image' ||
      property === 'og:image:url' ||
      name === 'twitter:image' ||
      name === 'twitter:image:src'
    ) {
      imageUrl = attributeValue(tag, 'content');
      if (imageUrl) break;
    }
  }

  if (!imageUrl) {
    const articleMatch =
      html.match(/<article\b[^>]*>[\s\S]*?<\/article\s*>/i);

    const searchHtml = articleMatch
      ? articleMatch[0]
      : html;

    const imageTags =
      searchHtml.match(/<img\b[^>]*>/gi) || [];

    for (const tag of imageTags) {
      imageUrl =
        attributeValue(tag, 'src') ||
        attributeValue(tag, 'data-src') ||
        attributeValue(tag, 'data-lazy-src') ||
        attributeValue(tag, 'data-original');

      if (imageUrl && !imageUrl.startsWith('data:')) break;

      imageUrl = '';
    }
  }

  if (!imageUrl) return null;

  const resolved = safeHttpsUrl(imageUrl, articleUrl);

  if (!resolved) return null;

  if (
    !['http:', 'https:'].includes(resolved.protocol)
  ) {
    return null;
  }

  return resolved.href;
}

// ======================================================
// PARSER RSS DAN ATOM
// ======================================================

function parseItem(item, source, format = 'rss') {
  const title = cleanText(tagValue(item, 'title'));

  let articleUrl = '';

  if (format === 'atom') {
    const links = item.match(/<link\b[^>]*\/?>/gi) || [];

    const preferred =
      links.find((tag) =>
        ['alternate', ''].includes(
          attributeValue(tag, 'rel').toLowerCase()
        )
      ) || links[0];

    if (preferred) {
      articleUrl = attributeValue(preferred, 'href');
    }
  } else {
    articleUrl =
      tagValue(item, 'link') ||
      tagValue(item, 'guid');
  }

  const article = safeHttpsUrl(
    cleanText(articleUrl),
    source.website_url
  );

  if (
    !title ||
    !article ||
    !sameSourceDomain(article, source.website_url)
  ) {
    return null;
  }

  let imageUrl = '';

  const mediaTags =
    item.match(/<(?:media:content|media:thumbnail)\b[^>]*\/?>/gi) || [];

  for (const tag of mediaTags) {
    const candidate = attributeValue(tag, 'url');

    if (candidate) {
      imageUrl = candidate;
      break;
    }
  }

  if (!imageUrl) {
    const enclosure = item.match(/<enclosure\b[^>]*\/?>/i);

    if (enclosure) {
      const type = attributeValue(enclosure[0], 'type');

      if (!type || type.startsWith('image/')) {
        imageUrl = attributeValue(enclosure[0], 'url');
      }
    }
  }

  const description =
    tagValue(item, 'description') ||
    tagValue(item, 'summary') ||
    tagValue(item, 'content:encoded') ||
    tagValue(item, 'content');

  if (!imageUrl && description) {
    const imageMatch = description.match(/<img\b[^>]*>/i);

    if (imageMatch) {
      imageUrl = attributeValue(imageMatch[0], 'src');
    }
  }

  const resolvedImage = imageUrl
    ? safeHttpsUrl(imageUrl, article.href)
    : null;

  const dateText =
    tagValue(item, 'pubDate') ||
    tagValue(item, 'published') ||
    tagValue(item, 'updated') ||
    tagValue(item, 'dc:date');

  const parsedDate = dateText
    ? new Date(dateText)
    : null;

  const publishedAt =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toISOString()
      : null;

  const author =
    cleanText(tagValue(item, 'dc:creator')) ||
    cleanText(tagValue(item, 'author')) ||
    cleanText(tagValue(item, 'name')) ||
    null;

  const category =
    cleanText(tagValue(item, 'category')) || null;

  const now = new Date().toISOString();

  return {
    source_id: source.id,
    title,
    article_url: article.href,
    excerpt: cleanText(description) || null,
    image_url: resolvedImage?.href || null,
    author_name: author,
    published_at: publishedAt,
    source_name: source.name,
    category,
    status: 'pending',
    imported_at: now,
    created_at: now,
    updated_at: now,
  };
}

function parseFeed(xml, source) {
  let format = 'rss';
  let itemMatches = [];

  if (/<entry\b/i.test(xml)) {
    format = 'atom';

    itemMatches = [
      ...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry\s*>/gi),
    ];
  } else {
    itemMatches = [
      ...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/gi),
    ];

    // Fallback RDF/RSS.
    if (!itemMatches.length) {
      itemMatches = [
        ...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/gi),
      ];
    }
  }

  return itemMatches
  .map((match) => parseItem(match[1], source, format))
  .filter(Boolean)
  .sort((a, b) => {
    const dateA = a.published_at
      ? new Date(a.published_at).getTime()
      : 0;

    const dateB = b.published_at
      ? new Date(b.published_at).getTime()
      : 0;

    return dateB - dateA;
  })
  .slice(0, 5);
}

// ======================================================
// PENGAMBILAN ARTIKEL LENGKAP
// ======================================================

async function fetchFullArticleContent(row, source) {
  let timeout;

  try {
    const articleUrl = safeHttpsUrl(row.article_url);
    const websiteUrl = safeHttpsUrl(source.website_url);

    if (
      !articleUrl ||
      !websiteUrl ||
      !sameSourceDomain(articleUrl, websiteUrl.href)
    ) {
      return { content: '', imageUrl: null };
    }

    const controller = new AbortController();

    timeout = setTimeout(
      () => controller.abort(),
      12000
    );

    const result = await fetch(articleUrl.href, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': BOT,
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (!result.ok) {
      return { content: '', imageUrl: null };
    }

    const finalUrl = safeHttpsUrl(result.url || articleUrl.href);

    if (
      !finalUrl ||
      !sameSourceDomain(finalUrl, websiteUrl.href)
    ) {
      return { content: '', imageUrl: null };
    }

    const contentType =
      result.headers.get('content-type') || '';

    if (!contentType.toLowerCase().includes('text/html')) {
      return { content: '', imageUrl: null };
    }

    const contentLength = Number(
      result.headers.get('content-length') || 0
    );

    if (contentLength > MAX_ARTICLE_SIZE) {
      return { content: '', imageUrl: null };
    }

    const html = await result.text();

    if (html.length > MAX_ARTICLE_SIZE) {
      return { content: '', imageUrl: null };
    }

    const content = extractArticleContent(
      html,
      finalUrl.href
    );

    const imageUrl = extractArticleImage(
      html,
      finalUrl.href
    );

    return {
      content:
        typeof content === 'string'
          ? content.trim()
          : '',
      imageUrl,
    };
  } catch (error) {
    console.warn(
      `[NEWS] Gagal mengambil artikel: ${row.article_url}`,
      error.message
    );

    return {
      content: '',
      imageUrl: null,
    };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

// ======================================================
// SINKRONISASI SEMUA SUMBER
// ======================================================

export async function POST({ request }) {
  const auth = await authorize(request);

  if (auth.error) return auth.error;

  const { client } = auth;

  try {
    const { data: sources, error: sourceError } = await client
      .from('news_sources')
      .select('id, name, website_url, feed_url')
      .eq('is_active', true);

    if (sourceError) throw sourceError;

    const activeSources = sources || [];

    let totalFound = 0;
    let totalInserted = 0;

    const details = [];

    for (const source of activeSources) {
      try {
        if (!source.website_url) {
          throw new Error('Website URL belum diisi.');
        }

        // Cari feed tersimpan atau deteksi otomatis.
        const feed = await getSourceFeed(source);

        // Parsing RSS/Atom.
        const rows = parseFeed(feed.xml, source);

        // Ambil isi artikel asli maksimal 5 sekaligus.
        for (let i = 0; i < rows.length; i += 5) {
          const batch = rows.slice(i, i + 5);

          await Promise.all(
            batch.map(async (row) => {
              const article = await fetchFullArticleContent(
                row,
                source
              );

              if (article.content) {
                row.content = article.content;
              }

              if (article.imageUrl) {
                row.image_url = article.imageUrl;
              }
            })
          );
        }

        totalFound += rows.length;

        let sourceInserted = 0;
        let sourceUpdated = 0;

        if (rows.length) {
          const articleUrls = [
            ...new Set(rows.map((row) => row.article_url)),
          ];

          // Ambil berita pending yang sudah ada.
          const {
            data: pendingExisting,
            error: pendingError,
          } = await client
            .from('news_inbox')
            .select('article_url')
            .in('article_url', articleUrls)
            .eq('status', 'pending');

          if (pendingError) throw pendingError;

          const pendingSet = new Set(
            (pendingExisting || []).map(
              (item) => item.article_url
            )
          );

          // Perbarui berita pending dengan isi dan gambar terbaru.
          for (const row of rows) {
            if (!pendingSet.has(row.article_url)) continue;

            if (!row.content && !row.image_url) continue;

            const updateData = {
              ...(row.content
                ? { content: row.content }
                : {}),
              ...(row.image_url
                ? { image_url: row.image_url }
                : {}),
              updated_at: new Date().toISOString(),
            };

            const { error: updateError } = await client
              .from('news_inbox')
              .update(updateData)
              .eq('article_url', row.article_url)
              .eq('status', 'pending');

            if (updateError) throw updateError;

            sourceUpdated++;
          }

          // Masukkan berita baru tanpa menimpa data lama.
          const uniqueRows = [
            ...new Map(
              rows.map((row) => [
                row.article_url,
                row,
              ])
            ).values(),
          ];

          const {
            data: inserted,
            error: insertError,
          } = await client
            .from('news_inbox')
            .upsert(uniqueRows, {
              onConflict: 'article_url',
              ignoreDuplicates: true,
            })
            .select('id');

          if (insertError) throw insertError;

          sourceInserted = inserted?.length || 0;
          totalInserted += sourceInserted;
        }

        details.push({
          source: source.name,
          feed_url: feed.feedUrl,
          ditemukan: rows.length,
          berhasil_ditambahkan: sourceInserted,
          diperbarui: sourceUpdated,
          status: 'berhasil',
        });

      } catch (error) {
        console.error(
          `[NEWS SYNC] ${source.name}:`,
          error.message
        );

        details.push({
          source: source.name,
          status: 'gagal',
          message: error.message || 'Gagal memproses sumber berita.',
        });
      }
    }

    const successfulSources = details.filter(
      (item) => item.status === 'berhasil'
    ).length;

    const failedSources = details.filter(
      (item) => item.status === 'gagal'
    ).length;

    return response({
      success: true,
      message:
        failedSources > 0
          ? 'Sinkronisasi selesai dengan beberapa sumber gagal.'
          : 'Sinkronisasi semua sumber selesai.',
      sumber_aktif: activeSources.length,
      sumber_berhasil: successfulSources,
      sumber_gagal: failedSources,
      berita_ditemukan: totalFound,
      berita_baru: totalInserted,
      berita_duplikat: Math.max(
        0,
        totalFound - totalInserted
      ),
      details,
    });

  } catch (error) {
    console.error('[NEWS SYNC ERROR]', error);

    return response({
      success: false,
      message:
        error.message ||
        'Gagal melakukan sinkronisasi berita.',
    }, 400);
  }
}
