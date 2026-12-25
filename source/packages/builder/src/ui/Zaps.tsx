/**
 * The Zaps receiving this form's submissions (api.md §8.12), under Apps in Integrations, so a Zap
 * someone left behind can't take them unnoticed. Each says who set it up. Anyone who can edit the
 * form can remove one, in the app and in every builder panel.
 */
import { useCallback, useEffect, useState } from "react";
import { SignedOut, type FormHook, type SeaformsApi } from "../api.ts";
import { Button, Setting } from "./controls.tsx";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export function Zaps({ api, formId, onSignedOut }: { api: Pick<SeaformsApi, "hooks" | "removeHook" | "me">; formId: string; onSignedOut: () => void }) {
  const [zaps, setZaps] = useState<FormHook[] | null>(null);
  const [canRemove, setCanRemove] = useState(false);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState("");

  const load = useCallback(() => {
    api.hooks(formId).then((list) => { setZaps(list); setFailed(false); }, (e: unknown) => { if (e instanceof SignedOut) onSignedOut(); else setFailed(true); });
  }, [api, formId, onSignedOut]);
  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);
  useEffect(() => {
    api.me().then((me) => setCanRemove(!!me.scopes?.includes("forms:write")), () => setCanRemove(false));
  }, [api]);

  const remove = async (id: string) => {
    setRemoving(true);
    setProblem("");
    try {
      await api.removeHook(id);
      setZaps((list) => (list ?? []).filter((z) => z.id !== id));
      setAsking(null);
    } catch (e) {
      if (e instanceof SignedOut) return onSignedOut();
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setRemoving(false);
    }
  };

  if (failed) return <p className="sfb-group-note">Couldn’t load the Zaps on this form. <button type="button" className="sfb-link" onClick={load}>Try again</button></p>;
  if (!zaps?.length) return null;
  return (
    <>
      {zaps.map((z) => (
        <Setting key={z.id} logo="zapier" title="Zap" description={`Set up by ${z.connectedBy ? z.connectedBy.name || z.connectedBy.email : "someone no longer here"}, ${day(z.createdAt)}. Sends to ${new URL(z.url).host}.`}>
          {asking === z.id
            ? (
              <div role="alertdialog" aria-label="Remove this Zap?">
                <p className="sfb-setting-desc">It stops getting this form’s submissions. The Zap stays in Zapier until you turn it off there.</p>
                {problem && <p role="alert" className="sfb-error">{problem}</p>}
                <Button kind="danger" busy={removing} onClick={() => void remove(z.id)}>Remove</Button>{" "}
                <Button onClick={() => { setAsking(null); setProblem(""); }}>Keep</Button>
              </div>
            )
            : canRemove ? <Button onClick={() => { setAsking(z.id); setProblem(""); }}>Remove</Button> : <span />}
        </Setting>
      ))}
    </>
  );
}
