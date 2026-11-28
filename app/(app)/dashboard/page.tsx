import type { Metadata } from "next";
import Link from "next/link";
import { Check, Circle } from "lucide-react";
import { auth } from "@/auth";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getCollections, scoped } from "@/lib/db/collections";
import { pingDb } from "@/lib/db/mongodb";
import { ObjectId } from "mongodb";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await auth();
  const userId = new ObjectId(session!.user.id);
  const dbUp = await pingDb();
  let accountCount: number | null = null;
  if (dbUp) {
    const { accounts } = await getCollections();
    accountCount = await accounts.countDocuments(scoped(userId, { status: { $ne: "disconnected" } }));
  }

  const steps = [
    { label: "Signed in", done: true, note: session!.user.email ?? "" },
    { label: "Database connected", done: dbUp, note: dbUp ? "MongoDB Atlas reachable" : "Cannot reach MongoDB Atlas. Check MONGODB_URI and Network Access." },
    { label: "Email account connected", done: (accountCount ?? 0) > 0, note: "Provider connections arrive in Phase 2." },
  ];

  return (
    <>
      <PageHeader title="Overview" description="Workspace status. Inbox analytics appear once mail has been synced." />
      <Card>
        <CardHeader><CardTitle>Setup status</CardTitle></CardHeader>
        <CardBody>
          <ul className="space-y-3">
            {steps.map((s) => (
              <li key={s.label} className="flex items-start gap-3">
                {s.done ? <Check className="mt-0.5 size-4 text-accent" aria-label="Done" /> : <Circle className="mt-0.5 size-4 text-muted" aria-label="Not done" />}
                <div>
                  <p className="text-sm font-medium">{s.label}</p>
                  {s.note ? <p className="text-sm text-muted">{s.note}</p> : null}
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm text-muted">
            Manage your workspace in <Link href="/settings" className="text-accent underline underline-offset-2">Settings</Link>.
          </p>
        </CardBody>
      </Card>
    </>
  );
}
