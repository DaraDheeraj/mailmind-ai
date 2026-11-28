import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { RagAssistant } from "@/components/chat/rag-assistant";

export const metadata: Metadata = { title: "AI Assistant (RAG)" };

export default function ChatPage() {
  return (
    <>
      <PageHeader
        title="AI Assistant (RAG)"
        description="Ask natural-language questions over your own emails. Every response is grounded in synchronized messages with clickable citations."
      />
      <RagAssistant />
    </>
  );
}
