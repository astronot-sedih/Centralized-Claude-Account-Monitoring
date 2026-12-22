"use client";

import { useCallback, useEffect, useState } from "react";
import UsageTreeTable from "@/components/monitoring/UsageTreeTable";
import CoverageBanner from "@/components/monitoring/CoverageBanner";
import RecipientsCard from "@/components/monitoring/RecipientsCard";
import ClaudeWebCard from "@/components/monitoring/ClaudeWebCard";
import TeamActivityCard from "@/components/monitoring/TeamActivityCard";
import { SEV_CSS_VARS } from "@/lib/monitoring/tokens";
import { summaryTiles } from "@/lib/monitoring/view";
import { ACTIVITY_PERIODS } from "@/lib/monitoring/claudeWeb/activity";

// The shared footnotes point at the quota columns, which the daily email still
// has but this page does not. Redirect the pointer here only; do not "tidy"
// this away or edit FOOTNOTES, or one of the two surfaces becomes wrong.
const pageFootnote = (text) =>
  text.replace(
    "Lihat kolom kuota untuk pemakaian sebenarnya.",
    "Lihat halaman Kuota (/dashboard/quota) untuk pemakaian sebenarnya.",
  );

/**
 * Claude account monitoring — the same report object the daily email renders
 * from, so the screen and the email cannot disagree.
 *
 * Distinct from /dashboard/quota (live per-provider quota): this is Claude
 * only, reads the stored snapshot history, and adds weighted units, cost
 * equivalent and sampling coverage.
 */
export default function MonitoringPage() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  // Page-level: drives both the adoption card and the usage table.
  const [period, setPeriod] = useState("7d");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/monitoring/report", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      setReport(data);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const collectNow = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/monitoring/collect", { method: "POST" });
      if (!res.ok) throw new Error((await res.json())?.error || `HTTP ${res.status}`);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (error && !report) {
    return (
      <div className="rounded-lg border px-4 py-3 text-sm"
           style={{ background: SEV_CSS_VARS.critical.fill, borderColor: SEV_CSS_VARS.critical.line }}>
        <strong style={{ color: SEV_CSS_VARS.critical.text }}>Gagal memuat laporan</strong>
        <br />{error}
      </div>
    );
  }

  if (!report) return <p className="py-8 text-sm opacity-60">Memuat…</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Usage Akun Claude Tim</h1>
          <p className="text-xs opacity-60">
            {report.dateKey} · {report.rows.length} akun
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Same periods as the Usage page. The shortest is "1 Hari", not
              "Today": claude.ai answers only through yesterday UTC, so a
              control labelled Today would promise what it cannot deliver. */}
          <div
            className="inline-flex overflow-hidden rounded-lg border"
            style={{ borderColor: "var(--line-soft)" }}
            role="group"
            aria-label="Periode"
          >
            {ACTIVITY_PERIODS.map((p) => {
              const on = p.value === period;
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setPeriod(p.value)}
                  aria-pressed={on}
                  className="px-2.5 py-1.5 text-[11px] font-medium"
                  style={{
                    background: on ? "var(--sev-info-soft)" : "transparent",
                    color: on ? "var(--sev-info-text)" : undefined,
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={collectNow}
            disabled={busy}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-50"
          >
            {busy ? "Mengambil…" : "Ambil sampel sekarang"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {summaryTiles(report).map((t) => {
          const sev = SEV_CSS_VARS[t.tone] || SEV_CSS_VARS.info;
          return (
            <div key={t.key} className="rounded-lg border px-3 py-2.5"
                 style={{ borderColor: "var(--line-soft, rgba(0,0,0,0.08))" }}>
              <div className="text-[10px] uppercase tracking-wider opacity-60">{t.label}</div>
              <div className="text-xl font-semibold tabular-nums" style={{ color: sev.text }}>
                {t.value}
              </div>
              <div className="text-[10px] opacity-60">{t.hint}</div>
            </div>
          );
        })}
      </div>

      {/* Widest lens first: every member, every product. Then Claude Code
          detail, then the usage table — each narrower than the last, so a
          reader never meets the small number before the whole one. */}
      <TeamActivityCard period={period} />

      {/* Web and Desktop use, straight from claude.ai. Placed above the usage
          table because it covers the teammates that table cannot see. */}
      <ClaudeWebCard />

      <CoverageBanner coverage={report.coverage} />

      <RecipientsCard />

      {error ? <p className="text-xs" style={{ color: SEV_CSS_VARS.critical.text }}>{error}</p> : null}

      <UsageTreeTable period={period} />

      <div className="rounded border-l-2 px-3 py-2.5 text-[11px] leading-relaxed opacity-70"
           style={{ borderColor: "var(--line-soft, rgba(0,0,0,0.12))" }}>
        {report.footnotes?.map((f, i) => <div key={i} className="py-0.5">{pageFootnote(f)}</div>)}
      </div>
    </div>
  );
}
