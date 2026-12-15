import { handleSyncGames } from '../_shared/handlers.ts';
import { configFromEnv } from '../_shared/config.deno.ts';

Deno.serve((req) => handleSyncGames(req, configFromEnv(), fetch));
