/* The Command Center browser tests only. Same servers as scripts/e2e-all.mjs. */
process.argv.splice(2, process.argv.length, "command");
await import("./e2e-all.mjs");
