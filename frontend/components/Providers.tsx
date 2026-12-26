export function GmailMark() {
  return (
    <svg viewBox="0 0 32 24" aria-hidden="true">
      <path fill="#4285f4" d="M0 5h7v19H2a2 2 0 0 1-2-2Z" />
      <path fill="#34a853" d="M32 5h-7v19h5a2 2 0 0 0 2-2Z" />
      <path fill="#ea4335" d="M7 2.25 16 9l9-6.75V11l-9 6.75L7 11Z" />
      <path fill="#fbbc04" d="m25 2.25 2-1.5c2.1-1.6 5-.1 5 2.5v2.5L25 11Z" />
      <path fill="#c5221f" d="M7 2.25 5 .75C2.9-.85 0 .65 0 3.25v2.5L7 11Z" />
    </svg>
  );
}

export function MicrosoftMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#f25022" d="M0 0h11.4v11.4H0z" /><path fill="#7fba00" d="M12.6 0H24v11.4H12.6z" />
      <path fill="#00a4ef" d="M0 12.6h11.4V24H0z" /><path fill="#ffb900" d="M12.6 12.6H24V24H12.6z" />
    </svg>
  );
}

/** Email providers supported by the account setup form. */
export function Providers() {
  return (
    <div className="providers wrap">
      <p>Works with</p>
      <ul>
        <li>
          <GmailMark />
          Gmail
        </li>
        <li>
          <MicrosoftMark />
          Microsoft 365
        </li>
        <li>
          <span className="google" aria-label="Google"><span>G</span><span>o</span><span>o</span><span>g</span><span>l</span><span>e</span></span>
          Workspace
        </li>
        <li>
          <span className="zoho" aria-label="Zoho"><span>Z</span><span>O</span><span>H</span><span>O</span></span>
          Mail
        </li>
        <li>
          <svg viewBox="0 0 26 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="2" y="4" width="22" height="16" rx="3" /><path d="m3 6 10 7 10-7" />
          </svg>
          SMTP
        </li>
      </ul>
    </div>
  );
}
