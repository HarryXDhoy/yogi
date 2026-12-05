import { createSupabase } from '../_shared/supabase.mjs';
import { createPolarWebhook } from './webhook.mjs';

const env = (key) => Deno.env.get(key);
const db = createSupabase(env);

Deno.serve(createPolarWebhook({
  env,
  apply: (args) => db.rpc('yogi_apply_polar_event', args),
}));
