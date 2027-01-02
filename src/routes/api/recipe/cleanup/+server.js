import { requireAuth } from '$lib/server/authHelpers'
import { runRecipePromptWithLLM } from '$lib/utils/ai'
import { json } from '@sveltejs/kit'
import { resolveAIConfig } from '$lib/server/aiHelpers'
import { parseNutritionInfo, serializeNutritionEntries } from '$lib/utils/nutrition'
import { getNutritionLocale } from '$lib/submodules/recipe-ingredient-parser/src/i18n/nutrition'
import { ingredientProcess } from '$lib/utils/filters'
import { isHeadingIngredient } from '$lib/utils/ingredientMarkers'
import { languageLabels } from '$lib/submodules/recipe-ingredient-parser/src/i18n'

/**
 * The distinct ingredient names (without amounts) from a recipe's ingredient text,
 * skipping Markdown headings, for the AI to use inside amount markers.
 *
 * @param {unknown} ingredients - Newline-separated ingredient lines
 * @param {string} language
 * @returns {string[]}
 */
function ingredientNamesForMarkers(ingredients, language) {
	if (typeof ingredients !== 'string' || !ingredients.trim()) return []
	const lines = ingredients.split('\n').filter((line) => line.trim())
	const names = ingredientProcess(lines, language)
		.filter((ing) => !isHeadingIngredient(ing))
		.map((ing) => (typeof ing?.ingredient === 'string' ? ing.ingredient.trim() : ''))
		.filter(Boolean)
	return [...new Set(names)]
}

/**
 * Prompt rules for ingredient amount markers ({onion}) when summarizing directions:
 * always keep existing ones, and add new ones when the ingredient names are known.
 *
 * @param {string[]} ingredientNames
 * @returns {string}
 */
function markerRules(ingredientNames) {
	const keep = `Ingredient amount markers:
- Text in curly braces, like {onion}, {sugar#2} or {sugar*1/2}, is an ingredient amount marker. The app shows the ingredient's amount next to it.
- Keep every existing marker exactly as written (including anything after # or *), in the step it belongs to.
- Never use curly braces for anything else.`
	if (ingredientNames.length === 0) return keep
	return `${keep}
- Add markers where the cook needs the amount: in the step where an ingredient is measured out or added, wrap its name in curly braces, e.g. "Stir in the {sugar}".
- Inside the braces, write the ingredient name exactly as it appears in this list, even if the sentence's grammar would prefer another form: ${JSON.stringify(ingredientNames)}
- Mark each ingredient only once, at the step where its amount is needed. Don't mark later mentions where the amount no longer matters (e.g. if the onion is diced in one step and fried in a later one, mark only the dicing step), and don't mark anything not in the list.
- If an ingredient is used in parts across several steps, mark each of those steps with the share used, e.g. {sugar*1/2}.
- If two list entries have the same name, add #2 for the second one, e.g. {sugar#2}.`
}

/**
 * AI cleanup of recipe text for logged-in users. Body: `{ type:
 * ingredients|directions|nutrition|suggestions, content, userUnits, language }`, plus
 * `ingredients` (the recipe's ingredient text) for `directions`, so the summary keeps and
 * adds `{ingredient}` amount markers.
 *
 * @param {import('./$types').RequestEvent} event
 * @returns {Promise<Response>}
 */
export async function POST({ request, locals }) {
	requireAuth(locals)
	try {
		const {
			type,
			content,
			ingredients = '',
			userUnits = 'metric',
			language = 'eng'
		} = await request.json()

		if (!type || !content) {
			return json(
				{ error: 'Missing type or content.', code: 'recipeForm.msg.cleanupMissingContent' },
				{ status: 400 }
			)
		}

		const aiConfig = resolveAIConfig(locals, 'text')
		if (!aiConfig.ok) {
			if (type === 'nutrition') {
				const fallback = parseNutritionInfo(content, language)
				return json({
					nutrition: fallback,
					text:
						serializeNutritionEntries(fallback, language) ||
						(typeof content === 'string' ? content.trim() : ''),
					source: 'fallback'
				})
			}
			return aiConfig.response
		}

		const languageName = languageLabels[language] || 'English'
		let prompt = ''

		if (type === 'ingredients') {
			// "Skip Small Units": the user keeps teaspoons and tablespoons rather than grams,
			// the same as unit conversion does (see shouldSkipConversion)
			const keepSpoons = !!locals.user?.skipSmallUnits && userUnits !== 'americanVolumetric'
			const spoonRule = keepSpoons
				? `
- EXCEPTION: teaspoons and tablespoons (and their abbreviations, e.g. tsp, tbsp, TL, EL) are allowed. Keep them exactly as written, never convert them to grams or milliliters. If a spoon measure has a dual unit, keep the spoon measure: "1 tbsp (15ml) oil" → "1 tbsp oil"`
				: ''
			const preferredUnit =
				userUnits === 'metric'
					? 'metric (grams, milliliters, kilograms, liters)'
					: userUnits === 'americanVolumetric'
						? 'US volumetric (cups, tablespoons, teaspoons)'
						: 'imperial (ounces, pounds, pints)'
			const nonPreferredExamples =
				userUnits === 'metric'
					? '"100g (3.5oz) flour" → "100g flour", "1 cup (240ml) milk" → "240ml milk"'
					: userUnits === 'americanVolumetric'
						? '"240ml (1 cup) milk" → "1 cup milk", "28g (1oz) cheese" → "1oz cheese"'
						: '"100g (3.5oz) flour" → "3.5oz flour", "240ml (1 cup) milk" → "1 cup milk"'

			prompt = `You are an ingredient formatting AI that strictly follows unit preferences.

Clean up the following ingredient list according to these rules:

CRITICAL - UNIT HANDLING:
- The user prefers ${preferredUnit} units ONLY
- REMOVE ALL non-preferred units completely. The output must contain ONLY ${userUnits === 'metric' ? 'metric' : userUnits === 'americanVolumetric' ? 'US volumetric' : 'imperial'} measurements
- If dual units are present, keep ONLY the ${userUnits === 'metric' ? 'metric' : userUnits === 'americanVolumetric' ? 'US volumetric' : 'imperial'} one and DELETE the other entirely
- Examples: ${nonPreferredExamples}
- NEVER output both metric and imperial/US units together${spoonRule}

Other formatting rules:
1. Move alternative ingredients after a comma with "or"
   Example: "1 tomato or 0.5 tin tomatoes" → "1 tomato, or 0.5 tin tomatoes"
2. Remove brackets and double brackets, keeping info after comma
   Example: "200g flour (sifted)" → "200g flour, sifted"
3. Move preparation instructions after a comma
   Example: "1 onion (chopped)" → "1 onion, chopped"
4. Remove non-essential conversational text, keep only ingredient data
5. Use decimal numbers (1.5 kg) instead of fractions
6. Avoid prepositions like "of" (write "1.5 kg flour" not "1.5 kg of flour")
7. Write the ingredients in ${languageName}

Return ONLY a JSON object with an "ingredients" array (one cleaned ingredient per line).
Each line should be a separate array element.

Ingredients to clean:
"""${content}"""

Return format:
{
  "ingredients": ["cleaned ingredient 1", "cleaned ingredient 2"]
}`
		} else if (type === 'directions') {
			prompt = `You are a recipe instruction simplification AI.

These recipe instructions are too long and complex. Strip out all the extra explanations and pare them down to the bare essentials needed to cook this recipe.

Rules:
- No steps should be missed out
- Assume an intermediate level of culinary experience
- Remove conversational tone, tips, and extra explanations
- Keep only the essential actions needed to execute the recipe
- Maintain the same number of steps, just make each one more concise
- Each instruction should be a separate array element
- Write the instructions in ${languageName}

${markerRules(ingredientNamesForMarkers(ingredients, language))}

Return ONLY a JSON object with an "instructions" array.

Directions to simplify:
"""${content}"""

Return format:
{
  "instructions": ["Step 1", "Step 2"]
}`
		} else if (type === 'nutrition') {
			const locale = getNutritionLocale(language)
			const perServingPhrase = locale?.perServingPhrases?.[0] || 'Per serving'
			const perServingOptions =
				Array.isArray(locale?.perServingPhrases) && locale.perServingPhrases.length > 0
					? locale.perServingPhrases.join(', ')
					: perServingPhrase
			prompt = `You are a nutrition formatting AI.

Normalize the nutrition text into a clean JSON structure.

Rules:
- Locale/language code: "${language}".
- Keep only nutrient rows and values.
- Preserve units exactly where possible (kcal, g, mg, mcg, IU, %).
- Detect if values are per serving.
- If per-serving is detected, set "perServing": true.
- Do not invent missing values.
- Keep nutrient labels in the same locale as the input text.
- Preferred per-serving label: "${perServingPhrase}".
- Acceptable per-serving phrases for this locale: ${perServingOptions}.

Return ONLY this JSON shape:
{
  "perServing": true,
  "entries": [
    { "name": "Calories", "quantity": 471, "unit": "kcal" }
  ]
}

Nutrition text:
"""${content}"""`
		} else if (type === 'suggestions') {
			prompt = `You are a culinary assistant helping to suggest substitutions and additions for recipes.

Given the recipe below, generate two optional sections:
1. Substitutions – ingredient swaps (dietary alternatives, flavour variations, availability substitutes)
2. Additions – optional ingredients or tweaks that could enhance the dish

Rules:
- Only include a section if you have genuinely useful suggestions for this specific recipe
- If substitutions don't make sense for this recipe, omit the Substitutions section entirely
- If additions don't make sense, omit the Additions section entirely
- Write everything, including the section headings, in ${languageName}
- Write in plain, conversational prose
- Keep it concise — 2–4 suggestions per section at most
- Each section heading must be a markdown H1 (# Substitutions, # Additions), followed by a blank line

Return ONLY a JSON object with a "text" field containing the markdown string.

Recipe:
"""${content}"""

Return format:
{
  "text": "# Substitutions\\n\\n...\\n\\n# Additions\\n\\n..."
}`
		} else {
			return json(
				{ error: 'Invalid cleanup type.', code: 'recipeForm.msg.cleanupInvalidType' },
				{ status: 400 }
			)
		}

		const response = await runRecipePromptWithLLM({
			prompt,
			provider: aiConfig.provider,
			model: aiConfig.model || undefined
		})

		// Extract the relevant field
		if (type === 'ingredients' && response.ingredients) {
			return json({ ingredients: response.ingredients })
		} else if (type === 'directions' && response.instructions) {
			return json({ instructions: response.instructions })
		} else if (type === 'suggestions' && response.text) {
			return json({ text: response.text })
		} else if (type === 'nutrition') {
			if (Array.isArray(response.entries)) {
				const nutrition = {
					perServing: !!response.perServing,
					entries: response.entries
						.map((entry) => ({
							name: entry?.name || 'Nutrient',
							canonicalName: null,
							quantity: Number.isFinite(Number(entry?.quantity)) ? Number(entry.quantity) : null,
							unit: typeof entry?.unit === 'string' ? entry.unit.trim() : null,
							note: typeof entry?.note === 'string' ? entry.note.trim() : null,
							raw: ''
						}))
						.filter((entry) => entry.quantity !== null)
				}
				return json({
					nutrition,
					text: serializeNutritionEntries(nutrition, language),
					source: 'llm'
				})
			}

			const fallback = parseNutritionInfo(content, language)
			return json({
				nutrition: fallback,
				text:
					serializeNutritionEntries(fallback, language) ||
					(typeof content === 'string' ? content.trim() : ''),
				source: 'fallback'
			})
		} else {
			return json(
				{
					error: 'Cleanup failed - invalid response format.',
					code: 'recipeForm.msg.cleanupInvalidResponse'
				},
				{ status: 422 }
			)
		}
	} catch (err) {
		console.error('Cleanup API failed:', err)
		const msg = err.message || ''
		if (msg.includes('429') || msg.includes('quota') || msg.includes('rate')) {
			return json(
				{
					error: 'Rate limit reached. Please wait a moment before trying again.',
					code: 'recipeForm.msg.rateLimit'
				},
				{ status: 429 }
			)
		}
		return json({ error: err.message || 'Failed to clean up content.' }, { status: 500 })
	}
}
