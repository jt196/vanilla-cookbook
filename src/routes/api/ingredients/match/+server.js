import { prisma } from '$lib/server/prisma'
import { requireAuth, jsonSuccess, jsonError } from '$lib/server/authHelpers'
import { searchIngredients } from '$lib/utils/converterBackend.js'
import { normalizeMatchText } from '$lib/utils/converter.js'
import { isValidCustomDensity } from '$lib/utils/density.js'
import { clearSavedMatchCache } from '$lib/server/ingredientMatches.js'

/**
 * Search the ingredient density table for the match picker: `?q=brown sugar&limit=8`.
 *
 * @param {import('./$types').RequestEvent} event
 * @returns {Promise<Response>} `{ results: [{ name, gramsPerCup }] }`
 */
export async function GET({ url, locals }) {
	requireAuth(locals)
	const query = url.searchParams.get('q') ?? ''
	const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 8, 1), 25)
	return jsonSuccess({ results: await searchIngredients(query, limit) })
}

/**
 * Save the current user's confirmed density matches. Body: `{ matches: [{ text,
 * ingredientName }] }` to match `text` (the recipe's ingredient name) to a row of the
 * ingredient table, or `{ text, gramsPerCup }` for a density the user set themselves.
 * Re-saving a text replaces its match.
 *
 * @param {import('./$types').RequestEvent} event
 * @returns {Promise<Response>} `{ saved: number }`
 */
export async function PUT({ request, locals }) {
	const user = requireAuth(locals)
	let body
	try {
		body = await request.json()
	} catch {
		return jsonError(400, { error: 'Invalid request body' })
	}
	const pairs = (Array.isArray(body?.matches) ? body.matches : [])
		.map((/** @type {any} */ match) => {
			const ingredientName = typeof match?.ingredientName === 'string' ? match.ingredientName : ''
			return {
				text: normalizeMatchText(match?.text),
				ingredientName,
				custom: !ingredientName,
				gramsPerCup: match?.gramsPerCup
			}
		})
		.filter((match) => match.text)
	if (!pairs.length) return jsonError(400, { error: 'No matches to save' })

	const badCustom = pairs.find((pair) => pair.custom && !isValidCustomDensity(pair.gramsPerCup))
	if (badCustom) {
		return jsonError(400, { error: `Invalid density for ${badCustom.text}` })
	}

	// Table matches take their density from the table, never the client
	const names = [...new Set(pairs.filter((p) => !p.custom).map((p) => p.ingredientName))]
	const ingredients = names.length
		? await prisma.ingredient.findMany({
				where: { name: { in: names } },
				select: { name: true, gramsPerCup: true }
			})
		: []
	const densities = new Map(ingredients.map((row) => [row.name, row.gramsPerCup]))
	const unknown = pairs.filter((pair) => !pair.custom && !densities.has(pair.ingredientName))
	if (unknown.length) {
		return jsonError(400, { error: `Unknown ingredient: ${unknown[0].ingredientName}` })
	}

	await prisma.$transaction(
		pairs.map(({ text, ingredientName, custom, gramsPerCup }) => {
			const data = custom
				? { ingredientName: text, gramsPerCup: Number(gramsPerCup), isCustom: true }
				: {
						ingredientName,
						gramsPerCup: /** @type {number} */ (densities.get(ingredientName)),
						isCustom: false
					}
			return prisma.ingredientMatch.upsert({
				where: { userId_text: { userId: user.userId, text } },
				update: data,
				create: { userId: user.userId, text, ...data }
			})
		})
	)
	clearSavedMatchCache()
	return jsonSuccess({ saved: pairs.length })
}

/**
 * Forget a confirmed match, so the ingredient goes back to automatic matching.
 * Body: `{ text }`.
 *
 * @param {import('./$types').RequestEvent} event
 * @returns {Promise<Response>} `{ deleted: number }`
 */
export async function DELETE({ request, locals }) {
	const user = requireAuth(locals)
	let body
	try {
		body = await request.json()
	} catch {
		return jsonError(400, { error: 'Invalid request body' })
	}
	const text = normalizeMatchText(body?.text)
	if (!text) return jsonError(400, { error: 'Missing text' })
	const { count } = await prisma.ingredientMatch.deleteMany({
		where: { userId: user.userId, text }
	})
	clearSavedMatchCache()
	return jsonSuccess({ deleted: count })
}
