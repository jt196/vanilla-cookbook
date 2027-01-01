import { json } from '@sveltejs/kit'
import { requireAuth } from '$lib/server/authHelpers'
import { resolveAIConfig } from '$lib/server/aiHelpers'
import { editRecipeWithLLM } from '$lib/utils/ai'
import { MAX_INSTRUCTION, MAX_RECIPE, pickRecipeText, readRecipeEdit } from '$lib/utils/recipeEdit'

/**
 * AI: change a recipe by following an instruction. Logged-in users only. Body: `{ recipe,
 * instruction }`, with the recipe's text columns. Returns `{ changes, summary }` with only the
 * changed fields; nothing is saved, so the user can review them first.
 *
 * @param {import('./$types').RequestEvent} event
 * @returns {Promise<Response>}
 */
export async function POST({ request, locals }) {
	requireAuth(locals)

	const body = await request.json().catch(() => null)
	const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : ''
	const recipe = body?.recipe && typeof body.recipe === 'object' ? pickRecipeText(body.recipe) : {}

	if (!instruction || !Object.keys(recipe).length) {
		return json(
			{ error: 'Missing recipe or instruction.', code: 'recipeAi.msg.missing' },
			{ status: 400 }
		)
	}
	if (instruction.length > MAX_INSTRUCTION || JSON.stringify(recipe).length > MAX_RECIPE) {
		return json(
			{ error: 'The recipe or instruction is too long.', code: 'recipeAi.msg.tooLong' },
			{ status: 413 }
		)
	}

	const aiConfig = resolveAIConfig(locals, 'text')
	if (!aiConfig.ok) return aiConfig.response

	try {
		const response = await editRecipeWithLLM({
			recipe,
			instruction,
			provider: aiConfig.provider,
			model: aiConfig.model || undefined,
			language: locals.user?.language || 'eng'
		})
		const edit = readRecipeEdit(response, recipe)
		if (!edit) {
			return json(
				{ error: 'The AI answer was incomplete.', code: 'recipeAi.msg.invalidResponse' },
				{ status: 422 }
			)
		}
		return json(edit)
	} catch (err) {
		console.error('Recipe edit API failed:', err)
		return json({ error: err.message || 'Failed to edit recipe.' }, { status: 500 })
	}
}
