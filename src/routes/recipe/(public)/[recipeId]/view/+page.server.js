import { ingredientProcess } from '$lib/utils/filters'
import { determineSystem } from '$lib/utils/converter'
import { convertRecipeIngredients } from '$lib/server/ingredientMatches.js'

/**
 * Convert the ingredients to the viewer's unit system while the page is built, so it
 * arrives already converted instead of asking the conversion API after it loads. The
 * page still uses the API when the viewer switches units or changes a match.
 * `initialIngredients` is null when no conversion is needed or it fails (the page then
 * falls back to the API).
 *
 * @type {import('./$types').PageServerLoad}
 */
export const load = async ({ parent, locals }) => {
	const { recipe, viewUser } = await parent()
	const source = recipe.ingredients ?? ''
	const ingredients = ingredientProcess(source ? source.split('\n') : [], viewUser.language)
	const fromSystem = determineSystem(ingredients).system
	const toSystem = viewUser.units
	if (!toSystem || !ingredients.length || fromSystem === toSystem) {
		return { initialIngredients: null }
	}

	try {
		const converted = await convertRecipeIngredients({
			ingredients,
			fromSystem,
			toSystem,
			skipSmallUnits: viewUser.skipSmallUnits,
			language: viewUser.language,
			recipeUid: recipe.uid,
			viewerId: locals.user?.userId ?? null
		})
		return { initialIngredients: { system: toSystem, source, ingredients: converted } }
	} catch (err) {
		console.error('Failed to pre-convert ingredients:', err)
		return { initialIngredients: null }
	}
}
