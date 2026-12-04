import { createHandler } from './api.mjs';
import WebSocket from 'npm:ws@8.23.1';

// Supabase's deployed Deno 2.1 compatibility runtime lacks native WebSocket
// header options. Keep authorization on the server via the pinned Node adapter.
Deno.serve(createHandler((name: string) => Deno.env.get(name), fetch, false,
  (url: string, options: {headers: Record<string,string>}) => new WebSocket(url, options)));
