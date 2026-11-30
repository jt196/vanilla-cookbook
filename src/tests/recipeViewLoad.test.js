// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('$lib/server/ingredientMatches.js', () => ({ convertRecipeIngredients: vi.fn() }))

import { convertRecipeIngredients } from '$lib/server/ingredientMatches.js'
import { load } from '../routes/recipe/(public)/[recipeId]/view/+page.server.js'
import { fake } from './helpers/fake.js'

const cupsRecipe = { uid: 'r1', ingredients: '2 cups flour\n1 cup sugar' }

/**
 * @param {object} recipe
 * @param {object} viewUser
 * @param {object | null} [user]
 */
function run(recipe, viewUser, user = null) {
	return load(
		fake({
			parent: async () => ({ recipe, viewUser }),
			locals: { user }
		})
	)
}

beforeEach(() => {
	vi.clearAllMocks()
	vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('recipe view load: pre-converted ingredients', () => {
	it('converts to the viewer units on the server, with their matches', async () => {
		const converted = [{ ingredient: 'flour', quantity: 240, unit: 'gram' }]
		vi.mocked(convertRecipeIngredients).mockResolvedValue(converted)

		const data = await run(
			cupsRecipe,
			{ units: 'metric', skipSmallUnits: true, language: 'eng' },
			{ userId: 'u1' }
		)

		expect(data).toEqual({
			initialIngredients: {
				system: 'metric',
				source: cupsRecipe.ingredients,
				ingredients: converted
			}
		})
		expect(convertRecipeIngredients).toHaveBeenCalledWith(
			expect.objectContaining({
				fromSystem: 'americanVolumetric',
				toSystem: 'metric',
				skipSmallUnits: true,
				language: 'eng',
				recipeUid: 'r1',
				viewerId: 'u1'
			})
		)
	})

	it('skips conversion when the recipe is already in the viewer units', async () => {
		const data = await run(cupsRecipe, { units: 'americanVolumetric', language: 'eng' })
		expect(data).toEqual({ initialIngredients: null })
		expect(convertRecipeIngredients).not.toHaveBeenCalled()
	})

	it('skips conversion for a recipe with no ingredients', async () => {
		const data = await run({ uid: 'r1', ingredients: null }, { units: 'metric', language: 'eng' })
		expect(data).toEqual({ initialIngredients: null })
		expect(convertRecipeIngredients).not.toHaveBeenCalled()
	})

	it('leaves it to the page when conversion fails', async () => {
		vi.mocked(convertRecipeIngredients).mockRejectedValue(new Error('db down'))
		const data = await run(cupsRecipe, { units: 'metric', language: 'eng' })
		expect(data).toEqual({ initialIngredients: null })
	})
})
