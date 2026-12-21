import { BODY, FLAP } from "./brand-paths";

/** Branded loading state: the flap lifts away from the envelope. */
export function Loader() {
  return (
    <div className="loader" role="status">
      <svg viewBox="0 0 64 64" width="72" height="72" aria-hidden="true">
        <defs>
          <linearGradient id="lb" x1="0" y1="1" x2="1" y2="0"><stop stopColor="#172554" /><stop offset="1" stopColor="#2563EB" /></linearGradient>
          <linearGradient id="lf" x1="0" y1="1" x2="1" y2="0"><stop stopColor="#2563EB" /><stop offset="1" stopColor="#7C3AED" /></linearGradient>
        </defs>
        <path d={BODY} fill="url(#lb)" />
        <path className="loader-flap" d={FLAP} fill="url(#lf)" />
      </svg>
      <span className="sr">Loading MailVanta</span>
    </div>
  );
}
