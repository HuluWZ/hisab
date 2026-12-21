// Local development: run `npm run poll`, then message the bot. Stop it before deploying to Netlify.
import { startPolling } from "../src/bot/poller";

await startPolling();
