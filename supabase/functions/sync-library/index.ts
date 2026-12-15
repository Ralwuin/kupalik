import { handleSyncLibrary } from '../_shared/handlers.ts';
import { configFromEnv } from '../_shared/config.deno.ts';

Deno.serve((req) => handleSyncLibrary(req, configFromEnv(), fetch));
