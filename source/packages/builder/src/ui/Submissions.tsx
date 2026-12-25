/**
 * The latest submissions, newest first: enough to see answers arriving without leaving the builder.
 * Each column is headed as in exports: the question's Column title, or the question.
 */
import { useEffect, useState } from "react";
import type { FormDefinition } from "@seaforms/core";
import type { SeaformsApi, Submission } from "../api.ts";
import { fields } from "../model.ts";
import { IconButton, RefreshIcon } from "./controls.tsx";

const when = (iso: string) => {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "–";
  if (Array.isArray(v)) return v.map(show).join(", ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "object") return Object.values(v as Record<string, unknown>).map(show).join(" ");
  return String(v);
}

export function Submissions({ api, formId, def }: { api: SeaformsApi; formId: string; def: FormDefinition }) {
  const [rows, setRows] = useState<Submission[] | null>(null);
  const [error, setError] = useState("");
  const load = () => { setError(""); api.submissions(formId, 25).then(setRows, (e: unknown) => setError(e instanceof Error ? e.message : String(e))); };
  useEffect(load, [api, formId]);
  const cols = [...fields(def)].filter((f) => !["hidden", "payment", "consent"].includes(f.type)).slice(0, 4);
  return (
    <div className="sfb-page">
      <div className="sfb-page-head">
        <h2>Submissions</h2>
        <IconButton label="Refresh" onClick={load}><RefreshIcon /></IconButton>
      </div>
      {error && <p className="sfb-error">{error}</p>}
      {rows === null && !error && <p className="sfb-muted">Loading…</p>}
      {rows?.length === 0 && <p className="sfb-note">Nothing yet. Answers show here as soon as someone sends the form.</p>}
      {rows && rows.length > 0 && (
        <div className="sfb-table-wrap">
          <table>
            <thead><tr>{cols.map((c) => <th key={c.key} title={c.label}>{c.dataLabel || c.label}</th>)}<th>When</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  {cols.map((c) => <td key={c.key} title={show(r.answers?.[c.key])}>{r.labels?.[c.key] ?? show(r.answers?.[c.key])}</td>)}
                  <td className="sfb-muted">{when(r.createdAt)} {r.test && <span className="sfb-badge">test</span>} {r.spam && <span className="sfb-badge">spam</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
