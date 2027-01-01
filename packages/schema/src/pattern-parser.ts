// A reader of regular expression sources for the pattern safety check. It keeps what backtracking depends on: which
// characters each part matches, how often it repeats, and which alternatives it has. The source is known to compile.

/** Sorted, disjoint, inclusive code point ranges. */
export type CharSet = readonly (readonly [low: number, high: number])[];

/** A part of a pattern with the characters it can match and its shortest and longest match. */
export interface PatternPart {
	readonly kind: "set" | "repeat" | "group" | "look" | "empty";
	readonly chars: CharSet;
	readonly min: number;
	readonly max: number;
	/** The alternatives of a group or a lookaround, each a sequence. */
	readonly options: readonly (readonly PatternPart[])[];
	/** The repeated part and its bounds. */
	readonly body?: PatternPart;
	readonly times?: readonly [least: number, most: number];
}

const MAX_CODE_POINT = 0x10ffff;
/** Groups nested deeper than this are refused, which also bounds the recursion here. */
const MAX_GROUP_DEPTH = 100;

const ANY: CharSet = [[0, MAX_CODE_POINT]];
const DIGITS: CharSet = [[0x30, 0x39]];
const WORDS: CharSet = [
	[0x30, 0x39],
	[0x41, 0x5a],
	[0x5f, 0x5f],
	[0x61, 0x7a],
];
const SPACES: CharSet = [
	[0x09, 0x0d],
	[0x20, 0x20],
	[0xa0, 0xa0],
	[0x1680, 0x1680],
	[0x2000, 0x200a],
	[0x2028, 0x2029],
	[0x202f, 0x202f],
	[0x205f, 0x205f],
	[0x3000, 0x3000],
	[0xfeff, 0xfeff],
];
const LINE_ENDS: CharSet = [
	[0x0a, 0x0a],
	[0x0d, 0x0d],
	[0x2028, 0x2029],
];
const CONTROL_ESCAPES: ReadonlyMap<string, number> = new Map([
	["t", 0x09],
	["n", 0x0a],
	["v", 0x0b],
	["f", 0x0c],
	["r", 0x0d],
	["0", 0x00],
]);
const EMPTY: PatternPart = { kind: "empty", chars: [], min: 0, max: 0, options: [] };

/** The union of `sets`. */
export function unite(sets: readonly CharSet[]): CharSet {
	const ranges = sets.flat().sort((a, b) => a[0] - b[0]);
	const out: [number, number][] = [];
	for (const [low, high] of ranges) {
		const last = out.at(-1);
		if (last !== undefined && low <= last[1] + 1) last[1] = Math.max(last[1], high);
		else out.push([low, high]);
	}
	return out;
}

/** Whether `a` and `b` have a character in common. */
export function overlaps(a: CharSet, b: CharSet): boolean {
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i][1] < b[j][0]) i++;
		else if (b[j][1] < a[i][0]) j++;
		else return true;
	}
	return false;
}

function complement(set: CharSet): CharSet {
	const out: [number, number][] = [];
	let next = 0;
	for (const [low, high] of set) {
		if (low > next) out.push([next, low - 1]);
		next = high + 1;
	}
	if (next <= MAX_CODE_POINT) out.push([next, MAX_CODE_POINT]);
	return out;
}

function single(chars: CharSet): PatternPart {
	return { kind: "set", chars, min: 1, max: 1, options: [] };
}

function alternatives(kind: "group" | "look", options: readonly (readonly PatternPart[])[]): PatternPart {
	const sum = (sequence: readonly PatternPart[], key: "min" | "max") =>
		sequence.reduce((total, part) => total + part[key], 0);
	const chars = unite(options.flat().map((part) => part.chars));
	if (kind === "look") return { kind, chars, min: 0, max: 0, options };
	return {
		kind,
		chars,
		min: Math.min(...options.map((option) => sum(option, "min"))),
		max: Math.max(...options.map((option) => sum(option, "max"))),
		options,
	};
}

function repeat(body: PatternPart, least: number, most: number): PatternPart {
	const max = most === 0 || body.max === 0 ? 0 : body.max * most;
	return { kind: "repeat", chars: body.chars, min: body.min * least, max, options: [], body, times: [least, most] };
}

/** Reads `source`; undefined when its groups nest too deeply. */
export function parsePattern(source: string): PatternPart | undefined {
	return new PatternReader(source).read();
}

class PatternReader {
	private readonly text: readonly string[];
	private at = 0;
	private depth = 0;
	private tooDeep = false;

	constructor(source: string) {
		this.text = Array.from(source);
	}

	read(): PatternPart | undefined {
		const part = alternatives("group", this.options());
		return this.tooDeep ? undefined : part;
	}

	private options(): PatternPart[][] {
		const options: PatternPart[][] = [[]];
		while (this.at < this.text.length && this.text[this.at] !== ")") {
			if (this.text[this.at] === "|") {
				this.at++;
				options.push([]);
				continue;
			}
			const part = this.quantified(this.atom());
			if (part.kind !== "empty") options[options.length - 1].push(part);
		}
		return options;
	}

	private atom(): PatternPart {
		const char = this.text[this.at++];
		if (char === "^" || char === "$") return EMPTY;
		if (char === ".") return single(complement(LINE_ENDS));
		if (char === "[") return single(this.characterClass());
		if (char === "\\") return this.escape();
		if (char === "(") return this.group();
		return single(codePoint(char));
	}

	private group(): PatternPart {
		const kind = this.groupKind();
		if (++this.depth > MAX_GROUP_DEPTH) {
			this.tooDeep = true;
			this.at = this.text.length;
			return EMPTY;
		}
		const part = alternatives(kind, this.options());
		this.depth--;
		this.at++;
		return part;
	}

	/** Skips a group's prefix (`?:`, `?=`, `?<name>`, `?i:`) and tells a lookaround from a group. */
	private groupKind(): "group" | "look" {
		if (this.text[this.at] !== "?") return "group";
		this.at++;
		const behind = this.text[this.at] === "<" && (this.text[this.at + 1] === "=" || this.text[this.at + 1] === "!");
		if (behind) this.at++;
		const char = this.text[this.at];
		if (char === "=" || char === "!") {
			this.at++;
			return "look";
		}
		const end = char === "<" ? ">" : ":";
		while (this.at < this.text.length && this.text[this.at] !== end) this.at++;
		this.at++;
		return "group";
	}

	private escape(): PatternPart {
		const char = this.text[this.at];
		if (char === "b" || char === "B") {
			this.at++;
			return EMPTY;
		}
		// A back reference repeats text of unknown length.
		if (char === "k" || (char >= "1" && char <= "9")) {
			this.at++;
			if (char === "k") this.skipPast(">");
			else while (this.text[this.at] >= "0" && this.text[this.at] <= "9") this.at++;
			return repeat(single(ANY), 0, Number.POSITIVE_INFINITY);
		}
		return single(this.escapedSet());
	}

	/** The characters of an escape, read after its backslash, in a class or outside. */
	private escapedSet(): CharSet {
		const char = this.text[this.at++];
		const lower = char.toLowerCase();
		const named = lower === "d" ? DIGITS : lower === "w" ? WORDS : lower === "s" ? SPACES : undefined;
		if (named !== undefined) return char === lower ? named : complement(named);
		if (lower === "p" && this.text[this.at] === "{") {
			this.skipPast("}");
			return ANY;
		}
		const control = CONTROL_ESCAPES.get(char);
		if (control !== undefined) return [[control, control]];
		if (char === "x") return this.hex(2) ?? codePoint(char);
		if (char === "u") return this.unicode() ?? codePoint(char);
		if (char === "c" && /^[A-Za-z]$/.test(this.text[this.at] ?? "")) {
			const code = this.text[this.at++].charCodeAt(0) % 32;
			return [[code, code]];
		}
		return codePoint(char);
	}

	private unicode(): CharSet | undefined {
		if (this.text[this.at] !== "{") return this.hex(4);
		const end = this.text.indexOf("}", this.at);
		const code = Number.parseInt(this.text.slice(this.at + 1, end).join(""), 16);
		if (end < 0 || Number.isNaN(code)) return undefined;
		this.at = end + 1;
		return [[code, code]];
	}

	private hex(digits: number): CharSet | undefined {
		const text = this.text.slice(this.at, this.at + digits).join("");
		if (text.length !== digits || !/^[0-9A-Fa-f]+$/.test(text)) return undefined;
		this.at += digits;
		const code = Number.parseInt(text, 16);
		return [[code, code]];
	}

	private characterClass(): CharSet {
		const negated = this.text[this.at] === "^";
		if (negated) this.at++;
		const sets: CharSet[] = [];
		while (this.at < this.text.length && this.text[this.at] !== "]") {
			const low = this.classMember();
			const ranged = this.text[this.at] === "-" && this.text[this.at + 1] !== "]" && isOneCharacter(low);
			if (!ranged) {
				sets.push(low);
				continue;
			}
			this.at++;
			const high = this.classMember();
			if (isOneCharacter(high)) sets.push([[low[0][0], high[0][0]]]);
			else sets.push(low, codePoint("-"), high);
		}
		this.at++;
		const set = unite(sets);
		return negated ? complement(set) : set;
	}

	private classMember(): CharSet {
		const char = this.text[this.at++];
		if (char !== "\\") return codePoint(char);
		if (this.text[this.at] === "b") {
			this.at++;
			return [[0x08, 0x08]];
		}
		return this.escapedSet();
	}

	private quantified(part: PatternPart): PatternPart {
		const times = this.quantifier();
		if (times === undefined) return part;
		if (this.text[this.at] === "?") this.at++;
		// A lookaround or an assertion matches nothing, however often it repeats.
		return part.kind === "empty" || part.kind === "look" ? part : repeat(part, times[0], times[1]);
	}

	private quantifier(): [number, number] | undefined {
		const char = this.text[this.at];
		if (char === "*" || char === "+" || char === "?") {
			this.at++;
			return [char === "+" ? 1 : 0, char === "?" ? 1 : Number.POSITIVE_INFINITY];
		}
		if (char !== "{") return undefined;
		const end = this.text.indexOf("}", this.at);
		const bounds = end < 0 ? null : /^(\d+)(,?)(\d*)$/.exec(this.text.slice(this.at + 1, end).join(""));
		// A brace that is no quantifier is a character of its own.
		if (bounds === null) return undefined;
		this.at = end + 1;
		const least = Number(bounds[1]);
		if (bounds[2] === "") return [least, least];
		return [least, bounds[3] === "" ? Number.POSITIVE_INFINITY : Number(bounds[3])];
	}

	private skipPast(end: string): void {
		while (this.at < this.text.length && this.text[this.at] !== end) this.at++;
		this.at++;
	}
}

function codePoint(char: string): CharSet {
	const code = char.codePointAt(0) ?? 0;
	return [[code, code]];
}

function isOneCharacter(set: CharSet): boolean {
	return set.length === 1 && set[0][0] === set[0][1];
}
