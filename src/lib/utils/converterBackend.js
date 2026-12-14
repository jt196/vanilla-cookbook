import { manipulateIngredient, normalizeIngredient } from './converter.js'
import { shouldSkipConversion } from './units.js'
import { getFuseOptions } from './config.js'
import { prisma } from '$lib/server/prisma'
import Fuse from 'fuse.js'

// Cache for Fuse instance to avoid recreating on every conversion
let cachedFuse = null
let cachedIngredientData = null

/**
 * Retrieves all ingredient data from the database.
 *
 * @returns {Promise<Object[]>} A promise that resolves to an array of ingredient objects from the database.
 */
async function getAllIngredientData() {
	const ingredientData = await prisma.ingredient.findMany()
	return ingredientData
}

/**
 * Gets or creates a cached Fuse instance for ingredient matching.
 *
 * This function caches the Fuse instance to avoid expensive re-instantiation
 * on every conversion. The cache persists across function calls within the
 * same server process. Uses configurable Fuse options from environment variables.
 *
 * @param {boolean} [forceRefresh=false] - If true, invalidates cache and creates new instance
 * @returns {Promise<Fuse>} A promise that resolves to a Fuse instance
 */
async function getCachedFuse(forceRefresh = false) {
	if (forceRefresh || !cachedFuse || !cachedIngredientData) {
		const data = await getAllIngredientData()
		const fuse = new Fuse(data, getFuseOptions())
		// Don't cache an empty table (e.g. a fresh install before setup seeds ingredients),
		// or conversions would keep using it after seeding
		if (!data.length) return fuse
		cachedIngredientData = data
		cachedFuse = fuse
	}

	return cachedFuse
}

/**
 * Build the ingredient search index ahead of the first conversion (call at server start),
 * so the first user to switch units doesn't wait for it. Failures are ignored: the index
 * is built on demand instead.
 *
 * @returns {Promise<void>}
 */
export async function warmIngredientIndex() {
	try {
		await getCachedFuse()
	} catch {
		// e.g. the database isn't migrated yet; conversions build the index later
	}
}

/**
 * Clears the cached Fuse instance and ingredient data.
 * Call this after updating the ingredient database to ensure fresh data.
 *
 * @example
 * // After seeding new ingredients
 * await seedIngredients(prisma)
 * clearIngredientCache()
 */
export function clearIngredientCache() {
	cachedFuse = null
	cachedIngredientData = null
}

/**
 * Converts a list of ingredients from one measurement system to another.
 *
 * Uses fuzzy matching (via Fuse.js) against ingredient data stored in the database
 * to assist in identifying appropriate conversion logic. Can optionally skip
 * conversion of small units (e.g. "pinch", "dash") if specified.
 *
 * **Performance**: This function caches the Fuse instance across calls to avoid
 * expensive re-instantiation. The cache is shared across all calls within the same
 * server process.
 *
 * @param {Object[]} ingredients - An array of ingredient objects to convert.
 * @param {string} fromSystem - The measurement system to convert from (e.g., 'metric').
 * @param {string} toSystem - The measurement system to convert to (e.g., 'imperial').
 * @param {boolean} [skipSmallUnits=false] - Whether to skip conversion of small units like 'pinch' or 'dash'.
 * @param {string} [lang='eng'] - Language code for unit symbols and formatting.
 * @param {import('./converter.js').SavedIngredientMatches} [savedMatches] - Confirmed density
 *   matches, which win over fuzzy matching.
 * @returns {Promise<Object[]>} A promise that resolves to the array of converted ingredient objects.
 *
 * @example
 * const ingredients = [
 *   { quantity: 2, unit: 'cup', ingredient: 'flour' },
 *   { quantity: 1, unit: 'teaspoon', ingredient: 'salt' }
 * ]
 * const converted = await convertIngredientsBackend(ingredients, 'americanVolumetric', 'metric')
 * // Result: [{ quantity: 240, unit: 'gram', ... }, { quantity: 4.8, unit: 'gram', ... }]
 */
export async function convertIngredientsBackend(
	ingredients,
	fromSystem,
	toSystem,
	skipSmallUnits = false,
	lang = 'eng',
	savedMatches = {}
) {
	try {
		// Get cached Fuse instance (creates new one if cache is empty)
		const fuse = await getCachedFuse()

		/**
		 * @param {any} ingredient
		 * @param {string} from - The system the ingredient is written in
		 * @returns {any}
		 */
		const convertOne = (ingredient, from) => {
			// If the target system matches the source, just normalise so symbols/plurals are populated.
			if (toSystem === from) {
				return normalizeIngredient({ ...ingredient }, {}, lang)
			}

			// Skip conversions (but still normalise for display).
			if (shouldSkipConversion(ingredient.unit, skipSmallUnits)) {
				return normalizeIngredient({ ...ingredient }, {}, lang)
			}

			const converted = manipulateIngredient(ingredient, from, toSystem, fuse, lang, savedMatches)

			// If the conversion failed, return the normalised original ingredient
			if (!converted || converted.error) {
				return normalizeIngredient({ ...ingredient }, {}, lang)
			}

			// Normalise converted output to ensure symbols/unitPlural are set
			return normalizeIngredient({ ...converted }, {}, lang)
		}

		// Convert each ingredient using cached Fuse instance
		return ingredients.map((ingredient) => {
			const converted = convertOne(ingredient, fromSystem)
			if (!Array.isArray(ingredient.alternatives) || !ingredient.alternatives.length) {
				return converted
			}
			// "1 kg sugar or 1.2kg honey": each alternative from its own system, so that
			// "1 cup flour or 125g oat flour" converts the cup but leaves grams as grams
			return {
				...converted,
				alternatives: ingredient.alternatives.map((alt) => {
					if (!alt?.unit) return alt
					// "(or 1L)" names no ingredient: look up the main one's density instead
					const lookup = alt.ingredient ? alt : { ...alt, ingredient: ingredient.ingredient }
					return {
						...convertOne(lookup, alt.unitSystem || fromSystem),
						ingredient: alt.ingredient
					}
				})
			}
		})
	} catch (error) {
		console.error('Error converting ingredients:', error)
		// Fallback: return normalized original ingredients
		return ingredients.map((ingredient) => normalizeIngredient({ ...ingredient }, {}, lang))
	}
}

/**
 * Searches the ingredient density table, best match first, for the match picker.
 *
 * @param {string} query - Text to search for
 * @param {number} [limit=8] - Maximum number of results
 * @returns {Promise<Array<{ name: string, gramsPerCup: number }>>}
 */
export async function searchIngredients(query, limit = 8) {
	const text = typeof query === 'string' ? query.trim() : ''
	if (!text) return []
	const fuse = await getCachedFuse()
	return fuse
		.search(text, { limit })
		.map(({ item }) => ({ name: item.name, gramsPerCup: item.gramsPerCup }))
}
