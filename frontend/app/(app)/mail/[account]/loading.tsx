import "../mail.css";

/** Mailboxes are read live from the mail server, which takes a moment. */
export default function OpeningMailbox() {
  return (
    <div className="mail-loading" role="status">
      <span className="mail-spinner" aria-hidden="true" />
      <p>Opening the mailbox…</p>
      <small className="fine">MailVayu is reading it from the mail server.</small>
    </div>
  );
}
