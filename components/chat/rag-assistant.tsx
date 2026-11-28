"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Send, Bot, User, Sparkles, Mail, ExternalLink, RefreshCw, PlusCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface ChatCitation {
  emailId: string;
  subject: string;
  sender: string;
  sentAt: string;
  relevanceScore: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  citations?: ChatCitation[];
  hasEvidence?: boolean;
}

const WELCOME_MESSAGE: ChatMessage = {
  role: "assistant",
  content:
    "Hello! I am your MailMind AI Assistant. I answer questions about your schedule, interviews, internships, invoices, and deadlines grounded strictly in your synchronized emails.",
};

const EXAMPLE_QUERIES = [
  "When is my interview?",
  "Find internship emails",
  "What deadlines do I have this week?",
  "Summarize recent invoices and billing notices",
];

export function RagAssistant({ initialMessages }: { initialMessages?: ChatMessage[] }) {
  const [messages, setMessages] = useState<ChatMessage[]>(
    initialMessages && initialMessages.length > 0 ? initialMessages : [WELCOME_MESSAGE]
  );
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(!initialMessages);
  const [conversationId, setConversationId] = useState<string | null>(null);

  useEffect(() => {
    if (initialMessages) return;

    fetch("/api/chat/history")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.conversationId && Array.isArray(data.messages) && data.messages.length > 0) {
          setConversationId(data.conversationId);
          setMessages([
            WELCOME_MESSAGE,
            ...data.messages.map((m: any) => ({
              role: m.role,
              content: m.content,
              citations: m.citations || [],
            })),
          ]);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingHistory(false));
  }, [initialMessages]);

  const handleNewChat = () => {
    setConversationId(null);
    setMessages([WELCOME_MESSAGE]);
  };

  const handleSend = async (questionText?: string) => {
    const textToSend = (questionText ?? input).trim();
    if (!textToSend || loading) return;

    const userMsg: ChatMessage = { role: "user", content: textToSend };
    setMessages((prev) => [...prev, userMsg]);
    if (!questionText) setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: textToSend,
          conversationId: conversationId || undefined,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.conversationId) setConversationId(data.conversationId);

        const botMsg: ChatMessage = {
          role: "assistant",
          content: data.answer,
          citations: data.citations || [],
          hasEvidence: data.hasEvidence,
        };
        setMessages((prev) => [...prev, botMsg]);
      } else {
        const err = await res.json().catch(() => null);
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `Error: ${err?.error?.message || "Failed to retrieve grounded answer"}`,
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: "Network error connecting to MailMind RAG service.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-[700px] rounded-lg border border-line bg-surface overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-paper">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-md bg-accent/15 text-accent">
            <Sparkles className="size-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold">Grounded Email Knowledge Assistant</h2>
            <p className="text-[11px] text-muted">
              Answers synthesized strictly from authorized email vectors with citations
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone="accent" className="text-xs hidden sm:inline-flex">
            Atlas Vector Search
          </Badge>
          <Button
            size="sm"
            variant="ghost"
            onClick={handleNewChat}
            className="h-7 px-2.5 text-xs gap-1"
            title="Start a new conversation"
          >
            <PlusCircle className="size-3.5" />
            New Chat
          </Button>
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
        {loadingHistory && (
          <div className="text-xs text-muted flex items-center gap-2">
            <RefreshCw className="size-3.5 animate-spin text-accent" />
            <span>Loading recent conversation...</span>
          </div>
        )}

        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`flex items-start gap-3 ${
              m.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            {m.role === "assistant" && (
              <div className="size-8 rounded-full bg-accent/15 text-accent flex items-center justify-center shrink-0">
                <Bot className="size-4" />
              </div>
            )}

            <div
              className={`max-w-[85%] sm:max-w-[75%] rounded-lg p-3.5 text-sm leading-relaxed ${
                m.role === "user"
                  ? "bg-accent text-accent-ink"
                  : "bg-paper border border-line text-ink"
              }`}
            >
              <p className="whitespace-pre-wrap">{m.content}</p>

              {/* Citations Box */}
              {m.citations && m.citations.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-line/60 space-y-1.5">
                  <p className="text-[11px] font-semibold text-muted uppercase tracking-wider flex items-center gap-1">
                    <Mail className="size-3 text-accent" /> Source Citations ({m.citations.length})
                  </p>
                  <div className="space-y-1">
                    {m.citations.map((cite, cIdx) => (
                      <Link
                        key={cIdx}
                        href={`/inbox/${cite.emailId}`}
                        className="flex items-center justify-between gap-2 p-1.5 rounded bg-surface border border-line hover:border-accent/50 text-xs transition-colors group"
                      >
                        <div className="truncate flex-1">
                          <span className="font-mono text-[10px] text-accent mr-1.5">
                            [{cIdx + 1}]
                          </span>
                          <span className="font-medium text-ink group-hover:text-accent">
                            {cite.subject}
                          </span>
                          <span className="text-[11px] text-muted ml-2">
                            • {cite.sender} ({new Date(cite.sentAt).toLocaleDateString()})
                          </span>
                        </div>
                        <ExternalLink className="size-3 text-muted shrink-0 group-hover:text-accent" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {m.role === "user" && (
              <div className="size-8 rounded-full bg-ink/10 text-ink flex items-center justify-center shrink-0">
                <User className="size-4" />
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-3 text-muted text-xs">
            <div className="size-8 rounded-full bg-accent/15 text-accent flex items-center justify-center">
              <RefreshCw className="size-4 animate-spin" />
            </div>
            <span>Retrieving relevant emails &amp; synthesizing grounded answer...</span>
          </div>
        )}
      </div>

      {/* Suggested Query Chips */}
      {messages.length <= 2 && (
        <div className="px-4 py-2 border-t border-line/50 bg-paper/50 flex flex-wrap gap-1.5">
          {EXAMPLE_QUERIES.map((q, i) => (
            <button
              key={i}
              onClick={() => handleSend(q)}
              className="text-xs bg-surface border border-line px-2.5 py-1 rounded-full text-muted hover:text-ink hover:border-accent/50 transition-colors"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Input Area */}
      <div className="p-3 border-t border-line bg-paper flex items-center gap-2">
        <input
          type="text"
          aria-label="Ask a question about your emails"
          placeholder="Ask a question (e.g. 'When is my interview?', 'Find internship emails')..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          disabled={loading}
          className="flex-1 bg-surface border border-line rounded-md px-3.5 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
        />
        <Button
          onClick={() => handleSend()}
          disabled={loading || !input.trim()}
          variant="primary"
          className="gap-1.5 text-xs h-9"
        >
          <Send className="size-3.5" />
          <span>Ask</span>
        </Button>
      </div>
    </div>
  );
}
