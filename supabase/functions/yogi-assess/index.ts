// Deploy the new protocol independently so the installed stable client keeps its current API.
import { createHandler } from '../yogi-api/api.mjs';

Deno.serve(createHandler((name: string) => Deno.env.get(name), fetch, true));
