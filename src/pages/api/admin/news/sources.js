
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

  if (!supabaseUrl || !supabaseAnonKey) {
    return { error: json({ error: 'Konfigurasi Supabase belum tersedia.' }, 500) };
  }

  const client = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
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
    return { error: json({ error: 'Sesi tidak valid atau kedaluwarsa.' }, 401) };
  }

  const { data: allowed, error: permissionError } = await client.rpc(
    'has_cms_permission',
    {
      requested_permission: 'news.manage',
      requested_unit_slug: null,
    }
  );

  if (permissionError) {
    return { error: json({ error: 'Gagal memeriksa hak akses.' }, 500) };
  }

  if (allowed !== true) {
    return { error: json({ error: 'Anda tidak memiliki izin mengelola berita.' }, 403) };
  }

  return { client, user: userData.user };
}

function validUrl(value, required = false) {
  if (!value && !required) return true;
  if (!value || typeof value !== 'string') return false;

  try {
    const url = new URL(value);
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function GET({ request }) {
  try {
    const auth = await authorize(request);
    if (auth.error) return auth.error;

    const { data, error } = await auth.client
      .from('news_sources')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) return json({ error: error.message }, 400);

    return json({ success: true, data });
  } catch {
    return json({ error: 'Terjadi kesalahan server.' }, 500);
  }
}

export async function POST({ request }) {
  try {
    const auth = await authorize(request);
    if (auth.error) return auth.error;

    const body = await request.json();

    const { name, website_url, feed_url, scope, is_active } = body;

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 200 ||
      !validUrl(website_url, true) ||
      !validUrl(feed_url) ||
      !['lokal', 'nasional', 'internasional'].includes(scope || 'nasional')
    ) {
      return json({ error: 'Data sumber berita tidak valid.' }, 400);
    }

    const { data, error } = await auth.client
      .from('news_sources')
      .insert({
        name: name.trim(),
        website_url,
        feed_url: feed_url || null,
        scope: scope || 'nasional',
        is_active: is_active !== false,
      })
      .select()
      .single();

    if (error) return json({ error: error.message }, 400);

    return json({ success: true, data }, 201);
  } catch {
    return json({ error: 'Terjadi kesalahan server atau format JSON tidak valid.' }, 500);
  }
}

export async function PATCH({ request }) {
  try {
    const auth = await authorize(request);
    if (auth.error) return auth.error;

    const body = await request.json();
    const { id, ...fields } = body;

    if (!id) return json({ error: 'ID sumber berita diperlukan.' }, 400);

    const allowedFields = [
      'name',
      'website_url',
      'feed_url',
      'scope',
      'is_active',
    ];

    const updates = {};

    for (const key of allowedFields) {
      if (Object.hasOwn(fields, key)) {
        updates[key] = fields[key];
      }
    }

    if (!Object.keys(updates).length) {
      return json({ error: 'Tidak ada perubahan data.' }, 400);
    }

    if (
      ('name' in updates &&
        (typeof updates.name !== 'string' ||
          !updates.name.trim() ||
          updates.name.length > 200)) ||
      ('website_url' in updates && !validUrl(updates.website_url, true)) ||
      ('feed_url' in updates && !validUrl(updates.feed_url)) ||
      ('scope' in updates &&
        !['lokal', 'nasional', 'internasional'].includes(updates.scope)) ||
      ('is_active' in updates && typeof updates.is_active !== 'boolean')
    ) {
      return json({ error: 'Data perubahan tidak valid.' }, 400);
    }

    const { data, error } = await auth.client
      .from('news_sources')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) return json({ error: error.message }, 400);

    return json({ success: true, data });
  } catch {
    return json({ error: 'Terjadi kesalahan server atau format JSON tidak valid.' }, 500);
  }
}

export async function DELETE({ request }) {
  try {
    const auth = await authorize(request);
    if (auth.error) return auth.error;

    const body = await request.json();

    if (!body.id) {
      return json({ error: 'ID sumber berita diperlukan.' }, 400);
    }

    const { error } = await auth.client
      .from('news_sources')
      .delete()
      .eq('id', body.id);

    if (error) return json({ error: error.message }, 400);

    return json({ success: true, message: 'Sumber berita berhasil dihapus.' });
  } catch {
    return json({ error: 'Terjadi kesalahan server.' }, 500);
  }
}
