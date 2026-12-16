import { handleRegisterLocalGames } from '../_shared/handlers.ts';
import { configFromEnv } from '../_shared/config.deno.ts';

Deno.serve((req) => handleRegisterLocalGames(req, configFromEnv(), fetch));
