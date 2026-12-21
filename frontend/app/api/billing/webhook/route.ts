import { webhook } from "@mailvanta/backend/billing";

// Razorpay subscription events. The signature is checked against RAZORPAY_WEBHOOK_SECRET before anything changes.
export async function POST(request: Request) {
  const body = await request.text();
  if (body.length > 256 * 1024) return new Response("Too large", { status: 413 });
  const status = await webhook(body, request.headers.get("x-razorpay-signature"), request.headers.get("x-razorpay-event-id")).catch((e) => {
    console.error("Razorpay webhook failed:", (e as { code?: string }).code ?? (e as Error).name);
    return 500;
  });
  return new Response(status === 200 ? "ok" : "rejected", { status });
}
