import { prisma } from '$lib/server/prisma'
import { convertIngredientsBackend } from '$lib/utils/converterBackend.js'

/**
 * Every saved match, oldest first, kept in memory between conversions. The promise itself
 * is cached, so concurrent conversions share one query and a clear during a query still
 * makes the next conversion read fresh rows.
 *
 * @type {ReturnType<typeof queryAllMatches> | null}
 */
let cachedMatchRows = null

/** @returns {ReturnType<typeof prisma.ingredientMatch.findMany>} */
const queryAllMatches = () => prisma.ingredientMatch.findMany({ orderBy: { updatedAt: 'asc' } })

/**
 * All saved matches, oldest first, from memory when possible.
 *
 * @returns {ReturnType<typeof queryAllMatches>}
 */
function allMatchRows() {
	if (!cachedMatchRows) {
		const query = queryAllMatches()
		cachedMatchRows = query
		// Don't keep a failed query: the next conversion tries again
		query.catch(() => {
			if (cachedMatchRows === query) cachedMatchRows = null
		})
	}
	return cachedMatchRows
}

/**
 * Drop the in-memory saved matches, so the next conversion reads them again. Call after
 * anything that adds, changes or removes saved matches (including deleting a user).
 *
 * @returns {void}
 */
export function clearSavedMatchCache() {
	cachedMatchRows = null
}

/**
 * Loads saved ingredient matches into one lookup keyed by normalised ingredient text.
 * Every user's matches form a shared pool (the most recent save wins where users
 * disagree); the given users' own matches then override it, later users winning, so pass
 * the viewer last.
 *
 * @param {Array<string|null|undefined>} userIds - Users whose matches take priority, lowest first
 * @param {string|null} [viewerId] - Marks the viewer's own matches `mine`, which they can forget
 * @returns {Promise<import('$lib/utils/converter.js').SavedIngredientMatches>}
 */
export async function loadSavedMatches(userIds, viewerId = null) {
	const valid = userIds.filter((id) => typeof id === 'string' && id)
	// Keep each user's last (highest priority) position
	const ids = valid.filter((id, index) => valid.lastIndexOf(id) === index)
	const rows = await allMatchRows()
	/** @type {import('$lib/utils/converter.js').SavedIngredientMatches} */
	const matches = {}
	/** @param {typeof rows[number]} row */
	const apply = (row) => {
		matches[row.text] = {
			ingredientName: row.ingredientName,
			gramsPerCup: row.gramsPerCup,
			mine: !!viewerId && row.userId === viewerId,
			custom: row.isCustom
		}
	}
	rows.forEach(apply)
	for (const id of ids) rows.filter((row) => row.userId === id).forEach(apply)
	return matches
}

/**
 * The users whose saved matches take priority over the shared pool when converting a
 * recipe's ingredients, lowest first: the recipe owner (when the viewer may see the
 * recipe), then the viewer.
 *
 * @param {string|null|undefined} recipeUid - Recipe being converted, if any
 * @param {string|null|undefined} viewerId - Logged-in user, if any
 * @returns {Promise<string[]>}
 */
export async function matchUsersForRecipe(recipeUid, viewerId) {
	/** @type {string[]} */
	const ids = []
	if (typeof recipeUid === 'string' && recipeUid) {
		const recipe = await prisma.recipe.findUnique({
			where: { uid: recipeUid },
			select: { userId: true, is_public: true, auth_user: { select: { publicRecipes: true } } }
		})
		if (
			recipe &&
			(recipe.userId === viewerId || recipe.is_public || recipe.auth_user?.publicRecipes)
		) {
			ids.push(recipe.userId)
		}
	}
	if (viewerId) ids.push(viewerId)
	return ids
}

/**
 * Convert a recipe's parsed ingredient lines to another unit system for one viewer, using
 * saved density matches (shared pool, then the recipe owner's, then the viewer's own)
 * ahead of fuzzy matching. Shared by the conversion API and the recipe page load.
 *
 * @param {Object} options
 * @param {Object[]} options.ingredients - Parsed ingredient lines (from `ingredientProcess`)
 * @param {string} options.fromSystem - The recipe's unit system
 * @param {string} options.toSystem - The unit system to convert to
 * @param {boolean} [options.skipSmallUnits] - Leave small units like pinch or dash alone
 * @param {string} [options.language] - Language code for unit symbols and formatting
 * @param {string|null} [options.recipeUid] - Recipe being converted, if any
 * @param {string|null} [options.viewerId] - Logged-in user, if any
 * @returns {Promise<Object[]>} The converted ingredient objects
 */
export async function convertRecipeIngredients({
	ingredients,
	fromSystem,
	toSystem,
	skipSmallUnits,
	language,
	recipeUid = null,
	viewerId = null
}) {
	const savedMatches = await loadSavedMatches(
		await matchUsersForRecipe(recipeUid, viewerId),
		viewerId
	)
	return convertIngredientsBackend(
		ingredients,
		fromSystem,
		toSystem,
		skipSmallUnits,
		language,
		savedMatches
	)
}
