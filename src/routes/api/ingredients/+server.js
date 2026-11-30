// Import necessary modules and functions

import { convertIngredientsBackend } from '$lib/utils/converterBackend.js'
import { loadSavedMatches, matchUsersForRecipe } from '$lib/server/ingredientMatches.js'

/**
 * Convert ingredient lines between unit systems (metric, US volumetric, imperial). Body:
 * `{ ingredients, fromSystem, toSystem, skipSmallUnits, language, recipeUid }`.
 *
 * Saved density matches (everyone's, then the recipe owner's and the viewer's own on
 * top) are used ahead of fuzzy matching.
 *
 * @type {import('./$types').RequestHandler}
 */
export const POST = async ({ request, locals }) => {
	try {
		// Parse JSON data from the request body
		const requestBody = await request.json()
		const viewerId = locals.user?.userId ?? null
		const savedMatches = await loadSavedMatches(
			await matchUsersForRecipe(requestBody.recipeUid, viewerId),
			viewerId
		)
		// Manipulate the JSON data (e.g., using convertIngredientsBackend)
		const manipulatedData = await convertIngredientsBackend(
			requestBody.ingredients,
			requestBody.fromSystem,
			requestBody.toSystem,
			requestBody.skipSmallUnits,
			requestBody.language,
			savedMatches
		)

		// Return the manipulated data as a JSON response
		return new Response(JSON.stringify(manipulatedData), {
			status: 200,
			headers: {
				'Content-Type': 'application/json'
			}
		})
	} catch (error) {
		// Handle errors and return an appropriate response
		return new Response(JSON.stringify({ error: error.message }), {
			status: 500,
			headers: {
				'Content-Type': 'application/json'
			}
		})
	}
}
