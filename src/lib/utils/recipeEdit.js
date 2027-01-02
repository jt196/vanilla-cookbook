import { languageLabels } from '$lib/submodules/recipe-ingredient-parser/src/i18n'

/** Recipe columns the AI may read and change, in the order they're shown for review. */
export const AI_EDIT_FIELDS = /** @type {const} */ ([
	'name',
	'description',
	'servings',
	'prep_time',
	'cook_time',
	'total_time',
	'ingredients',
	'equipment',
	'directions',
	'notes',
	'nutritional_info'
])

/** Fields a recipe can't do without: an empty answer for one means "no change". */
const NEVER_EMPTIED = ['name', 'ingredients', 'directions']

/** Longest instruction accepted, in characters. */
export const MAX_INSTRUCTION = 2000

/** Longest recipe accepted, in characters. A longer one is refused, never cut short. */
export const MAX_RECIPE = 40000

/**
 * Recipe text by column, e.g. `{ name: 'Pancakes', ingredients: '2 eggs\n100g flour' }`.
 * @typedef {Partial<Record<typeof AI_EDIT_FIELDS[number], string>>} RecipeText
 */

/**
 * The editable text of a recipe, leaving out empty fields and everything else on it.
 *
 * @param {Record<string, any>} recipe
 * @returns {RecipeText}
 */
export function pickRecipeText(recipe) {
	/** @type {RecipeText} */
	const text = {}
	for (const field of AI_EDIT_FIELDS) {
		const value = recipe[field]
		if (typeof value === 'string' && value.trim()) text[field] = value
	}
	return text
}

/**
 * Prompt asking the AI to change a recipe and return only the fields it changed.
 *
 * @param {{ recipe: RecipeText, instruction: string, language?: string }} options
 *   `language` is the app language code for the summary; the recipe keeps its own language.
 * @returns {string}
 */
export function buildRecipeEditPrompt({ recipe, instruction, language = 'eng' }) {
	const languageName = languageLabels[language] || 'English'

	return `
You are a recipe editing AI. Change the recipe below by following the user's instruction.

Rules:
- Do what the instruction asks and nothing more. Leave everything else exactly as written.
- Keep the recipe consistent: a changed ingredient must also change in the directions, and in the name, description, equipment, times or servings where they no longer fit.
- Keep the recipe's own language, units and style unless the instruction asks otherwise.
- "ingredients" and "equipment" have one item per line. "directions" and "notes" are Markdown. Keep line breaks, blank lines and headings.
- Write new ingredient lines with decimal numbers (1.5 kg, not 1 1/2 kg), no "of" ("200g flour"), and preparation after a comma ("1 onion, diced").
- Times are ISO 8601 durations, e.g. "PT1H30M".
- Text in curly braces in the directions, like {onion}, {sugar#2} or {sugar*1/2}, is an ingredient amount marker. Keep the braces and anything after # or *. If you rename that ingredient, write its new name inside the braces, exactly as in the ingredient line but without the amount and preparation.
- Don't invent nutrition values unless asked. If your changes make the existing "nutritional_info" wrong, set it to "".
- If the instruction is a question, or needs no change to the recipe, return empty "changes" and answer in "summary".

Return raw JSON only, no Markdown fences or commentary, in this shape:
{
  "changes": { "ingredients": "the full new text of each field you changed" },
  "summary": "one or two sentences in ${languageName} on what you changed"
}
- "changes" holds only the fields you changed, each with its complete new text as a string. The field names are: ${AI_EDIT_FIELDS.join(', ')}.
- Write "summary" last.

Recipe JSON:
${JSON.stringify(recipe, null, 2)}

Instruction:
"""${instruction}"""
`
}

/**
 * A field value from the AI as text. Models sometimes return a list for multi-line fields.
 *
 * @param {unknown} value
 * @returns {string | null} null when it isn't usable as text.
 */
function toText(value) {
	if (value === null) return ''
	if (typeof value === 'number') return String(value)
	if (typeof value === 'string') return value.trim()
	if (Array.isArray(value) && value.every((line) => typeof line === 'string')) {
		return value.join('\n').trim()
	}
	return null
}

/**
 * Check the AI's answer and keep only real changes to editable fields.
 *
 * The prompt asks for the summary last, so an answer without one was probably cut off and
 * may be missing changes: it's rejected rather than offered as half an edit.
 *
 * @param {any} response - Parsed JSON from `editRecipeWithLLM`
 * @param {Record<string, any>} recipe - The recipe as it was sent
 * @returns {{ changes: RecipeText, summary: string } | null} null when the answer is unusable.
 */
export function readRecipeEdit(response, recipe) {
	const { changes: raw, summary } = response ?? {}
	if (typeof summary !== 'string' || !summary.trim()) return null
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null

	/** @type {RecipeText} */
	const changes = {}
	for (const field of AI_EDIT_FIELDS) {
		if (!(field in raw)) continue
		const text = toText(raw[field])
		if (text === null || text === (recipe[field] ?? '').trim()) continue
		if (!text && NEVER_EMPTIED.includes(field)) continue
		changes[field] = text
	}
	return { changes, summary: summary.trim() }
}

/**
 * Compare two texts line by line, ignoring blank lines.
 *
 * @param {string | null | undefined} before
 * @param {string | null | undefined} after
 * @returns {Array<{ type: 'same' | 'removed' | 'added', text: string }>} In reading order,
 *   with removed lines before the ones that replace them.
 */
export function diffLines(before, after) {
	const split = (/** @type {string | null | undefined} */ text) =>
		(text ?? '')
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean)
	const a = split(before)
	const b = split(after)

	// common[i][j]: length of the longest common subsequence of a[i..] and b[j..]
	const common = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			common[i][j] =
				a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
		}
	}

	/** @type {Array<{ type: 'same' | 'removed' | 'added', text: string }>} */
	const lines = []
	let i = 0
	let j = 0
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && a[i] === b[j]) {
			lines.push({ type: 'same', text: a[i] })
			i++
			j++
		} else if (i < a.length && (j === b.length || common[i + 1][j] >= common[i][j + 1])) {
			lines.push({ type: 'removed', text: a[i++] })
		} else {
			lines.push({ type: 'added', text: b[j++] })
		}
	}
	return lines
}
