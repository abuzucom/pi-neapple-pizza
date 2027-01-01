// Guards the patterns of schemas written by others (MCP servers, plugins). JavaScript matches by backtracking: a
// pattern that can match one text in many ways tries them all before it fails, and nothing can interrupt it. Patterns
// whose loops are ambiguous are refused. The rest take at most polynomial time, so the tested text is bounded.
//
// The check is conservative: it can refuse a harmless pattern, and it reads character sets without the `i` flag, which
// schemas cannot set.

import { type CharSet, overlaps, type PatternPart, parsePattern, unite } from "./pattern-parser.ts";

/** Longest pattern source that compiles. */
export const MAX_PATTERN_LENGTH = 10_000;
/** A part that can repeat this often multiplies its ambiguity enough to matter. */
const MANY_REPEATS = 10;
/** Longest text tested by a pattern that scans it twice, three times, or more often. */
const TEXT_LIMITS = [40_000, 2_000, 500] as const;

/**
 * The longest text `source` may test, `Infinity` when it scans text once. Throws for a pattern that can take
 * exponential time. `source` must compile as a regular expression.
 */
export function patternTextLimit(source: string): number {
	const shown = JSON.stringify(source.length > 80 ? `${source.slice(0, 80)}...` : source);
	const root = parsePattern(source);
	if (root === undefined) throw new Error(`Pattern ${shown} nests groups too deeply`);
	if (!isSafe(root)) {
		throw new Error(`Pattern ${shown} can take exponential time: a repeated part matches the same text in several ways`);
	}
	const scans = overlappingScans(root) + (source.startsWith("^") && root.options.length === 1 ? 0 : 1);
	return scans < 2 || !hasUnbounded(root) ? Number.POSITIVE_INFINITY : TEXT_LIMITS[Math.min(scans - 2, 2)];
}

/** Whether no loop in `part` is ambiguous. */
function isSafe(part: PatternPart): boolean {
	if (part.body !== undefined) {
		const many = (part.times?.[1] ?? 0) >= MANY_REPEATS;
		return isSafe(part.body) && !(many && (isAmbiguous(part.body) || !hasClearBoundary(part.body)));
	}
	return part.options.every((option) => option.every(isSafe));
}

/** Whether `part` can match one text in several ways. */
function isAmbiguous(part: PatternPart): boolean {
	if (part.body !== undefined) {
		if (isAmbiguous(part.body)) return true;
		return (part.times?.[1] ?? 0) > 1 && !hasClearBoundary(part.body);
	}
	return !haveDistinctStarts(part.options) || part.options.some(isAmbiguousSequence);
}

/** Whether two parts of different length in `sequence` can trade characters. */
function isAmbiguousSequence(sequence: readonly PatternPart[]): boolean {
	if (sequence.some(isAmbiguous)) return true;
	return sequence.some((part, i) => {
		if (part.min === part.max) return false;
		for (const later of sequence.slice(i + 1)) {
			if (!overlaps(part.chars, later.chars)) {
				if (later.min > 0) return false;
				continue;
			}
			if (later.min !== later.max) return true;
		}
		return false;
	});
}

/** Whether the alternatives are told apart by their first character, or are distinct fixed texts. */
function haveDistinctStarts(options: readonly (readonly PatternPart[])[]): boolean {
	const texts = options.map(fixedText);
	const starts = options.map(startOf);
	for (let i = 0; i < options.length; i++) {
		for (let j = i + 1; j < options.length; j++) {
			if (!overlaps(starts[i], starts[j]) && starts[i].length > 0 && starts[j].length > 0) continue;
			const a = texts[i];
			const b = texts[j];
			if (a === undefined || b === undefined || a.startsWith(b) || b.startsWith(a)) return false;
		}
	}
	return true;
}

/** Whether repetitions of `body` split a text in one way only. */
function hasClearBoundary(body: PatternPart): boolean {
	const options = body.kind === "group" ? body.options : [[body]];
	const starts = unite(options.map(startOf));
	return options.every((option) => {
		const parts = option.filter((part) => part.kind !== "look");
		if (parts.length === 0) return false;
		if (parts.every((part) => part.min === part.max)) return parts.some((part) => part.min > 0);
		// A first character that occurs nowhere later starts each repetition.
		const rest = unite(parts.slice(1).map((part) => part.chars));
		if (parts[0].kind === "set" && !overlaps(rest, starts)) return true;
		// A last character that occurs nowhere earlier ends each repetition.
		const last = parts[parts.length - 1];
		return last.kind === "set" && !overlaps(last.chars, unite(parts.slice(0, -1).map((part) => part.chars)));
	});
}

/** The characters a match of `sequence` can start with. */
function startOf(sequence: readonly PatternPart[]): CharSet {
	const sets: CharSet[] = [];
	for (const part of sequence) {
		if (part.kind === "look") continue;
		sets.push(part.kind === "group" ? unite(part.options.map(startOf)) : part.chars);
		if (part.min > 0) break;
	}
	return unite(sets);
}

/** The text a sequence of single characters matches, undefined when it matches more than one. */
function fixedText(sequence: readonly PatternPart[]): string | undefined {
	let text = "";
	for (const { kind, chars } of sequence) {
		if (kind !== "set" || chars.length !== 1 || chars[0][0] !== chars[0][1]) return undefined;
		text += String.fromCodePoint(chars[0][0]);
	}
	return text;
}

function hasUnbounded(part: PatternPart): boolean {
	return part.max === Number.POSITIVE_INFINITY || part.options.some((option) => option.some(hasUnbounded));
}

/** The most unbounded parts that can match the same stretch of text one after another. */
function overlappingScans(root: PatternPart): number {
	const parts = flatten(root);
	let most = 0;
	parts.forEach((part, i) => {
		if (part.max !== Number.POSITIVE_INFINITY) return;
		let scans = 1;
		for (const later of parts.slice(i + 1)) {
			if (!overlaps(part.chars, later.chars)) {
				if (later.min > 0) break;
			} else if (later.max === Number.POSITIVE_INFINITY) scans++;
		}
		most = Math.max(most, scans);
	});
	return most;
}

/** The parts of `part` in order, with plain groups replaced by their contents. */
function flatten(part: PatternPart): PatternPart[] {
	if (part.kind !== "group") return [part];
	// The characters of one alternative do not separate the others.
	if (part.options.length > 1 && !part.options.some((option) => option.some(hasUnbounded))) return [part];
	return part.options.flat().flatMap(flatten);
}
