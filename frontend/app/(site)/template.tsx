import "./transition.css";

/**
 * A template remounts on every navigation (unlike the layout), so these entrance animations replay on each page
 * change: a light sweeps across the top, a paper plane crosses the hero, and the hero copy and picture rise in.
 */
export default function SiteTemplate({ children }: { children: React.ReactNode }) {
  return (
    <div className="page-enter">
      <span className="page-sweep" aria-hidden="true" />
      <svg className="page-plane" aria-hidden="true" viewBox="0 0 260 60" width="260" height="60">
        <path d="M0 48 C60 50 110 40 170 30" fill="none" stroke="#2059e8" strokeWidth="2" strokeDasharray="6 7" strokeLinecap="round" opacity=".55" />
        <path d="M176 30 222 12 210 46 200 34 222 12 194 32Z" fill="#2059e8" />
        <path d="m200 34-2 10 6-6Z" fill="#1746c4" opacity=".7" />
      </svg>
      {children}
    </div>
  );
}
