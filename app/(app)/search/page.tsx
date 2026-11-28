import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { SearchView } from "@/components/search/search-view";

export const metadata: Metadata = { title: "Semantic Search" };

export default function SearchPage() {
  return (
    <>
      <PageHeader
        title="Semantic Search"
        description="Search your email messages by concept and meaning rather than rigid keyword matching."
      />
      <SearchView />
    </>
  );
}
