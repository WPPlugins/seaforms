/**
 * One picture, for an answer or a picture block: chosen from the computer (made smaller here, then
 * kept on files.seaforms.io) or at a web address. Once there's one: what it looks like, with
 * Replace and Remove.
 */
import { useEffect, useRef, useState } from "react";
import type { Trip } from "../arriving.ts";
import type { Picture } from "../model.ts";
import { LONGEST, PICTURE_TYPES, pictureAddress, PictureError, type Pictures } from "../pictures.ts";
import { ApiProblem } from "../api.ts";
import { Button, Text } from "./controls.tsx";

type State = { at: "ready" } | { at: "address"; text: string; why?: string } | { at: "sending"; what: string } | { at: "failed"; why: string; again?: () => void };

export function PicturePicker({ pictures, value, name, size, onStart, onPick, onLost, onRemove, onCancel }: {
  pictures: Pictures;
  value: Picture | undefined;
  /** What it's a picture of, for the buttons' names: "Picture for Red". */
  name: string;
  size: keyof typeof LONGEST;
  /** One's been asked for: it arrives at `onPick` in a moment, when things may have moved, with this. */
  onStart?: () => Trip;
  onPick: (p: Picture, trip?: Trip) => void;
  /** It didn't come, and this isn't here any more to say so. */
  onLost?: (why: string) => void;
  onRemove: () => void;
  /** There's a way out of choosing one at all, where it's for something new. */
  onCancel?: () => void;
}) {
  const [state, setState] = useState<State>({ at: "ready" });
  const [note, setNote] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const shown = useRef(true);
  // Where it goes is as it is when it arrives: the answer may have been renamed meanwhile.
  const put = useRef(onPick);
  put.current = onPick;
  const lost = useRef(onLost);
  lost.current = onLost;
  useEffect(() => { shown.current = true; return () => { shown.current = false; }; }, []);

  /** Gets one and puts it in, even if another question has been picked meanwhile. */
  const get = async (what: string, from: () => Promise<Picture & { still?: boolean }>, address?: string) => {
    setNote("");
    const trip = onStart?.();
    setState({ at: "sending", what });
    try {
      const { still, ...picture } = await from();
      put.current(picture, trip);
      if (!shown.current) return;
      setState({ at: "ready" });
      if (still) setNote("It was moving, so it's a still picture now.");
    } catch (e) {
      const why = e instanceof PictureError || e instanceof ApiProblem ? e.message : "That didn't work.";
      trip?.lost();
      if (!shown.current) return lost.current?.(why);
      // Trying again only helps when it's the sending that failed.
      setState(address !== undefined ? { at: "address", text: address, why } : { at: "failed", why, ...(e instanceof PictureError ? {} : { again: () => void get(what, from) }) });
    }
  };
  const send = (f: File | undefined) => { if (f) void get("Adding the picture…", () => pictures.add(f, LONGEST[size])); };
  const use = (text: string) => {
    const a = pictureAddress(text);
    if ("why" in a) return setState({ at: "address", text, why: a.why });
    void get("Loading the picture…", () => pictures.measure(a.url), text);
  };
  const busy = state.at === "sending";

  return (
    <div className="sfb-picture" role="group" aria-label={name}>
      {value && <img className="sfb-picture-thumb" src={value.url} width={value.width} height={value.height} alt="" />}
      <input ref={file} type="file" accept={PICTURE_TYPES.join(",")} aria-label={`${name}: choose a file`} hidden onChange={(e) => { send(e.target.files?.[0]); e.target.value = ""; }} />
      {state.at === "address" ? (
        <div className="sfb-picture-address" onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement && state.text.trim()) { e.preventDefault(); use(state.text); } }}>
          <Text ariaLabel={`${name}: web address`} placeholder="https://" mono autoFocus invalid={!!state.why} value={state.text} onChange={(text) => setState({ at: "address", text })} />
          <span className="sfb-picture-actions">
            <Button onClick={() => use(state.text)} disabled={!state.text.trim()}>Use this picture</Button>
            <button type="button" className="sfb-link" onClick={() => setState({ at: "ready" })}>Cancel</button>
          </span>
        </div>
      ) : (
        <span className="sfb-picture-actions">
          <Button onClick={() => file.current?.click()} disabled={busy}>{value ? "Replace" : "Choose a picture"}</Button>
          <button type="button" className="sfb-link" disabled={busy} onClick={() => { setNote(""); setState({ at: "address", text: "" }); }}>Use a web address</button>
          {value && <button type="button" className="sfb-link sfb-link-danger" aria-label="Remove picture" disabled={busy} onClick={() => { setNote(""); setState({ at: "ready" }); onRemove(); }}>Remove</button>}
          {onCancel && <button type="button" className="sfb-link" onClick={onCancel}>Cancel</button>}
        </span>
      )}
      <span role="status" className="sfb-picture-said">
        {busy && <span className="sfb-hint">{state.what}</span>}
        {note && <span className="sfb-hint">{note}</span>}
        {state.at === "address" && state.why && <span className="sfb-values-error">{state.why}</span>}
        {state.at === "failed" && <span className="sfb-values-error">{state.why} {state.again && <button type="button" className="sfb-link" onClick={state.again}>Try again</button>}</span>}
      </span>
    </div>
  );
}
