import { createHandler } from './api.mjs';

Deno.serve(createHandler((name: string) => Deno.env.get(name)));
