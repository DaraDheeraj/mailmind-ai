import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";

/** Edge-safe config (no database imports). Used by proxy.ts for route protection. */
const PUBLIC_PREFIXES = ["/login", "/api/auth", "/api/health", "/api/inngest"];

const googleProvider = Google({
  clientId: process.env.AUTH_GOOGLE_ID ?? "",
  clientSecret: process.env.AUTH_GOOGLE_SECRET ?? "",
});

export const authConfig = {
  trustHost: true,
  providers: [googleProvider],
  pages: { signIn: "/login", error: "/login" },
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 14 },
  callbacks: {
    authorized({ auth, request }) {
      const path = request.nextUrl.pathname;
      const isPublic = path === "/" || PUBLIC_PREFIXES.some((p) => path.startsWith(p));
      if (isPublic) {
        // Signed-in users visiting /login go straight to the app.
        if (auth?.user && path.startsWith("/login")) return Response.redirect(new URL("/dashboard", request.nextUrl));
        return true;
      }
      if (auth?.user) return true;
      if (path.startsWith("/api/")) {
        const requestId = crypto.randomUUID();
        return Response.json({ error: { code: "UNAUTHORIZED", message: "Authentication required", requestId } }, { status: 401, headers: { "x-request-id": requestId } });
      }
      return false; // pages: redirect to pages.signIn
    },
  },
} satisfies NextAuthConfig;
