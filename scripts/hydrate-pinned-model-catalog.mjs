#!/usr/bin/env node

// Hydrates the model data from the catalog revision pinned in nix/model-catalog.json. Unlike a live catalog, the same
// checkout always gets the same bytes, and their SHA-256 is verified before use.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchRevision, hydrateModelCatalogBytes, REVISION_RE } from "./update-model-catalog-pin.mjs";

/** Hydrates the checkout at `root` and returns the pinned revision. */
export async function hydratePinnedModelCatalog(root) {
	const pinPath = join(root, "nix/model-catalog.json");
	const { revision } = JSON.parse(readFileSync(pinPath, "utf8"));
	if (typeof revision !== "string" || !REVISION_RE.test(revision)) throw new Error(`Invalid pin in ${pinPath}`);
	hydrateModelCatalogBytes(root, await fetchRevision(revision));
	return revision;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	const revision = await hydratePinnedModelCatalog(join(dirname(fileURLToPath(import.meta.url)), ".."));
	console.log(`Hydrated model catalog ${revision}`);
}
