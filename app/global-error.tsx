"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: "system-ui, -apple-system, sans-serif",
          padding: "2rem",
          maxWidth: "36rem",
          margin: "4rem auto",
          color: "#0f172a",
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600, marginBottom: "0.75rem" }}>
          MailMind AI hit an unexpected error
        </h1>
        <p style={{ color: "#475569", lineHeight: 1.6, marginBottom: "1rem" }}>
          Something interrupted this request. You can safely reload the application to recover.
        </p>
        {error?.digest && (
          <p style={{ fontSize: "0.75rem", color: "#64748b", marginBottom: "1.25rem" }}>
            Reference ID: <code>{error.digest}</code>
          </p>
        )}
        <button
          onClick={reset}
          style={{
            backgroundColor: "#0f172a",
            color: "#ffffff",
            border: "none",
            borderRadius: "0.5rem",
            padding: "0.625rem 1.25rem",
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          Reload MailMind AI
        </button>
      </body>
    </html>
  );
}
