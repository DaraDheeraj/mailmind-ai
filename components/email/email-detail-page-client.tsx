"use client";

import { useState, useCallback } from "react";
import { EmailDetail, type EmailDetailData } from "./email-detail";

export function EmailDetailPageClient({ initialEmail }: { initialEmail: EmailDetailData }) {
  const [email, setEmail] = useState<EmailDetailData>(initialEmail);

  const handleRefresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/emails/${email.id}`);
      if (res.ok) {
        const data = await res.json();
        setEmail({
          ...data.email,
          analysis: data.analysis,
          tasks: data.tasks || [],
          deadlines: data.deadlines || [],
        });
      }
    } catch {
      // Keep current state on refresh error
    }
  }, [email.id]);

  const handleToggleRead = useCallback(async (id: string, nextIsRead: boolean) => {
    setEmail((prev) => ({ ...prev, isRead: nextIsRead }));
    try {
      const res = await fetch(`/api/emails/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isRead: nextIsRead }),
      });
      if (!res.ok) {
        throw new Error("Failed");
      }
    } catch {
      setEmail((prev) => ({ ...prev, isRead: !nextIsRead }));
    }
  }, []);

  return (
    <EmailDetail
      email={email}
      onRefresh={handleRefresh}
      onToggleRead={handleToggleRead}
      showStandaloneLink={false}
    />
  );
}

