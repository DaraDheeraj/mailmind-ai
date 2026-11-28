import { Inngest } from "inngest";

/** Single Inngest client. Event/signing keys are read from INNGEST_* env vars by the SDK. */
export const inngest = new Inngest({ id: "mailmind-ai" });
