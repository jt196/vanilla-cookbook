/**
 * Ingredient Matcher - Find ingredient names in direction text
 *
 * Matches ingredient names from the recipe's ingredient list and wraps them in styled spans
 * for visual highlighting. Each span carries the indexes of the ingredients it refers to
 * (`data-ing="2"` or `data-ing="2,5"`), so the recipe view can show their amounts on click.
 *
 * Directions rarely repeat an ingredient's full name: "1 organic chicken" is "the chicken",
 * "2 stalks celery, sliced" is "the celery". So besides the exact name, each English
 * ingredient gets shorter aliases:
 * - the name without descriptors ("organic", "boneless", "chopped") or leading containers
 *   ("stalks", "piece of"),
 * - the end of the name, its head noun ("flour" for "all-purpose flour"),
 * - other parts of it ("chicken" for "chicken thighs"), ranked lowest.
 * A mention links to the ingredient(s) with the best-ranked alias for it, so "sugar" links to
 * "sugar" over "brown sugar", and to both "brown sugar" and "caster sugar" when neither is
 * listed plainly. Colours and other modifiers ("white", "dark") and vague heads ("sauce",
 * "powder") never stand alone as aliases.
 *
 * @module ingredientMatcher
 */

/**
 * Generate plural variants of an ingredient name
 *
 * @param {string} name - Ingredient name
 * @returns {string[]} - Array of name variants (singular + plural forms)
 */
export function getPluralVariants(name) {
	if (!name || typeof name !== 'string') return []

	const lowerName = name.toLowerCase()
	const variants = [lowerName]

	// Handle irregular plurals
	const irregulars = {
		egg: 'eggs',
		leaf: 'leaves',
		knife: 'knives',
		loaf: 'loaves',
		potato: 'potatoes',
		tomato: 'tomatoes',
		cherry: 'cherries',
		strawberry: 'strawberries',
		blueberry: 'blueberries',
		cranberry: 'cranberries'
	}

	if (irregulars[lowerName]) {
		variants.push(irregulars[lowerName])
	} else {
		// Regular plural rules
		if (lowerName.endsWith('y') && !/[aeiou]y$/.test(lowerName)) {
			// cherry → cherries (but not toy → toies)
			variants.push(lowerName.slice(0, -1) + 'ies')
		} else if (
			lowerName.endsWith('s') ||
			lowerName.endsWith('x') ||
			lowerName.endsWith('z') ||
			lowerName.endsWith('ch') ||
			lowerName.endsWith('sh')
		) {
			// box → boxes
			variants.push(lowerName + 'es')
		} else {
			// Most common: add 's'
			variants.push(lowerName + 's')
		}
	}

	return variants
}

/**
 * The singular of an English plural noun phrase (its last word), or the phrase itself.
 * Deliberately conservative: "eggs" → "egg", "cherries" → "cherry", "tomatoes" → "tomato",
 * "leaves" → "leaf", but "asparagus" and "hummus" stay as they are. A wrong singular
 * ("molasses" → "molass") is harmless: it just never appears in the directions.
 *
 * @param {string} phrase - Lowercase phrase
 * @returns {string}
 */
export function singularize(phrase) {
	const match = phrase.match(/^(.*?)([\p{L}'’-]+)$/u)
	if (!match) return phrase
	const [, head, word] = match
	/** @type {Record<string, string>} */
	const irregular = { leaves: 'leaf', loaves: 'loaf', knives: 'knife', halves: 'half' }
	let single = word
	if (irregular[word]) single = irregular[word]
	else if (/[^aeiou]ies$/.test(word)) single = word.slice(0, -3) + 'y'
	else if (/(?:[^aeiou]o|ch|sh|x|z|ss)es$/.test(word)) single = word.slice(0, -2)
	else if (/[^su]s$/.test(word) && word.length > 3) single = word.slice(0, -1)
	return head + single
}

/** Words dropped from a name before making aliases: they describe, not name, an ingredient. */
const DESCRIPTORS = new Set(
	`organic fresh freshly large small medium big jumbo extra-large ripe chopped finely roughly
	coarsely diced minced sliced thinly thickly grated shredded crushed boneless skinless skin-on
	bone-in free-range unsalted softened melted cold chilled warm lukewarm room-temperature frozen
	thawed good quality good-quality best homemade store-bought shop-bought packed heaping heaped
	level about approximately optional peeled deseeded seeded trimmed halved beaten lightly sifted
	plus extra-virgin virgin cubed quartered washed rinsed drained leftover day-old stale cooked
	uncooked prepared additional more a an the some few your choice`
		.split(/\s+/)
		.filter(Boolean)
)

/**
 * Words that only qualify the next word, so are never an alias on their own:
 * "white" in "white onion" must not link every "white" in the directions.
 */
const MODIFIERS = new Set(
	`white red green yellow orange black brown dark light sweet hot dry plain all-purpose
	self-raising self-rising strong granulated caster castor powdered icing confectioners kosher sea
	table fine coarse flaky smoked sharp mild mature extra double single heavy whipping sour baby
	young unsweetened sweetened low-fat full-fat fat-free reduced-fat skimmed whole ground instant
	active dried quick rolled toasted roasted raw lean thick thin short long soft hard firm silken
	regular natural pure golden new old wild baking cooking frying`
		.split(/\s+/)
		.filter(Boolean)
)

/** Heads too vague to link alone: "the sauce" is rarely the soy sauce. */
const VAGUE_HEADS = new Set(
	`sauce sauces powder powders seed seeds leaf leaves extract paste flakes mix mixture bits
	pieces piece dough filling spice spices blend chips stuff water juice juices`
		.split(/\s+/)
		.filter(Boolean)
)

/** Measures and containers in front of the ingredient: "2 stalks celery", "a piece of ginger". */
const CONTAINERS = new Set(
	`stalk stalks sprig sprigs clove cloves piece pieces slice slices knob bunch bunches handful
	handfuls pinch pinches head heads can cans tin tins jar jars sheet sheets drop drops dash
	splash quantity packet packets pack packs bag bags box block stick sticks cup cups tablespoon
	tablespoons teaspoon teaspoons tbsp tsp g gram grams kg ml litre liter chunk chunks wedge
	wedges sachet sachets punnet bottle portion portions fillet fillets rasher rashers strip strips`
		.split(/\s+/)
		.filter(Boolean)
)

/** Glue words that never start or end an alias. */
const STOPWORDS = new Set(
	`and or of the a an for to with in on at by from into your plus nor any each this that it
	you we them they these those if not`.split(/\s+/)
)

/**
 * Parts of an ingredient: only before these may the start of a name stand for it,
 * "chicken" for "chicken thighs" or "lemon" for "lemon juice". Others, like "bread" for
 * "bread flour" or "vegetable" for "vegetable oil", would link the wrong thing.
 */
const PARTS = new Set(
	`breast breasts thigh thighs leg legs wing wings drumstick drumsticks belly shoulder butt loin
	tenderloin chop chops mince fillet fillets steak steaks cutlet cutlets ribs shank shanks neck
	cheek cheeks juice zest rind peel head heads stalk stalks florets bones carcass meat`
		.split(/\s+/)
		.filter(Boolean)
)

/** Words after which the rest of a name is an aside: "tuna in spring water", "stock from poaching". */
const CUT_WORDS = new Set(['in', 'from', 'for', 'like', 'such', 'to', 'with', 'if', 'e.g'])

/**
 * Lowercase words of a name, without punctuation or numbers.
 *
 * @param {string} text
 * @returns {string[]}
 */
const words = (text) => text.toLowerCase().match(/[\p{L}][\p{L}'’-]*/gu) ?? []

/**
 * @typedef {Object} IngredientAlias
 * @property {string} text - Lowercase alias as it may appear in the directions
 * @property {number} rank - Higher is a closer match to the ingredient's name
 */

/**
 * The phrases that may stand for an ingredient in its recipe's directions, ranked: the exact
 * name (100), the name without descriptors (90), parts of an "a and b" name (80), the head
 * noun phrase (60+), and other parts of the name (30+). Plural and singular forms of each are
 * included. For languages other than English only the exact name (and its plural) is used.
 *
 * @param {string} name - The parsed ingredient name, e.g. "boneless skinless chicken thighs"
 * @param {string} [lang='eng'] - Recipe language
 * @returns {IngredientAlias[]}
 */
export function getIngredientAliases(name, lang = 'eng') {
	if (!name || typeof name !== 'string') return []
	/** @type {Map<string, number>} */
	const ranks = new Map()
	/**
	 * @param {string} text
	 * @param {number} rank
	 */
	const add = (text, rank) => {
		const clean = text.trim().toLowerCase().replace(/\s+/g, ' ')
		if (clean.length < 3) return
		for (const variant of new Set([...getPluralVariants(clean), singularize(clean)])) {
			if ((ranks.get(variant) ?? -1) < rank) ranks.set(variant, rank)
		}
	}

	add(name, 100)
	if (lang !== 'eng') {
		return [...ranks].map(([text, rank]) => ({ text, rank }))
	}

	// Ignore asides after a comma or in brackets: "onion (about 150 g), chopped"
	const main = name.replace(/\([^)]*\)/g, ' ').split(/[,;:]/)[0]
	for (const part of main.split(/\s+(?:and|or|&|\/)\s+|\//)) {
		let tokens = words(part)
		const cut = tokens.findIndex((word, i) => i > 0 && CUT_WORDS.has(word))
		if (cut > 0) tokens = tokens.slice(0, cut)
		// "piece of ginger" → "ginger"; but "cream of tartar" is one name
		const of = tokens.indexOf('of')
		if (of > 0) {
			const before = tokens.slice(0, of).filter((w) => !DESCRIPTORS.has(w))
			if (before.every((w) => CONTAINERS.has(w))) tokens = tokens.slice(of + 1)
			else {
				add(tokens.join(' '), 90)
				continue
			}
		}
		tokens = tokens.filter((w) => !DESCRIPTORS.has(w))
		while (tokens.length && STOPWORDS.has(tokens[0])) tokens = tokens.slice(1)
		while (tokens.length && STOPWORDS.has(tokens[tokens.length - 1])) tokens = tokens.slice(0, -1)
		// Leading containers: "stalks celery", but not "cloves" on its own (the spice)
		while (tokens.length > 1 && CONTAINERS.has(tokens[0])) tokens = tokens.slice(1)
		// A long "name" is a note or a misparse: only its exact text links
		if (!tokens.length || tokens.length > 5) continue

		const isWhole = part === main
		addPhrase(tokens, tokens.length - 1, isWhole ? 90 : 80)
		// Shorter phrases: those ending in the head noun rank above the rest
		for (let len = tokens.length - 1; len >= 1; len--) {
			for (let start = 0; start + len <= tokens.length; start++) {
				const isHead = start + len === tokens.length
				if (!isHead && !tokens.slice(start + len).every((w) => PARTS.has(w))) continue
				addPhrase(tokens.slice(start, start + len), len, (isHead ? 60 : 30) + len)
			}
		}
	}

	/**
	 * @param {string[]} phrase
	 * @param {number} len
	 * @param {number} rank
	 */
	function addPhrase(phrase, len, rank) {
		const last = phrase[phrase.length - 1]
		if (MODIFIERS.has(last) || STOPWORDS.has(last) || STOPWORDS.has(phrase[0])) return
		if (phrase.length === 1 && VAGUE_HEADS.has(last) && rank < 80) return
		add(phrase.join(' '), rank)
	}

	return [...ranks].map(([text, rank]) => ({ text, rank }))
}

/**
 * Escape special regex characters in a string
 *
 * @param {string} str - String to escape
 * @returns {string} - Escaped string safe for regex
 */
function escapeRegex(str) {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Highlighted, with a dotted underline that says it can be tapped for the amount */
const LINK_CLASS =
	'ing-link text-primary cursor-pointer underline decoration-dotted decoration-1 underline-offset-4'

/** @param {string} str */
const escapeHtml = (str) =>
	str
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#039;')

/**
 * Whether a parsed ingredient line is a section heading rather than an ingredient:
 * "# Topping", "**Dough**", "For the sauce:" or "For the chicken".
 *
 * @param {{ ingredient?: unknown, originalString?: unknown }} ing
 * @returns {boolean}
 */
const isHeading = (ing) => {
	const source = typeof ing?.originalString === 'string' ? ing.originalString : ing?.ingredient
	if (typeof source !== 'string') return false
	return (
		/^\s*#/.test(source) ||
		/^\s*\*\*[^*]+\*\*/.test(source) ||
		/:[\s*_]*$/.test(source) ||
		/^\s*for the\s[^\d]*$/i.test(source)
	)
}

/**
 * Map each alias to the indexes of the ingredients it stands for: only those for which it has
 * the best rank, so "sugar" picks "sugar" over "brown sugar" but both of two kinds of sugar.
 *
 * @param {Array<{ ingredient?: unknown, originalString?: unknown }>} ingredients
 * @param {string} [lang='eng']
 * @returns {Map<string, number[]>}
 */
export function buildAliasIndex(ingredients, lang = 'eng') {
	/** @type {Map<string, { rank: number, idxs: number[] }>} */
	const best = new Map()
	ingredients.forEach((ing, idx) => {
		if (typeof ing?.ingredient !== 'string' || isHeading(ing)) return
		for (const { text, rank } of getIngredientAliases(ing.ingredient, lang)) {
			const entry = best.get(text)
			if (!entry || rank > entry.rank) best.set(text, { rank, idxs: [idx] })
			else if (rank === entry.rank && !entry.idxs.includes(idx)) entry.idxs.push(idx)
		}
	})
	return new Map([...best].map(([text, { idxs }]) => [text, idxs]))
}

/**
 * Match ingredient names in direction text and wrap them in styled spans
 *
 * Matching strategy:
 * 1. The exact name, or a shorter alias of it (see `getIngredientAliases`), ignoring case
 * 2. Plural and singular forms: "egg" ↔ "eggs", "cherry" ↔ "cherries"
 * 3. Whole words only: "butter" ≠ "butterfly"
 * 4. Longest first: "chicken breast" before "chicken"
 * 5. Text inside HTML tags (from temperature/timing highlighting) is left alone
 *
 * Output format:
 * "Add the butter" →
 * "Add the <span class=\"ing-link ...\" data-ing=\"0\" ...><b>butter</b></span>"
 *
 * @param {string} text - Direction text
 * @param {Array<object>} ingredients - Array of ingredient objects with at least { ingredient: string }
 * @param {string} [lang='eng'] - Recipe language; fuzzy aliases are English only
 * @returns {string} - Text with ingredient names wrapped in styled spans
 */
export function matchIngredients(text, ingredients, lang = 'eng') {
	if (!text || typeof text !== 'string') return text
	if (!ingredients || !Array.isArray(ingredients) || ingredients.length === 0) return text

	const index = buildAliasIndex(ingredients, lang)
	if (index.size === 0) return text

	const alternatives = [...index.keys()].sort((a, b) => b.length - a.length).map(escapeRegex)
	const pattern = new RegExp(
		`(?<![\\p{L}\\p{N}])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}])`,
		'giu'
	)

	// Only text between tags is matched; tags pass through unchanged
	return text
		.split(/(<[^>]*>)/)
		.map((piece, i) =>
			i % 2 === 1
				? piece
				: piece.replace(pattern, (matched) => {
						const idxs = index.get(matched.toLowerCase().replace(/\s+/g, ' '))
						if (!idxs) return matched
						return (
							`<span class="${LINK_CLASS}" data-ing="${idxs.join(',')}" role="button" tabindex="0">` +
							`<b>${escapeHtml(matched)}</b></span>`
						)
					})
		)
		.join('')
}
