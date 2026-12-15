import { handleSteamCallback } from '../_shared/handlers.ts';
import { configFromEnv } from '../_shared/config.deno.ts';

Deno.serve((req) => handleSteamCallback(req, configFromEnv(), fetch));
