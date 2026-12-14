import { describe, it, expect } from 'vitest'
import {
	buildAliasIndex,
	getIngredientAliases,
	matchIngredients,
	singularize
} from '$lib/utils/ingredientMatcher'

/**
 * The linked words of a direction and the ingredients each links to.
 *
 * @param {string} text
 * @param {string[]} names - Ingredient names, as the parser gives them
 * @returns {Array<[string, string[]]>}
 */
function links(text, names) {
	const ingredients = names.map((ingredient) => ({ ingredient }))
	const html = matchIngredients(text, ingredients)
	return [...html.matchAll(/data-ing="([\d,]+)"[^>]*><b>([^<]*)<\/b>/g)].map((m) => [
		m[2],
		m[1].split(',').map((i) => names[Number(i)])
	])
}

describe('singularize', () => {
	it.each([
		['eggs', 'egg'],
		['cherries', 'cherry'],
		['tomatoes', 'tomato'],
		['bay leaves', 'bay leaf'],
		['boxes', 'box'],
		['asparagus', 'asparagus'],
		['hummus', 'hummus'],
		['glass', 'glass']
	])('%s → %s', (plural, single) => {
		expect(singularize(plural)).toBe(single)
	})
})

describe('getIngredientAliases', () => {
	const aliases = (/** @type {string} */ name, lang = 'eng') =>
		Object.fromEntries(getIngredientAliases(name, lang).map((a) => [a.text, a.rank]))

	it('ranks the exact name highest, then the name without descriptors', () => {
		const ranks = aliases('organic chicken')
		expect(ranks['organic chicken']).toBe(100)
		expect(ranks.chicken).toBe(90)
	})

	it('drops leading containers and "piece of"', () => {
		expect(aliases('stalks celery').celery).toBe(90)
		expect(aliases('piece of turmeric').turmeric).toBe(90)
		expect(aliases('cloves')).toHaveProperty('cloves', 100)
	})

	it('keeps "cream of tartar" whole', () => {
		const ranks = aliases('cream of tartar')
		expect(ranks).not.toHaveProperty('cream')
		expect(ranks).not.toHaveProperty('tartar')
	})

	it('ranks the head noun above other parts of the name', () => {
		const ranks = aliases('chicken thighs')
		expect(ranks.thighs).toBeGreaterThan(ranks.chicken)
	})

	it('only lets the start of a name stand for it before a part, like thighs or juice', () => {
		expect(aliases('lemon juice')).toHaveProperty('lemon')
		expect(aliases('bread flour')).not.toHaveProperty('bread')
		expect(aliases('vegetable oil')).not.toHaveProperty('vegetable')
	})

	it('never makes an alias of a colour, modifier or vague head on its own', () => {
		expect(aliases('white onion')).not.toHaveProperty('white')
		expect(aliases('dark brown sugar')).not.toHaveProperty('brown')
		expect(aliases('soy sauce')).not.toHaveProperty('sauce')
		expect(aliases('baking powder')).not.toHaveProperty('powder')
	})

	it('splits "salt and pepper" and ignores asides', () => {
		const ranks = aliases('salt and black pepper')
		expect(ranks.salt).toBe(80)
		expect(ranks.pepper).toBeGreaterThan(60)
		expect(aliases('tuna in spring water')).not.toHaveProperty('water')
		expect(aliases('onion (about 150 g), chopped')).toHaveProperty('onion', 90)
	})

	it('includes singular and plural forms', () => {
		const ranks = aliases('large eggs')
		expect(ranks.egg).toBe(90)
		expect(ranks.eggs).toBe(90)
	})

	it('only uses the exact name for other languages', () => {
		expect(Object.keys(aliases('Zwiebel, fein gehackt', 'deu'))).toEqual([
			'zwiebel, fein gehackt',
			'zwiebel, fein gehackts'
		])
	})
})

describe('buildAliasIndex', () => {
	it('skips section headings', () => {
		const index = buildAliasIndex([
			{ ingredient: 'Dough**', originalString: '**Dough**' },
			{ ingredient: 'For the chicken', originalString: 'For the chicken' },
			{ ingredient: 'Sauce:', originalString: 'Sauce:' },
			{ ingredient: 'flour', originalString: '200 g flour' }
		])
		expect([...index.keys()].sort()).toEqual(['flour', 'flours'])
	})
})

// Cases from real recipes in the bundled Paprika export
describe('matchIngredients', () => {
	it('links a short mention to the full ingredient name', () => {
		expect(links('Add the chicken and brown.', ['organic chicken'])).toEqual([
			['chicken', ['organic chicken']]
		])
		expect(links('Sift the flour.', ['unbleached all-purpose flour'])).toEqual([
			['flour', ['unbleached all-purpose flour']]
		])
		expect(links('Scatter the celery.', ['stalks celery'])).toEqual([['celery', ['stalks celery']]])
		expect(links('Broil until chicken is crisp.', ['boneless skinless chicken thighs'])).toEqual([
			['chicken', ['boneless skinless chicken thighs']]
		])
	})

	it('prefers the exact ingredient over a longer one with the same head', () => {
		expect(links('Season with salt.', ['kosher salt', 'salt'])).toEqual([['salt', ['salt']]])
	})

	it('links an ambiguous mention to every equally good ingredient', () => {
		expect(links('Heat the oil.', ['olive oil', 'sesame oil'])).toEqual([
			['oil', ['olive oil', 'sesame oil']]
		])
	})

	it('matches longest first, so a full name wins over its parts', () => {
		expect(links('Whisk the olive oil, then the oil.', ['olive oil', 'sesame oil'])).toEqual([
			['olive oil', ['olive oil']],
			['oil', ['olive oil', 'sesame oil']]
		])
	})

	it('matches singular and plural forms both ways', () => {
		expect(links('Crack the egg.', ['eggs'])).toEqual([['egg', ['eggs']]])
		expect(links('Halve the tomatoes.', ['tomato'])).toEqual([['tomatoes', ['tomato']]])
	})

	it('matches whole words only', () => {
		expect(links('Brush with buttermilk.', ['butter'])).toEqual([])
	})

	it('does not link modifiers or vague words on their own', () => {
		expect(links('Whisk the egg whites.', ['white onion'])).toEqual([])
		expect(links('Pour over the sauce.', ['soy sauce'])).toEqual([])
		expect(links('Slice the bread.', ['bread flour'])).toEqual([])
		expect(links('Spoon over the pan juices.', ['lemon juice'])).toEqual([])
	})

	it('leaves HTML tags from earlier passes alone', () => {
		const html = matchIngredients('Bake <span class="salt">20 min</span> with salt', [
			{ ingredient: 'salt' }
		])
		expect(html).toBe(
			'Bake <span class="salt">20 min</span> with <span class="ing-link text-primary cursor-pointer underline decoration-dotted decoration-1 underline-offset-4" data-ing="0" role="button" tabindex="0"><b>salt</b></span>'
		)
	})

	it('escapes the linked text', () => {
		const html = matchIngredients('Add mac & cheese.', [{ ingredient: 'mac & cheese' }])
		expect(html).toContain('<b>mac &amp; cheese</b>')
	})

	it('returns the text unchanged without ingredients', () => {
		expect(matchIngredients('Add salt.', [])).toBe('Add salt.')
		expect(matchIngredients('', [{ ingredient: 'salt' }])).toBe('')
	})
})
