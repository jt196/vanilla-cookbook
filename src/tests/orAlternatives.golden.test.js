import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
	openZipFromBuffer,
	findZipEntries,
	readZipEntryBuffer,
	gunzipToString
} from '$lib/utils/import/importHelpers.js'
import { ingredientProcess } from '$lib/utils/filters.js'

/**
 * "or" alternatives ("1 kg sugar or 1.2 kg honey") over every ingredient line with an "or" in
 * the bundled Paprika export: a golden snapshot of the parsed shape, plus checks that must hold
 * for every line. The exact expected shapes of a representative set of lines are tested in the
 * parser itself (recipe-ingredient-parser/test/index-eng-or.test.js).
 *
 * If a parser change alters the snapshot on purpose, review the diff and update it with
 * `pnpm test -- -u`.
 */
const PAPRIKA_EXPORT = path.resolve('src/lib/data/import/paprika.paprikarecipes')

/**
 * Every distinct ingredient line with a standalone "or" in it, sorted.
 *
 * @returns {Promise<string[]>}
 */
async function loadOrLines() {
	const directory = await openZipFromBuffer(fs.readFileSync(PAPRIKA_EXPORT))
	const entries = findZipEntries(directory, (f) => f.path.endsWith('.paprikarecipe'))
	const lines = new Set()
	for (const entry of entries) {
		const recipe = JSON.parse(await gunzipToString(await readZipEntryBuffer(entry)))
		for (const line of (recipe.ingredients || '').split('\n')) {
			const trimmed = line.trim()
			if (/\bor\b/i.test(trimmed)) lines.add(trimmed)
		}
	}
	return [...lines].sort()
}

/**
 * The parts of a parsed ingredient or alternative that the recipe page shows and scales.
 *
 * @param {{ quantity?: number|null, unit?: string|null, ingredient?: string|null }} entry
 * @returns {{ quantity: number|null, unit: string|null, ingredient: string|null }}
 */
const shapeOf = (entry) => ({
	quantity: entry.quantity ?? null,
	unit: entry.unit ?? null,
	ingredient: entry.ingredient ?? null
})

/** A standalone "or" word left in a name means the line was split badly. */
const STRAY_OR = /(?:^|\s)or(?:\s|$)/i

describe('"or" alternatives across the bundled recipe collection', () => {
	/** @type {string[]} */
	let lines = []
	/** @type {Map<string, any>} */
	const parsed = new Map()

	beforeAll(async () => {
		lines = await loadOrLines()
		for (const line of lines) parsed.set(line, ingredientProcess([line], 'eng')[0])
	})

	it('finds the lines to test', () => {
		expect(lines.length).toBeGreaterThan(500)
	})

	it('leaves no "or" inside an ingredient or alternative name', () => {
		const stray = lines.filter((line) => {
			// Lines that are nothing but "or", or a note in parentheses, name no ingredient
			if (/^or$/i.test(line) || /^\(.*\)$/.test(line)) return false
			const result = parsed.get(line)
			const names = [result.ingredient, ...(result.alternatives || []).map((a) => a.ingredient)]
			return names.some((name) => name && STRAY_OR.test(name))
		})
		expect(stray).toEqual([])
	})

	it('gives every alternative a number or nothing as its amount', () => {
		const bad = lines.filter((line) =>
			(parsed.get(line).alternatives || []).some(
				(alt) => alt.quantity !== null && !(typeof alt.quantity === 'number' && alt.quantity > 0)
			)
		)
		expect(bad).toEqual([])
	})

	it('parses every line to the same shape as before', async () => {
		const shapes = Object.fromEntries(
			lines.map((line) => {
				const result = parsed.get(line)
				return [
					line,
					{ ...shapeOf(result), alternatives: (result.alternatives || []).map(shapeOf) }
				]
			})
		)
		await expect(JSON.stringify(shapes, null, 1) + '\n').toMatchFileSnapshot(
			'./__snapshots__/orAlternatives.golden.json'
		)
	})
})
