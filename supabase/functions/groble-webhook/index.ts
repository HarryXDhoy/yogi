import { createSupabase } from "../_shared/supabase.mjs";
import { createWebhook } from "./webhook.mjs";

const env = (name: string) => Deno.env.get(name);
const db = createSupabase(env);
Deno.serve(createWebhook({ env, apply: (args: Record<string, unknown>) => db.rpc("yogi_apply_billing", args) }));
