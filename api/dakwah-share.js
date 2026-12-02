const SITE_ORIGIN = "https://masjidsabilurrohman.or.id";
const DEFAULT_TITLE = "Dakwah & Artikel — Masjid Sabilurrohman Kauman Wiradesa";
const DEFAULT_DESC =
  "Ruang informasi pengajian, materi keislaman, dan publikasi dakwah Masjid Sabilurrohman.";
const DEFAULT_IMAGE = `${SITE_ORIGIN}/og-dakwah.jpg`;

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function stripHtmlAndExcerpt(content = "", maxLen = 160) {
  const clean = String(content)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return DEFAULT_DESC;
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1).trim()}…` : clean;
}

function resolveImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return DEFAULT_IMAGE;
  const trimmed = rawUrl.trim();
  if (!trimmed) return DEFAULT_IMAGE;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${SITE_ORIGIN}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

export default async function handler(req, res) {
  const urlObj = new URL(req.url || "/", SITE_ORIGIN);
  const articleId =
    urlObj.searchParams.get("artikel") || urlObj.searchParams.get("id") || "";

  const canonicalUrl = articleId
    ? `${SITE_ORIGIN}/dakwah?artikel=${encodeURIComponent(articleId)}`
    : `${SITE_ORIGIN}/dakwah/`;

  const supabaseUrl =
    process.env.PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    "https://qpaxokryaffbeoxkuyao.supabase.co";
  const supabaseKey =
    process.env.PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

  let title = DEFAULT_TITLE;
  let description = DEFAULT_DESC;
  let image = DEFAULT_IMAGE;

  if (articleId && supabaseUrl && supabaseKey) {
    try {
      const endpoint = new URL(`${supabaseUrl}/rest/v1/articles`);
      endpoint.searchParams.set("select", "*");
      endpoint.searchParams.set("id", `eq.${articleId}`);
      endpoint.searchParams.set("published", "eq.true");
      endpoint.searchParams.set("limit", "1");

      const response = await fetch(endpoint.toString(), {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
        },
      });

      if (response.ok) {
        const rows = await response.json();
        const article = Array.isArray(rows) ? rows[0] : null;

        if (article) {
          title = article.title
            ? `${article.title} — Masjid Sabilurrohman`
            : DEFAULT_TITLE;

          const rawSummary =
            article.excerpt ||
            article.summary ||
            article.ringkasan ||
            article.content ||
            "";
          description = stripHtmlAndExcerpt(rawSummary);

          const rawImage =
            article.image_url ||
            article.cover_url ||
            article.thumbnail_url ||
            article.gambar_url ||
            article.image ||
            "";
          image = resolveImageUrl(rawImage);
        }
      }
    } catch {
      // Gunakan metadata default jika fetch gagal
    }
  }

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />

  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Masjid Sabilurrohman Kauman Wiradesa" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:image" content="${escapeHtml(image)}" />

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(image)}" />

  <meta http-equiv="refresh" content="0;url=${escapeHtml(canonicalUrl)}" />
</head>
<body>
  <p>Mengalihkan ke <a href="${escapeHtml(canonicalUrl)}">${escapeHtml(canonicalUrl)}</a>…</p>
  <script>window.location.replace(${JSON.stringify(canonicalUrl)});</script>
</body>
</html>`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
  return res.status(200).send(html);
}
