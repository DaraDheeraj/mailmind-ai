import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

/** Honest placeholder for routes whose functionality belongs to a later phase. */
export function ComingSoon({ title, description, phase }: { title: string; description: string; phase: string }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <EmptyState title="Not available yet" description={`This feature is built in ${phase}. Nothing is shown here until real data exists.`} />
    </>
  );
}
