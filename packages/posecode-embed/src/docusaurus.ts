/**
 * Docusaurus plugin: renders ```posecode code blocks as live players.
 *
 *   // docusaurus.config.js
 *   plugins: ["posecode-embed/docusaurus"]
 */

import { fileURLToPath } from "node:url";

export interface DocusaurusPlugin {
  name: string;
  getClientModules(): string[];
}

export default function posecodeDocusaurusPlugin(): DocusaurusPlugin {
  return {
    name: "posecode-embed",
    getClientModules: () => [fileURLToPath(new URL("./docusaurus-client.js", import.meta.url))],
  };
}
