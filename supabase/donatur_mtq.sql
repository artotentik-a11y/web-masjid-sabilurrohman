---
const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY ?? "";
---

<!doctype html>
<html lang="id">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Rekap Donatur MTQ Sabilurrohman</title>
  </head>
  <body class="bg-slate-50 text-slate-800 antialiased">
    <main
      id="rekapMtqRoot"
      data-supabase-url={supabaseUrl}
      data-supabase-key={supabaseAnonKey}
      class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12"
    >
      <div class="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-sm mb-8">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <span class="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 mb-2">
              Panel Pengurus MTQ Sabilurrohman
            </span>
            <h1 class="text-2xl sm:text-3xl font-bold text-slate-900">
              Rekap Pendaftaran Donatur
            </h1>
            <p class="text-sm text-slate-600 mt-1">
              Pantau data donatur yang masuk dari formulir program Jumat Berkah, Token Listrik, dan Beras Santri.
            </p>
          </div>

          <div class="flex items-center gap-2.5">
            <a
              href="/donasi-mtq"
              class="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-sm font-semibold text-slate-700 transition"
            >
              Ke Form Donasi
            </a>
            <button
              type="button"
              id="refreshRekapBtn"
              class="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-sm font-semibold text-white transition cursor-pointer"
            >
              Muat Ulang
            </button>
          </div>
        </div>

        <div class="mt-6 pt-6 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="flex items-center gap-3">
            <label for="filterProgramRekap" class="text-sm font-medium text-slate-700">
              Filter Program:
            </label>
            <select
              id="filterProgramRekap"
              class="rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 bg-white focus:border-emerald-600 outline-none"
            >
              <option value="semua">Semua Program</option>
              <option value="Donatur Jumat Berkah Santri">Donatur Jumat Berkah Santri</option>
              <option value="Token Listrik Asrama & Belajar">Token Listrik Asrama &amp; Belajar</option>
              <option value="Beras & Bahan Pokok Santri">Beras &amp; Bahan Pokok Santri</option>
              <option value="Gabungan Tiga Program MTQ">Gabungan Tiga Program MTQ</option>
            </select>
          </div>

          <p id="totalDonaturLabel" class="text-sm font-semibold text-emerald-800">
            Total data: 0
          </p>
        </div>
      </div>

      <p id="statusRekapMtq" class="text-sm text-slate-600 mb-4">
        Memuat data donatur...
      </p>

      <div class="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-200 text-sm">
          <thead class="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-600">
            <tr>
              <th class="px-4 py-3.5">Tanggal</th>
              <th class="px-4 py-3.5">Nama</th>
              <th class="px-4 py-3.5">No. WA</th>
              <th class="px-4 py-3.5">Program</th>
              <th class="px-4 py-3.5">Pola / Nominal</th>
              <th class="px-4 py-3.5">Catatan / Doa</th>
            </tr>
          </thead>
          <tbody id="tabelRekapBody" class="divide-y divide-slate-100 text-slate-700"></tbody>
        </table>
      </div>
    </main>

    <script>
      import { createClient } from "@supabase/supabase-js";

      interface DonaturRow {
        id: string;
        nama: string;
        no_wa: string;
        program: string;
        pola_nominal: string | null;
        catatan: string | null;
        status: string;
        created_at: string;
      }

      const root = document.getElementById("rekapMtqRoot");
      const sbUrl = root?.dataset.supabaseUrl || "";
      const sbKey = root?.dataset.supabaseKey || "";
      const supabase = sbUrl && sbKey ? createClient(sbUrl, sbKey) : null;

      const filterSelect = document.getElementById("filterProgramRekap") as HTMLSelectElement | null;
      const refreshBtn = document.getElementById("refreshRekapBtn");
      const totalLabel = document.getElementById("totalDonaturLabel");
      const statusEl = document.getElementById("statusRekapMtq");
      const tbody = document.getElementById("tabelRekapBody");

      let semuaData: DonaturRow[] = [];

      function formatTanggal(iso: string) {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return iso;
        return d.toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        });
      }

      function renderTabel() {
        if (!tbody) return;
        const pilihan = filterSelect?.value || "semua";
        const rows =
          pilihan === "semua"
            ? semuaData
            : semuaData.filter((item) => item.program === pilihan);

        if (totalLabel) {
New-Item -ItemType Directory -Force -Path "supabase", "src\pages" | Out-Null

@'
create table if not exists public.donatur_mtq (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  no_wa text not null,
  program text not null,
  pola_nominal text,
  catatan text,
  status text not null default 'baru',
  created_at timestamptz not null default now()
);

alter table public.donatur_mtq enable row level security;

drop policy if exists "Izinkan insert publik donatur MTQ" on public.donatur_mtq;
create policy "Izinkan insert publik donatur MTQ"
on public.donatur_mtq
for insert
to anon, authenticated
with check (true);

drop policy if exists "Izinkan baca rekap donatur MTQ" on public.donatur_mtq;
create policy "Izinkan baca rekap donatur MTQ"
on public.donatur_mtq
for select
to anon, authenticated
using (true);
