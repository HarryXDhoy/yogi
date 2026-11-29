import { createSupabase } from "../_shared/supabase.mjs";
import { createWebhook } from "./webhook.mjs";

const env = (name: string) => Deno.env.get(name);
const db = createSupabase(env);
Deno.serve(createWebhook({
  env,
  knowsProduct: (product: string) => db.rpc("yogi_known_billing_product", { p_product_id: product }),
  apply: (args: Record<string, unknown>) => db.rpc("yogi_apply_billing", args),
}));
