import { handleRecordUnlock } from '../_shared/handlers.ts';
import { configFromEnv } from '../_shared/config.deno.ts';

Deno.serve((req) => handleRecordUnlock(req, configFromEnv(), fetch));
