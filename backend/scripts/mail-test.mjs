// Sends one test account email through Resend to a single address you type: npm run mail:test -- you@example.com
// Real email is switched on for this command only; the app and the worker keep their own ALLOW_REAL_EMAIL setting.
const to = process.argv[2]?.trim();
if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
  console.error("Usage: npm run mail:test -- you@example.com");
  process.exit(1);
}
if (!process.env.RESEND_API_KEY) {
  console.error("RESEND_API_KEY is empty in backend/.env. Create a key at https://resend.com/api-keys and paste it there.");
  process.exit(1);
}
process.env.ALLOW_REAL_EMAIL = "true";
const { sendAccountMail, appUrl } = await import("../src/mail.ts");
try {
  await sendAccountMail({
    to,
    subject: "Your MailVanta email setup works",
    text: "This is a test from MailVanta. Sign-up, password reset and team invite emails will be sent the same way.",
    button: "Open MailVanta",
    url: appUrl("/"),
    after: "You can ignore this email.",
  });
  console.log(`Sent through Resend from ${process.env.MAIL_FROM}. Check ${to}, including the spam folder.`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
