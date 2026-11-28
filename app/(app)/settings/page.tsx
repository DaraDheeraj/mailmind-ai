import type { Metadata } from "next";
import { auth } from "@/auth";
import { Card, CardBody, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getCollections, scoped } from "@/lib/db/collections";
import { ObjectId } from "mongodb";
import { AccountList, type AccountItem } from "@/components/email/account-list";
import { PrivacyControls, type AuditLogItem } from "@/components/settings/privacy-controls";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

interface SettingsPageProps {
  searchParams: Promise<{
    account_connected?: string;
    email?: string;
    error?: string;
  }>;
}

export default async function SettingsPage(props: SettingsPageProps) {
  const session = await auth();
  const user = session!.user;
  const userId = new ObjectId(user.id);

  const searchParams = await props.searchParams;
  let notice: { type: "success" | "error"; message: string } | null = null;

  if (searchParams.account_connected) {
    const emailNotice = searchParams.email ? ` (${searchParams.email})` : "";
    notice = {
      type: "success",
      message: `Successfully connected ${searchParams.account_connected} mailbox${emailNotice}! Initial synchronization has been scheduled.`,
    };
  } else if (searchParams.error) {
    notice = {
      type: "error",
      message: searchParams.error,
    };
  }

  const { accounts, audit } = await getCollections();
  const [rawAccounts, rawAudit] = await Promise.all([
    accounts.find(scoped(userId)).sort({ createdAt: -1 }).toArray(),
    audit.find(scoped(userId)).sort({ at: -1 }).limit(15).toArray(),
  ]);

  const formattedAudit: AuditLogItem[] = rawAudit.map((ev) => ({
    id: ev._id.toString(),
    action: ev.action,
    resource: ev.resource ?? null,
    at: ev.at.toISOString(),
  }));

  const formattedAccounts: AccountItem[] = rawAccounts.map((a) => ({
    id: a._id.toString(),
    provider: a.provider,
    emailAddress: a.emailAddress,
    authType: a.authType,
    status: a.status,
    syncEnabled: a.syncEnabled,
    lastSyncAt: a.lastSyncAt ? a.lastSyncAt.toISOString() : null,
    lastError: a.lastError,
    createdAt: a.createdAt.toISOString(),
  }));

  return (
    <>
      <PageHeader
        title="Settings"
        description="Manage your connected email accounts, profile information, and workspace preferences."
      />
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Connected Email Accounts</CardTitle>
            <CardDescription>
              Connect your email mailboxes to allow MailMind AI to import and analyze messages.
            </CardDescription>
          </CardHeader>
          <CardBody>
            <AccountList initialAccounts={formattedAccounts} notice={notice} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Profile Details</CardTitle>
            <CardDescription>Your authenticated MailMind user identity.</CardDescription>
          </CardHeader>
          <CardBody>
            <dl className="grid gap-3 text-sm sm:grid-cols-[8rem_1fr]">
              <dt className="text-muted">Name</dt>
              <dd className="font-medium">{user.name ?? "Not provided"}</dd>
              <dt className="text-muted">Email</dt>
              <dd className="font-medium">{user.email}</dd>
              <dt className="text-muted">Sign-in Provider</dt>
              <dd className="font-medium">Google Identity</dd>
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Privacy, Data Export &amp; Security</CardTitle>
            <CardDescription>
              Download a portable archive of your data, purge synced mailbox records, or permanently delete your account.
            </CardDescription>
          </CardHeader>
          <CardBody>
            <PrivacyControls initialAuditEvents={formattedAudit} />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
