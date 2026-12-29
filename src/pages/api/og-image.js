import { createClient } from "@supabase/supabase-js";

export const prerender = false;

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

  let targetUrl;
  try {
    targetUrl = new URL(String(data.image_url).trim());
    const allowedHost = new URL(sbUrl).hostname;
    if (targetUrl.protocol !== "https:" || targetUrl.hostname !== allowedHost) {
      return new Response("Disallowed image host", { status: 400 });
    }
  } catch {
    return new Response("Invalid image url", { status: 400 });
  }

  const upstream = await fetch(targetUrl.href);
  if (!upstream.ok) {
    return new Response("Upstream image error", { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") || "";
  if (!contentType.startsWith("image/")) {
    return new Response("Not an image", { status: 415 });
  }

  const buffer = await upstream.arrayBuffer();

  return new Response(buffer, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
      "X-Content-Type-Options": "nosniff"
    }
  });
}