"use client";

import { Fragment, useEffect, useState } from "react";
import { SEV_CSS_VARS } from "@/lib/monitoring/tokens";
import { FOOTNOTES } from "@/lib/monitoring/report/buildReport";
import { rowCells, emptyMessage } from "./usageTreeView";

/**
 * Gateway usage over the selected period, workspace -> account. Workspace rows
 * start collapsed.
 */
export default function UsageTreeTable({ period }) {
  const [result, setResult] = useState(null);
  const [expanded, setExpanded] = useState(() => new Set());

  useEffect(() => {
    // A slow answer for the previous period must not overwrite the current one.
    let stale = false;
    (async () => {
      try {
        const res = await fetch(`/api/monitoring/usage-tree?period=${period}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        if (!stale) setResult({ period, data });
      } catch (e) {
        if (!stale) setResult({ period, error: e.message });
      }
    })();
    return () => { stale = true; };
  }, [period]);

  const toggle = (id) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const current = result?.period === period ? result : null;
  const tree = current?.data;
  const message = tree ? emptyMessage(tree) : null;

  return (
    <section>
      <h2 className="text-sm font-semibold">Pemakaian selama rentang (lewat Dakara Router)</h2>
      <p className="text-[11px] opacity-60">
        Total request, units, dan estimasi biaya pada periode terpilih, bukan kuota saat ini.
        {tree ? ` Angka ${tree.startDate} s/d ${tree.endDate} (${tree.days} hari).` : ""}
      </p>

      {!current ? <p className="py-6 text-sm opacity-60">Memuat pemakaian…</p> : null}
      {current?.error ? (
        <p className="mt-2 text-xs" style={{ color: SEV_CSS_VARS.critical.text }}>
          Gagal memuat pemakaian: {current.error}
        </p>
      ) : null}
      {message ? <p className="py-3 text-sm opacity-60">{message}</p> : null}

      {tree?.workspaces.length ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b-2 border-black/10 dark:border-white/10">
                <Th>Workspace / Akun</Th>
                <Th right>Request</Th>
                <Th right>Units</Th>
                <Th right>Est. biaya API</Th>
              </tr>
            </thead>
            <tbody>
              {tree.workspaces.map((w) => {
                // A null id is a legitimate group, so fall back to the name.
                const key = w.id ?? w.name;
                const open = expanded.has(key);
                return (
                  <Fragment key={key}>
                    <tr className="border-b border-black/5 dark:border-white/5">
                      <Td>
                        <button
                          type="button"
                          onClick={() => toggle(key)}
                          aria-expanded={open}
                          className="font-semibold"
                        >
                          <span aria-hidden="true" className="inline-block w-4 opacity-60">
                            {open ? "▾" : "▸"}
                          </span>
                          {w.name}
                        </button>
                      </Td>
                      <NumberCells node={w} />
                    </tr>
                    {open
                      ? w.accounts.map((a) => (
                        <tr key={a.connectionId} className="border-b border-black/5 dark:border-white/5">
                          <Td><span className="pl-8">{a.account}</span></Td>
                          <NumberCells node={a} />
                        </tr>
                      ))
                      : null}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-black/10 font-semibold dark:border-white/10">
                <Td>TOTAL</Td>
                {/* totals are numbers even when nothing was measured. */}
                <NumberCells node={{ ...tree.totals, measurable: tree.totals.requests > 0 }} />
              </tr>
            </tfoot>
          </table>
        </div>
      ) : null}

      <div
        className="mt-3 rounded border-l-2 px-3 py-2.5 text-[11px] leading-relaxed opacity-70"
        style={{ borderColor: "var(--line-soft, rgba(0,0,0,0.12))" }}
      >
        {FOOTNOTES.slice(0, 2).map((f) => <div key={f} className="py-0.5">{f}</div>)}
      </div>
    </section>
  );
}

function NumberCells({ node }) {
  const cells = rowCells(node);
  return (
    <>
      <Td right>{cells.requests}</Td>
      <Td right>{cells.units}</Td>
      <Td right>{cells.cost}</Td>
    </>
  );
}

function Th({ children, right }) {
  return (
    <th className={`whitespace-nowrap px-2.5 py-2 text-[10px] font-semibold uppercase tracking-wider opacity-60 ${right ? "text-right" : "text-left"}`}>
      {children}
    </th>
  );
}

function Td({ children, right }) {
  return (
    <td className={`whitespace-nowrap px-2.5 py-2.5 align-middle ${right ? "text-right tabular-nums" : "text-left"}`}>
      {children}
    </td>
  );
}
