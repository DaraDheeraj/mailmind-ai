import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";
import { getCollections } from "@/lib/db/collections";
import { logger } from "@/lib/logger";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    /** Persist/refresh the application user record on every sign-in. */
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google" || !user.email || !account.providerAccountId) return false;
      if (profile && "email_verified" in profile && profile.email_verified === false) return false;
      try {
        const { users } = await getCollections();
        const now = new Date();
        const doc = await users.findOneAndUpdate(
          { authProvider: "google", providerAccountId: account.providerAccountId },
          {
            $set: { email: user.email.toLowerCase(), name: user.name ?? null, image: user.image ?? null, updatedAt: now, lastLoginAt: now },
            $setOnInsert: { authProvider: "google", providerAccountId: account.providerAccountId, createdAt: now },
          },
          { upsert: true, returnDocument: "after" },
        );
        if (!doc) return false;
        user.id = doc._id.toString();
        return true;
      } catch (err) {
        logger.error("auth.signin_failed", { err });
        return false;
      }
    },
    async jwt({ token, user }) {
      if (user?.id) token.userId = user.id; // only present on initial sign-in
      return token;
    },
    async session({ session, token }) {
      if (typeof token.userId === "string") session.user.id = token.userId;
      return session;
    },
  },
});
