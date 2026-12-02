// The report as a plain-text alternative part.
//
// Some corporate clients render only this part, so the whole report has to
// survive here — same rows, same labels, same caveats as the HTML. Column
// labels are shared with renderHtml.js via WINDOW_LABELS in buildReport.js,
// so the two parts of one email cannot disagree.

import { summaryNarrative, readingGuide, limitations } from "./narrative.js";
import { isRouted } from "../sourceLabel.js";

const NA = "tak terukur";
const NO_WINDOW = "tidak ada";

const fmtNum = (n) =>
  n == null ? NA : new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(n);

const fmtUsd = (n) =>
  n == null ? NA : `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`;

function fmtTime(iso, timeZone) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  // The report's own timezone, not UTC: a 23:00 Jakarta reset printed as
  // "16:00Z" made the email disagree with the dashboard beside it.
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone, hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(d);
  } catch {
    return d.toISOString().slice(11, 16);
  }
}

function windowKeys(rows) {
  const seen = [];
  for (const r of rows) for (const w of r.windows) if (!seen.includes(w.key)) seen.push(w.key);
  const rank = (k) => (k === "session (5h)" ? 0 : k === "weekly (7d)" ? 1 : 2);
  return seen.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function labelOf(rows, key) {
  for (const r of rows) {
    const w = r.windows.find((x) => x.key === key);
    if (w) return w.label;
  }
  return key;
}

// Pads to a fixed width so the table aligns in a monospaced client. Overlong
// values are truncated rather than breaking the column.
/**
 * A chart in fixed-width text.
 *
 * One row per day rather than a horizon of block characters: the plain-text
 * part is read in clients that reflow lines and substitute fonts, where a
 * single-line sparkline collapses into noise. Rows survive both.
 *
 * Only the last `limit` days: a 30-row block ahead of the tables would push
 * them below the fold in a phone client.
 */
function chartLines(points, { label, fmt = (v) => String(v), limit = 14, width = 24, valueKey = "value" } = {}) {
  // The two series name their value differently (`value` vs `costUsd`), so
  // the key is explicit: defaulting to one of them silently draws an empty
  // chart for the other, which reads as "nobody spent anything".
  const rows = (points || [])
    .filter((p) => p && p.date)
    .slice(-limit)
    .map((p) => ({ date: p.date, value: Number(p[valueKey]) || 0 }));
  if (!rows.length) return [];

  const max = Math.max(1, ...rows.map((p) => p.value));
  const out = ["", `${label} (${rows.length} hari terakhir, puncak ${fmt(max)})`];
  for (const p of rows) {
    const v = Number(p.value) || 0;
    // A zero day draws no bar but still prints its row, so a quiet day reads
    // as quiet rather than as missing data.
    const n = v > 0 ? Math.max(1, Math.round((v / max) * width)) : 0;
    out.push(`  ${p.date}  ${"#".repeat(n).padEnd(width)}  ${fmt(v)}`);
  }
  return out;
}

/**
 * Wraps prose to `width`, since the plain-text part is read in clients that
 * do not reflow and a 200-column sentence becomes one unreadable line.
 */
function wrap(text, width = 76, indent = "  ", hangIndent = null) {
  // Only the FIRST line carries the bullet; continuations align under it.
  // Repeating "- " on every wrapped line turns one point into several, which
  // is how a caveat gets read as a list of unrelated claims.
  const hang = hangIndent ?? " ".repeat(indent.length);
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  const prefix = () => (lines.length === 0 ? indent : hang);
  for (const w of words) {
    if (line && (prefix() + line + " " + w).length > width) {
      lines.push(prefix() + line);
      line = w;
    } else {
      line = line ? `${line} ${w}` : w;
    }
  }
  if (line) lines.push(prefix() + line);
  return lines;
}

function pad(value, width, right = false) {
  const s = String(value ?? "");
  const t = s.length > width ? s.slice(0, width - 1) + "…" : s;
  return right ? t.padStart(width) : t.padEnd(width);
}

/**
 * @param {object} report from buildReport()
 * @returns {string}
 */
export function renderReportText(report) {
  const rows = report?.rows || [];
  const keys = windowKeys(rows);
  const s = report?.summary || {};
  const tz = report?.timeZone || "Asia/Jakarta";
  const c = report?.coverage || {};

  // Window columns size to their widest label (per-model names like
  // "Mingguan opus 7h" overflow a fixed 12), with a floor for the values.
  const windowWidth = Math.max(13, ...keys.map((k) => labelOf(rows, k).length));
  // source is 13 wide so "Dakara Router" fits: pad() truncates with an
  // ellipsis, and a clipped product name reads as a different product.
  const W = { account: 26, profile: 10, provider: 9, source: 13, window: windowWidth, units: 12, cost: 12, reset: 7 };

  const out = [];
  out.push("LAPORAN USAGE CLAUDE TIM");
  out.push(`Tanggal: ${report?.dateKey || "-"}   Akun: ${rows.length}`);
  out.push("");

  // The finding, up front: a reader who stops after two sentences should
  // still leave with it rather than with only a table.
  const lead = summaryNarrative(report);
  if (lead.length) {
    for (const line of lead) out.push(...wrap(line));
    out.push("");
  }

  out.push(
    s.atRiskCount > 0
      ? `RINGKASAN: ${s.atRiskCount} akun di atas 90% kuota.`
      : "RINGKASAN: tidak ada akun mendekati limit."
  );
  out.push(
    `  ${s.measuredCount || 0} akun terukur lewat Dakara Router, ${s.unmeasuredCount || 0} hanya kuota.`
  );
  if (s.limitDaysThisWeek) {
    out.push(`  Limit tercapai pada ${s.limitDaysThisWeek} hari dalam 7 hari terakhir.`);
  }
  if (s.failedReadCount) out.push(`  ${s.failedReadCount} akun gagal dibaca.`);

  out.push(
    `  Cakupan sampling: ${c.samplesTaken || 0}/${c.samplesExpected || 0} sampel` +
      (c.partial
        ? ` (${Math.round(c.percent || 0)}%) — belum penuh, angka tren kemungkinan lebih rendah dari kenyataan.`
        : ".")
  );
  out.push("");

  const header =
    pad("Akun", W.account) +
    "  " + pad("Profil", W.profile) +
    "  " + pad("Provider", W.provider) +
    "  " + pad("Sumber", W.source) +
    keys.map((k) => "  " + pad(labelOf(rows, k), W.window)).join("") +
    "  " + pad("Units", W.units, true) +
    "  " + pad("Est. USD", W.cost, true) +
    "  " + pad("Reset", W.reset);
  out.push(header);
  out.push("-".repeat(header.length));

  if (!rows.length) {
    out.push("(belum ada data snapshot)");
  } else {
    for (const r of rows) {
      out.push(
        pad(r.email || r.account, W.account) +
          "  " + pad(r.profile || "-", W.profile) +
          "  " + pad(r.provider || "-", W.provider) +
          // Compare against the STORED value, show the product name.
          "  " + pad(isRouted(r.source) ? "Dakara Router" : "Desktop", W.source) +
          keys
            .map((k) => {
              const w = r.windows.find((x) => x.key === k);
              if (!w) return "  " + pad(r.ok ? NO_WINDOW : NA, W.window, true);
              return "  " + pad(`${Math.round(w.percent)}%`, W.window, true);
            })
            .join("") +
          "  " + pad(fmtNum(r.units), W.units, true) +
          "  " + pad(fmtUsd(r.costUsd), W.cost, true) +
          "  " + pad(fmtTime(r.resetAt, tz), W.reset)
      );
      if (!r.ok) {
        out.push(`${" ".repeat(2)}! gagal dibaca: ${r.errorMessage || "tidak diketahui"}`);
      }
    }
  }

  // Org-wide adoption FIRST: it is the widest number, and a reader who meets
  // the Claude Code figure first anchors on a team half the real size.
  const act = report?.claudeWeb?.activity;
  if (act?.overview) {
    const o = act.overview;
    out.push("");
    out.push("ADOPSI TIM (semua produk Claude, dari claude.ai)" + (act.dataAsOf ? `  per ${act.dataAsOf}` : ""));
    out.push(
      `  Kursi terpakai ${o.utilization.value}%   Aktif harian ${o.dau.value}` +
        `   mingguan ${o.wau.value}   bulanan ${o.mau.value} dari ${o.totalMembers} anggota`
    );
    const W3 = { who: 34, chat: 7, msg: 8, cw: 8, code: 7, days: 6 };
    const h3 =
      pad("Anggota", W3.who) +
      "  " + pad("Chat", W3.chat, true) +
      "  " + pad("Pesan", W3.msg, true) +
      "  " + pad("Cowork", W3.cw, true) +
      "  " + pad("Code", W3.code, true) +
      "  " + pad("Hari", W3.days, true);
    out.push(h3);
    out.push("-".repeat(h3.length));
    for (const m of act.members || []) {
      out.push(
        pad(m.email || m.name || "-", W3.who) +
          "  " + pad(fmtNum(m.chats), W3.chat, true) +
          "  " + pad(fmtNum(m.chatMessages), W3.msg, true) +
          "  " + pad(fmtNum(m.coworkSessions), W3.cw, true) +
          "  " + pad(fmtNum(m.codeSessions), W3.code, true) +
          "  " + pad(fmtNum(m.daysActive), W3.days, true)
      );
    }
    out.push(...chartLines(act.series, { label: "  Pengguna aktif harian", fmt: (v) => `${fmtNum(v)} orang` }));

    // What the team DOES with Claude. Session counts alone do not say it, and
    // a manager reads "2.224 operasi file dokumen" differently from "199 sesi".
    const cw = act.cowork;
    if (cw) {
      out.push("");
      out.push("  COWORK" + (cw.dataAsOf ? `, per ${cw.dataAsOf}` : ""));
      const d = (m) => (m?.changePercent == null ? "" : ` (${m.changePercent >= 0 ? "+" : ""}${Math.round(m.changePercent)}%)`);
      out.push(
        `    Sesi/hari ${fmtNum(cw.sessionsPerDay.value)}${d(cw.sessionsPerDay)}` +
          `   Operasi file/hari ${fmtNum(cw.fileOperationsPerDay.value)}${d(cw.fileOperationsPerDay)}`
      );
      out.push(
        `    Edit file/hari ${fmtNum(cw.fileEditsPerDay.value)}${d(cw.fileEditsPerDay)}` +
          `   Anggota pakai Cowork ${cw.usersWithSessionsPercent.value}%${d(cw.usersWithSessionsPercent)}`
      );
    }

    // Top six only: the tail is a long list of single-digit categories that
    // would push the tables below it off a phone screen.
    const cats = act.fileCategories || [];
    if (cats.length) {
      out.push("");
      out.push(
        "  JENIS FILE YANG DISENTUH COWORK" +
          (act.fileOperationTotal ? ` — ${fmtNum(act.fileOperationTotal)} operasi` : "")
      );
      const W4 = { cat: 32, bar: 16, pct: 5 };
      const top = cats.slice(0, 6);
      // Relative to the biggest category, not to 100%: with a long tail
      // nothing reaches a third, and every bar would be the same stub.
      const maxShare = Math.max(...top.map((x) => Number(x.share) || 0), 0.0001);
      for (const x of top) {
        const n = Math.max(1, Math.round(((Number(x.share) || 0) / maxShare) * W4.bar));
        out.push(
          "    " + pad(x.category, W4.cat) +
            "  " + "#".repeat(n).padEnd(W4.bar) +
            "  " + pad(`${Math.round((Number(x.share) || 0) * 100)}%`, W4.pct, true) +
            "  " + fmtNum(x.count)
        );
      }
    }
  } else if (report?.claudeWeb?.activityError) {
    out.push("");
    out.push(`ADOPSI TIM: tidak terbaca — ${report.claudeWeb.activityError}`);
  }

  // Web and Desktop use. Stated even when the read failed: a missing section
  // reads as "the team did nothing there", the costliest misreading here.
  const web = report?.claudeWeb;
  if (web?.summary) {
    const s2 = web.summary;
    out.push("");
    out.push(
      "PEMAKAIAN CLAUDE CODE — biaya per orang (analytics claude.ai)" +
        (web.range ? `  ${web.range.startDate} s/d ${web.range.endDate}` : "")
    );
    out.push(
      `  Est. biaya ${fmtUsd(s2.totalCostUsd)}   Pengguna aktif ${s2.activeUsers}` +
        `   Sesi ${fmtNum(s2.totalSessions)}   Baris ${fmtNum(s2.linesAccepted)}`
    );
    const W2 = { who: 34, cost: 12, avg: 12, sess: 7 };
    const h2 =
      pad("Orang", W2.who) +
      "  " + pad("Est. biaya", W2.cost, true) +
      "  " + pad("Rata2/hari", W2.avg, true) +
      "  " + pad("Sesi", W2.sess, true);
    out.push(h2);
    out.push("-".repeat(h2.length));
    for (const u of web.users || []) {
      out.push(
        pad(u.displayName || u.email || "-", W2.who) +
          "  " + pad(fmtUsd(u.totalCostUsd), W2.cost, true) +
          "  " + pad(fmtUsd(u.avgCostPerDayUsd), W2.avg, true) +
          "  " + pad(fmtNum(u.sessions), W2.sess, true)
      );
    }
    out.push(...chartLines(web.series, { label: "  Biaya harian (estimasi setara API)", fmt: (v) => fmtUsd(v), valueKey: "costUsd" }));
  } else if (web?.error) {
    out.push("");
    out.push(`PEMAKAIAN CLAUDE CODE: tidak terbaca — ${web.error}`);
  }

  const guide = readingGuide(report);
  const limits = limitations(report);
  if (guide.length || limits.length) {
    out.push("");
    out.push("CARA MEMBACA LAPORAN INI");
    for (const g of guide) {
      out.push(`  ${g.heading}`);
      for (const l of g.lines) out.push(...wrap(l, 74, "    - "));
    }
    if (limits.length) {
      out.push("  Yang laporan ini belum bisa jawab");
      for (const l of limits) out.push(...wrap(l, 74, "    - "));
    }
  }

  out.push("");
  out.push("CATATAN");
  for (const f of report?.footnotes || []) out.push(`- ${f}`);

  return out.join("\n");
}
