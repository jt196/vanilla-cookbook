import { prisma } from '$lib/server/prisma'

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
	const rows = await prisma.ingredientMatch.findMany({ orderBy: { updatedAt: 'asc' } })
	/** @type {import('$lib/utils/converter.js').SavedIngredientMatches} */
	const matches = {}
	/** @param {typeof rows[number]} row */
	const apply = (row) => {
		matches[row.text] = {
			ingredientName: row.ingredientName,
			gramsPerCup: row.gramsPerCup,
			mine: !!viewerId && row.userId === viewerId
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
