// Regular expressions shared across all compiled schemas while one still uses them: tool schemas repeat a few
// patterns many times, and a RegExp is large once it has run. The cache holds its values weakly and drops an entry
// once its RegExp is collected, so it keeps nothing alive.

import { MAX_PATTERN_LENGTH, patternTextLimit } from "./pattern-safety.ts";

/**
 * The regular expression of a `pattern` source, shared by source. Patterns are ECMAScript regular expressions with
 * the `u` flag; a source that is invalid with it (some older schemas escape characters `u` rejects) compiles
 * without it. Throws for a source that could take exponential time. One that scans text repeatedly matches no text
 * beyond its limit.
 */
export function sharedRegex(source: string): RegExp {
	const hit = regexes.get(source)?.deref();
	if (hit !== undefined) return hit;
	if (source.length > MAX_PATTERN_LENGTH) {
		throw new Error(`A pattern is longer than ${MAX_PATTERN_LENGTH} characters`);
	}
	let re: RegExp;
	try {
		re = new RegExp(source, "u");
	} catch {
		re = new RegExp(source);
	}
	const limit = patternTextLimit(source);
	if (limit !== Number.POSITIVE_INFINITY) {
		re.test = function (this: RegExp, text: string) {
			return text.length <= limit && RegExp.prototype.test.call(this, text);
		};
	}
	regexes.set(source, new WeakRef(re));
	regexCleanup.register(re, source);
	return re;
}

const regexes = new Map<string, WeakRef<RegExp>>();

const regexCleanup = new FinalizationRegistry<string>((source) => {
	if (regexes.get(source)?.deref() === undefined) regexes.delete(source);
});

/** The number of cached regular expressions (for tests). */
export function sharedRegexCount(): number {
	return regexes.size;
}
