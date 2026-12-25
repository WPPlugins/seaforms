/**
 * What's left to do after a form went on the page (Webflow: the site's script, #31; Framer: publishing
 * a site that never was), with the one action that does it. It floats over the panel, so it never
 * moves anything, and stays until it's done or closed. It carries the mark of the builder it's about.
 */
import { logos } from "@seaforms/brand/logos";
import { useState } from "react";
import type { SiteNotice } from "./host.ts";

export function SiteNoticeCard({ notice, logo, onChange, onClose }: { notice: SiteNotice; logo: string | undefined; onChange: (next: SiteNotice | null) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!notice.action) return;
    setBusy(true);
    try { onChange(await notice.action.run()); } finally { setBusy(false); }
  };

  return (
    <div className="sfb-notice" role="status" data-notice={notice.tone}>
      <span className="sfb-notice-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: (logo && logos[logo]) ?? "" }} />
      <p className="sfb-notice-text">{notice.text}</p>
      <div className="sfb-notice-actions">
        {notice.action && <button type="button" className="sfb-button sfb-primary" disabled={busy} onClick={() => void run()}>{busy ? notice.action.busy ?? notice.action.label : notice.action.label}</button>}
        {busy && notice.action?.cancel
          ? <button type="button" className="sfb-button sfb-quiet" onClick={() => notice.action!.cancel!()}>Cancel</button>
          : <button type="button" className="sfb-button sfb-quiet" disabled={busy} onClick={onClose}>Not now</button>}
      </div>
    </div>
  );
}
