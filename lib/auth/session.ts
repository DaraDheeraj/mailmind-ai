import { ObjectId } from "mongodb";
import { auth } from "@/auth";
import { unauthorized } from "@/lib/errors";

export interface SessionUser {
  userId: ObjectId;
  email: string | null;
  name: string | null;
}

/** For Route Handlers / server actions: throws 401 when there is no valid session. */
export async function requireUser(): Promise<SessionUser> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id || !ObjectId.isValid(id)) throw unauthorized();
  return { userId: new ObjectId(id), email: session.user.email ?? null, name: session.user.name ?? null };
}
