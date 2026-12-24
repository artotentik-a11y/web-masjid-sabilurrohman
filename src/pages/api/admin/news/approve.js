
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

export async function POST({ request }) {
  try {
    if (!supabaseUrl || !supabaseAnonKey) {
      return json({ error: 'Konfigurasi Supabase belum tersedia.' }, 500);
    }

    const authorization = request.headers.get('Authorization') || '';
    const token = authorization.replace(/^Bearer\s+/i, '').trim();

    if (!token || token === authorization) {
      return json({ error: 'Sesi login diperlukan.' }, 401);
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

    const { data: userData, error: authError } =
      await client.auth.getUser(token);

    if (authError || !userData?.user) {
      return json({ error: 'Sesi tidak valid.' }, 401);
    }

    const body = await request.json();
    const newsId = body.news_id;

    if (
      typeof newsId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(newsId)
    ) {
      return json({ error: 'ID berita tidak valid.' }, 400);
    }

    const { data, error } = await client.rpc(
      'approve_news_inbox',
      { p_news_id: newsId }
    );

    if (error) {
      console.error('Approve news error:', error.message);

      return json({
        error: error.message || 'Gagal menerbitkan berita.'
      }, 400);
    }

    return json(data, 200);

  } catch (error) {
    console.error('Approve API error:', error);

    return json({
      error: 'Terjadi kesalahan saat menerbitkan berita.'
    }, 500);
  }
}
