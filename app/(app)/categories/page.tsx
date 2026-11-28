import type { Metadata } from "next";
import Link from "next/link";
import {
  Briefcase,
  Calendar,
  CreditCard,
  GraduationCap,
  Clock,
  ShieldAlert,
  Tag,
  User,
  AlertTriangle,
  Inbox,
  ArrowRight,
} from "lucide-react";
import { auth } from "@/auth";
import { Card, CardBody, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { getCollections, scoped } from "@/lib/db/collections";
import { ObjectId } from "mongodb";
import { EMAIL_CATEGORIES, type EmailCategory } from "@/constants";

export const metadata: Metadata = { title: "Categories" };
export const dynamic = "force-dynamic";

const CATEGORY_META: Record<
  EmailCategory,
  { description: string; icon: any; color: string }
> = {
  Important: {
    description: "Urgent notices, critical account warnings, and security alerts.",
    icon: ShieldAlert,
    color: "text-signal",
  },
  Deadlines: {
    description: "Emails with impending cut-offs, due dates, and time constraints.",
    icon: Clock,
    color: "text-caution",
  },
  "Jobs & Career": {
    description: "Recruiter outreach, job applications, interview schedules, and offers.",
    icon: Briefcase,
    color: "text-blue-500",
  },
  Education: {
    description: "Course assignments, syllabi, college announcements, and grades.",
    icon: GraduationCap,
    color: "text-emerald-500",
  },
  Meetings: {
    description: "Calendar invitations, meeting reschedules, and call agendas.",
    icon: Calendar,
    color: "text-purple-500",
  },
  Finance: {
    description: "Billing receipts, bank statements, invoices, and payment confirmations.",
    icon: CreditCard,
    color: "text-emerald-600",
  },
  Promotions: {
    description: "Marketing discounts, store coupons, sales newsletters, and deals.",
    icon: Tag,
    color: "text-amber-500",
  },
  Personal: {
    description: "Conversations with family, friends, celebrations, and personal updates.",
    icon: User,
    color: "text-indigo-500",
  },
  Spam: {
    description: "Unsolicited bulk mail, lottery claims, and suspicious messages.",
    icon: AlertTriangle,
    color: "text-red-500",
  },
  General: {
    description: "Standard updates, general inquiries, and miscellaneous messages.",
    icon: Inbox,
    color: "text-muted",
  },
};

export default async function CategoriesPage() {
  const session = await auth();
  const userId = new ObjectId(session!.user.id);

  const { analysis } = await getCollections();

  // Aggregate category counts for the user
  const categoryCounts = await analysis
    .aggregate([
      { $match: scoped(userId, { status: "complete" }) },
      { $group: { _id: "$category", count: { $sum: 1 } } },
    ])
    .toArray();

  const countMap = new Map<string, number>();
  for (const item of categoryCounts) {
    if (item._id) countMap.set(item._id, item.count);
  }

  return (
    <>
      <PageHeader
        title="Email Categories"
        description="Browse synchronized emails automatically classified across 10 specialized intelligence categories."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {EMAIL_CATEGORIES.map((cat) => {
          const meta = CATEGORY_META[cat];
          const Icon = meta.icon;
          const count = countMap.get(cat) || 0;

          return (
            <Link
              key={cat}
              href={`/inbox?category=${encodeURIComponent(cat)}`}
              className="block group"
            >
              <Card className="h-full transition-all group-hover:border-accent/50 group-hover:shadow-sm">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <div className="flex items-center gap-2.5">
                    <div className={`p-2 rounded-md bg-ink/5 ${meta.color}`}>
                      <Icon className="size-5" />
                    </div>
                    <CardTitle className="text-sm font-semibold">{cat}</CardTitle>
                  </div>
                  <Badge tone={count > 0 ? "accent" : "neutral"} className="text-xs">
                    {count} {count === 1 ? "email" : "emails"}
                  </Badge>
                </CardHeader>
                <CardBody className="pt-0">
                  <CardDescription className="text-xs text-muted leading-relaxed min-h-[36px]">
                    {meta.description}
                  </CardDescription>
                  <div className="mt-4 flex items-center text-xs text-accent font-medium gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <span>View messages</span>
                    <ArrowRight className="size-3" />
                  </div>
                </CardBody>
              </Card>
            </Link>
          );
        })}
      </div>
    </>
  );
}
