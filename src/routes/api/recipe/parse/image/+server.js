import { requireAuth } from '$lib/server/authHelpers'
import { extractRecipeWithLLM } from '$lib/utils/ai'
import { fileTypeFromBuffer } from 'file-type'
import { json } from '@sveltejs/kit'
import { preparePhotoForAI } from '$lib/utils/image/imageBackend'
import { AI_PHOTO_MAX_DIMENSION } from '$lib/utils/image/imageConfig'
import { resolveAIConfig } from '$lib/server/aiHelpers'

/**
 * AI: extract a recipe from up to 3 photos (form field `image`). Logged-in users only.
 *
 * @param {import('./$types').RequestEvent} event
 * @returns {Promise<Response>}
 */
export async function POST({ request, locals }) {
	requireAuth(locals)
	const aiConfig = resolveAIConfig(locals, 'image')
	if (!aiConfig.ok) {
		return aiConfig.response
	}

	const formData = await request.formData()
	const files = /** @type {File[]} */ (formData.getAll('image'))
	const language = /** @type {string} */ (formData.get('language') || 'eng')

	if (!files || files.length === 0) {
		return json({ error: 'No image provided', code: 'recipeNew.msg.noImage' }, { status: 400 })
	}

	const limitedFiles = files.slice(0, 3)

	try {
		/** @type {Buffer[]} */
		const images = []

		for (const file of limitedFiles) {
			const buffer = Buffer.from(await file.arrayBuffer())
			const fileType = await fileTypeFromBuffer(buffer)
			if (!fileType?.mime.startsWith('image/')) continue
			images.push(await preparePhotoForAI(buffer, AI_PHOTO_MAX_DIMENSION))
		}

		if (images.length === 0) {
			return json(
				{ error: 'Invalid image type', code: 'recipeNew.msg.invalidImageType' },
				{ status: 400 }
			)
		}

		const recipe = await extractRecipeWithLLM({
			provider: aiConfig.provider,
			model: aiConfig.model || undefined,
			type: 'image',
			images,
			language
		})

		if (recipe?._noRecipe) {
			return json(
				{ error: 'No recipe found in the image.', code: 'recipeNew.msg.imageNoRecipe' },
				{ status: 422 }
			)
		}

		if (!recipe || !recipe.name || !recipe.ingredients?.length) {
			return json(
				{ error: 'Incomplete recipe result.', code: 'recipeNew.msg.imageParseIncomplete' },
				{ status: 422 }
			)
		}

		return json({ ...recipe, _source: 'AI', _status: 'complete' })
	} catch (err) {
		console.error('Image parsing failed:', err)
		return json({ error: err.message || 'Image parsing failed' }, { status: 500 })
	}
}
