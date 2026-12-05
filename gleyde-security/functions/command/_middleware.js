/* Guards /command and /command/* (see lib/command/page.js). */
import { guardCommandPage } from "../../lib/command/page.js";

export const onRequest = guardCommandPage;
