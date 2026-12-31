import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

export const prerender = false;

const ALLOWED_EXTERNAL_HOSTS = new Set(["media.muhammadiyah.or.id"]);
const MAX_OG_BYTES = 240 * 1024;

export async function GET({ url }) {
  const id = url.searchParams.get("id")?.trim();
  if (!id) {
    return new Response("Missing id", { status: 400 });
  }

  const sbUrl =
    import.meta.env.PUBLIC_SUPABASE_URL ||
    import.meta.env.SUPABASE_URL ||
    process.env.PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    "";

  const sbKey =
    import.meta.env.PUBLIC_SUPABASE_ANON_KEY ||
    import.meta.env.SUPABASE_ANON_KEY ||
    process.env.PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    "";

  if (!sbUrl || !sbKey) {
    return new Response("Supabase env missing", { status: 500 });
  }

  const supabase = createClient(sbUrl, sbKey);
  const { data, error } = await supabase
    .from("articles")
    .select("image_url")
    .eq("id", id)
    .maybeSingle();

  if (error || !data?.image_url) {
    return new Response("Image not found", { status: 404 });
  }

  const allowedHosts = new Set(ALLOWED_EXTERNAL_HOSTS);
  try {
    allowedHosts.add(new URL(sbUrl).hostname);
  } catch {
    // Abaikan jika format sbUrl bermasalah
  }

  let targetUrl;
  try {
    targetUrl = new URL(String(data.image_url).trim());
    if (targetUrl.protocol !== "https:" || !allowedHosts.has(targetUrl.hostname)) {
      return new Response("Disallowed image host", { status: 400 });
    }
  } catch {
    return new Response("Invalid image url", { status: 400 });
  }

  let upstream;
  try {
    upstream = await fetch(targetUrl.href, {
      headers: {
        "User-Agent": "Mozilla/5.0",
        Accept: "image/*",
      },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return new Response("Upstream fetch timeout", { status: 502 });
  }

  if (!upstream.ok) {
    return new Response("Upstream image error", { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") || "";
  if (!contentType.startsWith("image/")) {
    return new Response("Not an image", { status: 415 });
  }

  const input = Buffer.from(await upstream.arrayBuffer());
  let outputBuffer = input;
  let outputType = contentType;

  try {
    outputBuffer = await sharp(input)
      .resize({ width: 1200, height: 630, fit: "cover", position: "center" })
      .jpeg({ quality: 80, progressive: false })
      .toBuffer();

    if (outputBuffer.byteLength > MAX_OG_BYTES) {
      outputBuffer = await sharp(input)
        .resize({ width: 1200, height: 630, fit: "cover", position: "center" })
        .jpeg({ quality: 65, progressive: false })
        .toBuffer();
    }

    outputType = "image/jpeg";
  } catch {
    // Fallback ke file asli jika sharp gagal memproses
  }

  return new Response(outputBuffer, {
    status: 200,
    headers: {
      "Content-Type": outputType,
      "Content-Length": String(outputBuffer.byteLength),
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}