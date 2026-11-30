import { prisma } from '$lib/server/prisma'

/**
 * Loads the confirmed ingredient matches of one or more users, merged into one lookup
 * keyed by normalised ingredient text. Later users win, so pass the viewer last for
 * their matches to override the recipe owner's.
 *
 * @param {Array<string|null|undefined>} userIds - Users whose matches apply, lowest priority first
 * @returns {Promise<import('$lib/utils/converter.js').SavedIngredientMatches>}
 */
export async function loadSavedMatches(userIds) {
	const valid = userIds.filter((id) => typeof id === 'string' && id)
	// Keep each user's last (highest priority) position
	const ids = valid.filter((id, index) => valid.lastIndexOf(id) === index)
	if (!ids.length) return {}
	const rows = await prisma.ingredientMatch.findMany({ where: { userId: { in: ids } } })
	/** @type {import('$lib/utils/converter.js').SavedIngredientMatches} */
	const matches = {}
	for (const id of ids) {
		for (const row of rows) {
			if (row.userId !== id) continue
			matches[row.text] = { ingredientName: row.ingredientName, gramsPerCup: row.gramsPerCup }
		}
	}
	return matches
}

/**
 * The users whose saved matches apply when converting a recipe's ingredients, lowest
 * priority first: admins (their matches are the site's defaults), the recipe owner (when
 * the viewer may see the recipe), then the viewer.
 *
 * @param {string|null|undefined} recipeUid - Recipe being converted, if any
 * @param {string|null|undefined} viewerId - Logged-in user, if any
 * @returns {Promise<string[]>}
 */
export async function matchUsersForRecipe(recipeUid, viewerId) {
	const admins = await prisma.authUser.findMany({
		where: { OR: [{ isAdmin: true }, { isRoot: true }] },
		select: { id: true }
	})
	/** @type {string[]} */
	const ids = admins.map((admin) => admin.id)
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
