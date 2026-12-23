/**
 * Client module for the Docusaurus plugin. The player extends HTMLElement, which
 * does not exist during the static build, so it loads only in the browser.
 */

export function onRouteDidUpdate(): void {
  void import("./index.js")
    .then(({ renderPosecodeBlocks }) => renderPosecodeBlocks(document, { keepSource: true }))
    .catch((error: unknown) => console.error("Posecode could not load.", error));
}
