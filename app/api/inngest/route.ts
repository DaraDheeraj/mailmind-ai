import { serve } from "inngest/next";
import { inngest } from "@/workers/client";
import { functions } from "@/workers/system";

export const { GET, POST, PUT } = serve({ client: inngest, functions });
