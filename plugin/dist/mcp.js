// src/version.ts
var PLUGIN_VERSION = "0.2.0-preview";

// src/entry/mcp.ts
if (process.argv.slice(2).includes("--version")) {
  process.stdout.write(`cowork-sync mcp ${PLUGIN_VERSION}
`);
}
