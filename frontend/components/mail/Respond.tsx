"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon";

type Mode = "reply" | "forward" | null;

/**
 * Gmail's buttons under an email: Reply and Forward (the reply box has Reply to all when others were on it). Each opens its box in place, and Discard closes it.
 * The boxes are always on the page (only hidden), so a link to #reply or #forward, like the ones in the toolbar,
 * opens the right one.
 */
export function Respond({ reply, forward, open = null }: { reply?: ReactNode; forward: ReactNode; open?: Mode }) {
  const [mode, setMode] = useState<Mode>(open);
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash;
      if (h === "#reply" && reply) setMode("reply");
      else if (h === "#forward") setMode("forward");
      else return;
      document.getElementById("respond")?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [reply]);
  // Focus the box that was opened, ready to type.
  useEffect(() => {
    if (!mode) return;
    const box = document.querySelector<HTMLElement>(`#respond [data-box="${mode === "forward" ? "forward" : "reply"}"] ${mode === "forward" ? "input[name=to]" : "textarea"}`);
    box?.focus();
  }, [mode]);
  const close = () => { setMode(null); if (window.location.hash) history.replaceState(null, "", window.location.pathname + window.location.search); };
  return (
    <section id="respond" className="respond" data-mode={mode ?? "none"}>
      {!mode && (
        <div className="respond-buttons">
          {reply && <button type="button" className="btn outline" onClick={() => setMode("reply")}><Icon name="reply" size={17} />Reply</button>}
          <button type="button" className="btn outline" onClick={() => setMode("forward")}><Icon name="forward" size={17} />Forward</button>
        </div>
      )}
      {reply && <div data-box="reply" hidden={mode !== "reply"}>{reply}</div>}
      <div data-box="forward" hidden={mode !== "forward"}>{forward}</div>
      {mode && <button type="button" className="link respond-discard" onClick={close}><Icon name="close" size={15} />Discard</button>}
    </section>
  );
}
