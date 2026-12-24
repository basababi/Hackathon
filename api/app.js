// Tells an installed app whether its store has a newer version. Needs no account and no database.
import { appUpdate, endpoint, reply } from '../server/http.js';

export default endpoint({ GET: async request => reply(appUpdate(request)) }, { anyVersion: true });
