import { NextRequest, NextResponse } from "next/server";
import { getAdminUser } from "@/lib/admin-guard";
import { diagnoseRecipient, getEmailStatus, reenableEmails, sendTestEmail } from "@/lib/email-diagnostics";

// GET ?q=<name or email>  → recipient diagnosis
// GET ?id=<resend email id> → delivery status of a sent test email
export async function GET(req: NextRequest) {
  if (!await getAdminUser()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);

  try {
    const id = searchParams.get("id");
    if (id) return NextResponse.json({ lastEvent: await getEmailStatus(id) });

    const q = searchParams.get("q")?.trim() ?? "";
    if (q.length < 2) return NextResponse.json({ error: "Enter at least 2 characters" }, { status: 400 });
    return NextResponse.json(await diagnoseRecipient(q));
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

// POST { userId, action: "send" | "reenable" }
export async function POST(req: NextRequest) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json() as { userId?: string; action?: string };
  if (!body.userId) return NextResponse.json({ error: "userId is required" }, { status: 400 });

  try {
    if (body.action === "send") {
      return NextResponse.json(await sendTestEmail(body.userId, admin.email ?? "an admin"));
    }
    if (body.action === "reenable") {
      await reenableEmails(body.userId);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
