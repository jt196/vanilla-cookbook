import { prisma } from '$lib/server/prisma'
import { requireAuth, jsonSuccess, jsonError } from '$lib/server/authHelpers'
import { searchIngredients } from '$lib/utils/converterBackend.js'
import { normalizeMatchText } from '$lib/utils/converter.js'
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
 * ingredientName }] }`, where `text` is the recipe's ingredient name and
 * `ingredientName` a row of the ingredient table. Re-saving a text replaces its match.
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
		.map((/** @type {any} */ match) => ({
			text: normalizeMatchText(match?.text),
			ingredientName: typeof match?.ingredientName === 'string' ? match.ingredientName : ''
		}))
		.filter((match) => match.text && match.ingredientName)
	if (!pairs.length) return jsonError(400, { error: 'No matches to save' })

	// Densities come from the table, never the client
	const ingredients = await prisma.ingredient.findMany({
		where: { name: { in: [...new Set(pairs.map((pair) => pair.ingredientName))] } },
		select: { name: true, gramsPerCup: true }
	})
	const densities = new Map(ingredients.map((row) => [row.name, row.gramsPerCup]))
	const unknown = pairs.filter((pair) => !densities.has(pair.ingredientName))
	if (unknown.length) {
		return jsonError(400, { error: `Unknown ingredient: ${unknown[0].ingredientName}` })
	}

	await prisma.$transaction(
		pairs.map(({ text, ingredientName }) => {
			const data = {
				ingredientName,
				gramsPerCup: /** @type {number} */ (densities.get(ingredientName))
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
