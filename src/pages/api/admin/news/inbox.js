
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
        error: 'Tidak memiliki izin mengelola berita.',
      }, 403),
    };
  }

  return { client };
}

export async function GET({ request }) {
  try {
    const auth = await authorize(request);

    if (auth.error) return auth.error;

    const { data, error } = await auth.client
      .from('news_inbox')
      .select('*')
      .eq('status', 'pending')
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.error('Load news inbox error:', error.message);

      return json({
        error: error.message,
      }, 400);
    }

    return json({
      success: true,
      data: data || [],
      total: data?.length || 0,
    });

  } catch (error) {
    console.error('News inbox API error:', error);

    return json({
      error: 'Gagal mengambil antrean berita.',
    }, 500);
  }
}
