import { handleSteamLogin } from '../_shared/handlers.ts';
import { configFromEnv } from '../_shared/config.deno.ts';

Deno.serve((req) => handleSteamLogin(req, configFromEnv()));
