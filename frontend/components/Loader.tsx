import { BLUE, BODY, FLAP, SKY } from "./brand-paths";

/** Branded loading state: the flap lifts away from the envelope. */
export function Loader() {
  return (
    <div className="loader" role="status">
      <svg viewBox="112 123 640 480" width="88" height="66" aria-hidden="true">
        <path d={BODY} fill={BLUE} />
        <path className="loader-flap" d={FLAP} fill={SKY} />
      </svg>
      <span className="sr">Loading MailVayu</span>
    </div>
  );
}
