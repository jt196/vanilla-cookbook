import { findSuitableUnit } from '$lib/utils/units'
import { fuseConfig } from '$lib/utils/config'
import { getSymbol } from '$lib/submodules/recipe-ingredient-parser/src/index.js'
import { i18nMap } from '$lib/submodules/recipe-ingredient-parser/src/i18n'
import { parseTimings } from './timingParser.js'
import { matchIngredients } from './ingredientMatcher.js'
import { formatAroundMarkers, renderMarker } from './ingredientMarkers.js'

// Get units data for a given language (defaults to English)
function getUnitsDataForLang(lang = 'eng') {
	return i18nMap[lang]?.unitsData ?? i18nMap.eng.unitsData
}

/**
 * Finds unit data by searching through unit names.
 * @param {string} unitName - The unit name to search for
 * @param {string} [lang='eng'] - Language key for units data
 * @returns {Object|null} Unit data with canonical name, or null if not found
 */
function findUnitData(unitName, lang = 'eng') {
	if (!unitName) return null

	const unitsData = getUnitsDataForLang(lang)
	const lowerName = unitName.toLowerCase()

	// Try direct lookup first
	if (unitsData[lowerName]) {
		return { canonical: lowerName, ...unitsData[lowerName] }
	}

	// Search through all unit names
	for (const [canonical, data] of Object.entries(unitsData)) {
		if (data.names.map((n) => n.toLowerCase()).includes(lowerName)) {
			return { canonical, ...data }
		}
	}

	return null
}

/**
 * Converts a quantity from one unit to another.
 *
 * @param {number} quantity - The quantity of the 'from' unit.
 * @param {string} from - The original unit to be converted.
 * @param {string} [to='grams'] - The unit to be converted to.
 * @returns {{ quantity?: number, unit?: string, error?: string }} The converted quantity and
 *   unit, or `error` (and no quantity) if the conversion is impossible.
 */
export const converter = (quantity, from, to = 'grams') => {
	if (quantity <= 0) return { error: 'Quantity must be greater than 0' }

	// Check if 'from' or 'to' is null or undefined
	if (!from) return { quantity, unit: to } // return original quantity and target unit
	if (!to) return { error: 'Target unit is missing' }

	const fromVal = from.length > 1 ? from.toLowerCase() : from
	const toVal = to.length > 1 ? to.toLowerCase() : to

	const fromUnitData = findUnitData(fromVal)
	const toUnitData = findUnitData(toVal)

	if (!fromUnitData) return { error: `Unit unknown: ${fromVal}` }
	if (!toUnitData) return { error: `Unit unknown: ${toVal}` }

	// Get conversion factors - support both weight (grams) and volume (milliliters)
	const fromUnitGrams =
		fromUnitData.conversionFactor?.grams ?? fromUnitData.conversionFactor?.milliliters ?? 0
	const toUnitGrams =
		toUnitData.conversionFactor?.grams ?? toUnitData.conversionFactor?.milliliters ?? 0

	if (!fromUnitGrams) return { error: `Unit unknown: ${fromVal}` }
	if (!toUnitGrams) return { error: `Unit unknown: ${toVal}` }

	const ratio = fromUnitGrams / toUnitGrams
	const total = ratio * quantity

	return { quantity: total, unit: to }
}

/**
 * Determines the dominant measurement system used in an array of ingredients.
 *
 * @param {Array} ingredientArray - An array of ingredient objects.
 * @returns {{system: string, counts: Object}} - The dominant system and the counts of each system.
 */
export const determineSystem = (ingredientArray = []) => {
	const systemCounts = {
		metric: 0,
		imperial: 0,
		americanVolumetric: 0
	}

	ingredientArray.forEach((ingredient) => {
		const system = ingredient.unitSystem
		if (system && Object.hasOwn(systemCounts, system)) {
			systemCounts[system]++
		}
	})

	// Early return if mixed imperial + americanVolumetric => prefer americanVolumetric
	if (systemCounts.imperial > 0 && systemCounts.americanVolumetric > 0) {
		return { system: 'americanVolumetric', counts: systemCounts }
	}

	let dominantSystem = null
	let maxCount = 0
	let inconclusive = false

	Object.keys(systemCounts).forEach((system) => {
		if (systemCounts[system] > maxCount) {
			maxCount = systemCounts[system]
			dominantSystem = system
			inconclusive = false
		} else if (systemCounts[system] === maxCount) {
			inconclusive = true
		}
	})

	if (inconclusive) {
		return { system: 'inconclusive', counts: systemCounts }
	}
	// If nothing was detected, default to metric as a safe baseline.
	if (!dominantSystem) {
		return { system: 'metric', counts: systemCounts }
	}
	return { system: dominantSystem, counts: systemCounts }
}

// Fuse results per index and query. The ingredient table only changes on reseed, which
// builds a new index, so cached results never go stale; capped to bound memory.
const searchCache = new WeakMap()
const SEARCH_CACHE_LIMIT = 5000

/**
 * `fuse.search(query)`, remembered per index. Fuzzy search over the ingredient table is
 * the slow part of unit conversion, and the same queries ("flour", "sugar", ...) recur
 * across ingredients, recipes and repeated toggles.
 *
 * @param {import('fuse.js').default<any>} fuse
 * @param {string} query
 * @returns {Array<{ item: any, score?: number }>}
 */
export function cachedSearch(fuse, query) {
	let cache = searchCache.get(fuse)
	if (!cache) searchCache.set(fuse, (cache = new Map()))
	let result = cache.get(query)
	if (!result) {
		if (cache.size >= SEARCH_CACHE_LIMIT) cache.clear()
		result = fuse.search(query)
		cache.set(query, result)
	}
	return result
}

/**
 * @typedef {Object} SavedIngredientMatch
 * @property {string} ingredientName - Name of the confirmed Ingredient row
 * @property {number} gramsPerCup - Its density, snapshotted when the match was saved
 * @property {boolean} [mine] - Saved by the viewer (so they can forget it), not by someone else
 * @property {boolean} [custom] - A density the user set themselves, not a row of the table
 */

/**
 * @typedef {Record<string, SavedIngredientMatch>} SavedIngredientMatches
 * Confirmed matches keyed by `normalizeMatchText(ingredient)`.
 */

/**
 * @typedef {'confirmed'|'exact'|'likely'|'guess'|'none'} MatchConfidence
 */

/**
 * Normalises an ingredient name into the key used for saved matches: lower case, tags
 * and surrounding punctuation stripped, whitespace collapsed. "Yellow  Onions," and
 * "yellow onions" share one key.
 *
 * @param {string|null|undefined} text - Parsed ingredient name (not the whole line)
 * @returns {string} The key, or '' for empty input
 */
export function normalizeMatchText(text) {
	if (typeof text !== 'string') return ''
	return text
		.replace(/<[^>]*>/g, ' ')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.replace(/^[\s.,;:*()-]+|[\s.,;:*()-]+$/g, '')
}

/**
 * How far to trust a density match. Fuse scores alone mislead: "flour" scores 0.008
 * against "Flour (self-raising)", so only a name that equals the search text counts as
 * exact (word order and punctuation aside); any other strict match is "likely", looser
 * passes a "guess".
 *
 * @param {string} matchType - From findIngredientDensity ('confirmed', 'exact', 'instruction', 'fuzzy', 'word', 'fallback')
 * @param {string} query - The ingredient name that was searched
 * @param {string} [matchedName] - The matched Ingredient's name
 * @returns {MatchConfidence}
 */
export function matchConfidence(matchType, query, matchedName) {
	if (matchType === 'confirmed') return 'confirmed'
	if (matchType === 'fallback' || !matchedName) return 'none'
	// Same words in any order: "Onions, chopped" is an exact match for "chopped onions"
	const simplify = (/** @type {string} */ value) =>
		normalizeMatchText(value)
			.replace(/[^\p{L}\p{N} ]+/gu, ' ')
			.split(' ')
			.filter(Boolean)
			.sort()
			.join(' ')
	if (simplify(query) === simplify(matchedName)) return 'exact'
	return matchType === 'exact' || matchType === 'instruction' ? 'likely' : 'guess'
}

/**
 * Finds ingredient density: a match the user saved wins, otherwise Fuse fuzzy matching
 * (see `fuzzyIngredientDensity`). Adds `matchConfidence` to the result.
 *
 * @param {string} ingredient - The ingredient name to search for
 * @param {import('fuse.js').default<any>} fuse - Fuse instance configured with ingredient database
 * @param {Array<string>} [instructions=[]] - Optional preparation instructions (sliced, chopped, etc.)
 * @param {SavedIngredientMatches} [savedMatches] - The user's confirmed matches
 * @returns {{ingredient: {name: string, gramsPerCup: number}, usedDefaultDensity: boolean, matchType: string, matchedWord?: string, matchScore: number, matchConfidence: MatchConfidence, matchMine?: boolean, matchText: string}} Matched ingredient and metadata (`matchText` is the key a saved match uses)
 */
function findIngredientDensity(ingredient, fuse, instructions = [], savedMatches) {
	const matchText = normalizeMatchText(ingredient)
	const saved = savedMatches?.[matchText]
	if (saved) {
		return {
			ingredient: {
				name: saved.ingredientName,
				gramsPerCup: saved.gramsPerCup,
				...(saved.custom && { custom: true })
			},
			usedDefaultDensity: false,
			matchType: 'confirmed',
			matchScore: 0,
			matchConfidence: 'confirmed',
			matchMine: !!saved.mine,
			matchText
		}
	}
	const result = fuzzyIngredientDensity(ingredient, fuse, instructions)
	// "walnuts" + "chopped" is exactly "Chopped Walnuts": judge with the instructions too
	const withInstructions = `${(instructions ?? []).join(' ')} ${ingredient}`
	const confidence = [ingredient, withInstructions]
		.map((query) => matchConfidence(result.matchType, query, result.ingredient?.name))
		.includes('exact')
		? 'exact'
		: matchConfidence(result.matchType, ingredient, result.ingredient?.name)
	return {
		...result,
		matchConfidence: confidence,
		matchText
	}
}

/**
 * Finds ingredient density using Fuse fuzzy matching with multi-word fallback.
 *
 * This function attempts to match ingredients in four passes:
 * 1. Ingredient + instructions (e.g., "sliced onions") with strict threshold - if instructions provided
 * 2. Full ingredient name with strict threshold
 * 3. Individual words (for multi-word ingredients like "yellow onions") with relaxed threshold
 * 4. Water density as final fallback
 *
 * @param {string} ingredient - The ingredient name to search for
 * @param {import('fuse.js').default<any>} fuse - Fuse instance configured with ingredient database
 * @param {Array<string>} [instructions=[]] - Optional preparation instructions (sliced, chopped, etc.)
 * @returns {{ingredient: Object, usedDefaultDensity: boolean, matchType: string, matchedWord?: string, matchScore: number}} Matched ingredient and metadata
 */
function fuzzyIngredientDensity(ingredient, fuse, instructions = []) {
	// Pass 1: Try with instructions included (if provided)
	if (instructions && instructions.length > 0) {
		const withInstructions = `${instructions.join(' ')} ${ingredient}`.trim()
		const instructionResult = cachedSearch(fuse, withInstructions)
		if (instructionResult.length > 0 && instructionResult[0].score < fuseConfig.strictThreshold) {
			return {
				ingredient: instructionResult[0].item,
				usedDefaultDensity: false,
				matchType: 'instruction',
				matchScore: instructionResult[0].score
			}
		}
	}

	// Pass 2: Try full ingredient name with strict threshold
	const result = cachedSearch(fuse, ingredient)
	if (result.length > 0 && result[0].score < fuseConfig.strictThreshold) {
		return {
			ingredient: result[0].item,
			usedDefaultDensity: false,
			matchType: 'exact',
			matchScore: result[0].score
		}
	}

	// Pass 3: Accept the same full-name result at the relaxed threshold
	const relaxedMatch =
		result.length > 0 && result[0].score < fuseConfig.relaxedThreshold
			? {
					ingredient: result[0].item,
					usedDefaultDensity: false,
					matchType: 'fuzzy',
					matchScore: result[0].score
				}
			: null

	// Pass 4: Try individual words for multi-word ingredients (skip short words)
	let bestWordMatch = null
	const words = ingredient
		.toLowerCase()
		.split(/\s+/)
		.filter((word) => word.length >= fuseConfig.minWordLength)

	// If relaxed match covers all significant words, prefer it immediately
	if (
		relaxedMatch &&
		words.length > 1 &&
		words.every((word) => relaxedMatch.ingredient.name.toLowerCase().includes(word))
	) {
		return relaxedMatch
	}

	// Pass 4b If no relaxed match, try manual unordered match against dataset (handles comma-separated names)
	if (!relaxedMatch && words.length > 1 && Array.isArray(fuse._docs)) {
		const unorderedMatch = fuse._docs.find(
			(doc) =>
				typeof doc?.name === 'string' &&
				words.every((word) => doc.name.toLowerCase().includes(word))
		)
		if (unorderedMatch) {
			return {
				ingredient: unorderedMatch,
				usedDefaultDensity: false,
				matchType: 'fuzzy',
				matchScore: fuseConfig.relaxedThreshold // approximate
			}
		}
	}

	if (words.length > 1) {
		for (const word of words) {
			const wordResult = cachedSearch(fuse, word)
			if (wordResult.length > 0 && wordResult[0].score < fuseConfig.relaxedThreshold) {
				const candidate = {
					ingredient: wordResult[0].item,
					usedDefaultDensity: false,
					matchType: 'word',
					matchedWord: word,
					matchScore: wordResult[0].score
				}
				if (!bestWordMatch || candidate.matchScore < bestWordMatch.matchScore) {
					bestWordMatch = candidate
				}
			}
		}
	}

	// Choose the better of relaxed full-name vs best word match (prefer better score)
	if (relaxedMatch && (!bestWordMatch || relaxedMatch.matchScore < bestWordMatch.matchScore)) {
		return relaxedMatch
	}
	if (bestWordMatch) {
		return bestWordMatch
	}

	// Pass 5: Fallback - Use water density if no match found
	return {
		ingredient: { name: 'Water (default)', gramsPerCup: 236.588 }, // 1g/ml → 236.588g per cup
		usedDefaultDensity: true,
		matchType: 'fallback',
		matchScore: 1
	}
}

/**
 * The match fields a density conversion copies onto its result, so the UI can show what
 * the ingredient matched and how sure that is.
 *
 * @param {ReturnType<typeof findIngredientDensity>} matchResult
 * @returns {{matchType: string, matchedWord?: string, matchScore: number, matchConfidence: MatchConfidence, matchMine?: boolean, matchText: string}}
 */
function matchMetadata(matchResult) {
	return {
		matchType: matchResult.matchType,
		matchedWord: matchResult.matchedWord,
		matchScore: matchResult.matchScore,
		matchConfidence: matchResult.matchConfidence,
		matchMine: matchResult.matchMine,
		matchText: matchResult.matchText
	}
}

/**
 * Converts metric volumetric units (milliliters/liters) to americanVolumetric (cups/tbsp/tsp).
 *
 * This is a direct volume-to-volume conversion that doesn't require ingredient density.
 *
 * @param {Object} ingredientObj - The ingredient object to convert
 * @param {string} fromUnit - Source unit (milliliter or liter)
 * @param {number} quantity - Amount to convert
 * @param {string} lang - Language code for symbols
 * @returns {Object} Converted ingredient object
 */
function convertMetricVolumetricToAmerican(ingredientObj, fromUnit, quantity, lang) {
	// Convert to cups
	const { quantity: convertedQuantity, error } = converter(quantity, fromUnit, 'cups')
	if (error) {
		return { error }
	}

	// Use this quantity to determine the suitable unit
	const targetUnit = findSuitableUnit('americanVolumetric', convertedQuantity * 236.588)

	// Convert from cup to target unit
	const { quantity: convertedQuantityFinal } = converter(convertedQuantity, 'cup', targetUnit)

	// Return the object
	return {
		...ingredientObj,
		quantity: Number(convertedQuantityFinal).toFixed(2),
		unit: targetUnit,
		unitPlural: targetUnit + 's',
		symbol: getSymbol(targetUnit, lang),
		minQty: Number(convertedQuantityFinal).toFixed(2),
		maxQty: Number(convertedQuantityFinal).toFixed(2)
	}
}

/**
 * Converts weight (grams) to americanVolumetric units using ingredient-specific density.
 *
 * @param {Object} ingredientObj - The ingredient object to convert
 * @param {number} quantityInGrams - Weight in grams
 * @param {Object} dryIngredient - Ingredient density data (with gramsPerCup)
 * @param {boolean} usedDefaultDensity - Whether water density was used as fallback
 * @param {string} lang - Language code for symbols
 * @returns {Object} Converted ingredient object
 */
function convertToAmericanVolumetric(
	ingredientObj,
	quantityInGrams,
	dryIngredient,
	usedDefaultDensity,
	lang
) {
	let convertedQuantity = quantityInGrams / dryIngredient.gramsPerCup
	const targetUnit = findSuitableUnit('americanVolumetric', convertedQuantity * 236.588)

	const convertCupsToTargetUnit = (cupsValue) => {
		let value = cupsValue
		let decimalPlaces = 2 // Default for cups
		if (targetUnit === 'tablespoon') {
			value *= 16 // 1 cup = 16 tablespoons
			decimalPlaces = 1
		} else if (targetUnit === 'teaspoon') {
			value *= 48 // 1 cup = 48 teaspoons
			decimalPlaces = 1
		}
		return parseFloat(value.toFixed(decimalPlaces))
	}

	convertedQuantity = convertCupsToTargetUnit(convertedQuantity)

	const minQtyGrams = ingredientObj.minQty ?? ingredientObj.quantity
	const maxQtyGrams = ingredientObj.maxQty ?? ingredientObj.quantity
	const convertedMinQty =
		minQtyGrams !== null && minQtyGrams !== undefined
			? convertCupsToTargetUnit(Number(minQtyGrams) / dryIngredient.gramsPerCup)
			: convertedQuantity
	const convertedMaxQty =
		maxQtyGrams !== null && maxQtyGrams !== undefined
			? convertCupsToTargetUnit(Number(maxQtyGrams) / dryIngredient.gramsPerCup)
			: convertedQuantity

	return {
		...ingredientObj,
		dryIngredient,
		quantity: convertedQuantity,
		unit: targetUnit,
		unitPlural: targetUnit + 's',
		symbol: getSymbol(targetUnit, lang),
		minQty: convertedMinQty,
		maxQty: convertedMaxQty,
		usedDefaultDensity
	}
}

/**
 * Converts americanVolumetric units to metric (grams/kg) using ingredient-specific density.
 *
 * @param {Object} ingredientObj - The ingredient object to convert
 * @param {number} quantityInOriginalUnit - Amount in original unit (cup, tsp, tbsp, etc.)
 * @param {string} fromUnit - Source unit name
 * @param {Object} dryIngredient - Ingredient density data (with gramsPerCup)
 * @param {boolean} usedDefaultDensity - Whether water density was used as fallback
 * @param {string} lang - Language code for symbols
 * @returns {Object|null} Converted ingredient object, or null if unit not supported
 */
function convertAmericanVolumetricToMetric(
	ingredientObj,
	quantityInOriginalUnit,
	fromUnit,
	dryIngredient,
	usedDefaultDensity,
	lang
) {
	// Only run the conversion if the units match up with the AmVol units
	if (
		fromUnit !== 'cup' &&
		fromUnit !== 'teaspoon' &&
		fromUnit !== 'tablespoon' &&
		fromUnit !== 'quarts' &&
		fromUnit !== 'gallons' &&
		fromUnit !== 'floz'
	) {
		return null // Not a valid americanVolumetric unit
	}

	const { quantity: quantityInCups } = converter(quantityInOriginalUnit, fromUnit, 'cup')
	let convertedQuantityGrams = quantityInCups * dryIngredient.gramsPerCup

	// Find the target unit according to the amount
	const targetMetricUnit = findSuitableUnit('metric', convertedQuantityGrams)

	// Convert the grams into the suitable unit - don't convert if already grams
	let convertedQuantityMetric
	if (targetMetricUnit === 'gram') {
		convertedQuantityMetric = convertedQuantityGrams
	} else {
		// Otherwise, convert grams to kg etc
		;({ quantity: convertedQuantityMetric } = converter(
			convertedQuantityGrams,
			'gram',
			targetMetricUnit
		))
	}

	convertedQuantityMetric = parseFloat(convertedQuantityMetric.toFixed(1))

	const convertOriginalUnitToMetric = (qtyInOriginal) => {
		const { quantity: cups } = converter(qtyInOriginal, fromUnit, 'cup')
		let grams = cups * dryIngredient.gramsPerCup
		if (targetMetricUnit === 'gram') {
			return parseFloat(grams.toFixed(1))
		}
		const { quantity: converted } = converter(grams, 'gram', targetMetricUnit)
		return parseFloat(converted.toFixed(1))
	}

	const minQtyOriginal = ingredientObj.minQty ?? ingredientObj.quantity
	const maxQtyOriginal = ingredientObj.maxQty ?? ingredientObj.quantity
	const convertedMinQtyMetric =
		minQtyOriginal !== null && minQtyOriginal !== undefined
			? convertOriginalUnitToMetric(Number(minQtyOriginal))
			: convertedQuantityMetric
	const convertedMaxQtyMetric =
		maxQtyOriginal !== null && maxQtyOriginal !== undefined
			? convertOriginalUnitToMetric(Number(maxQtyOriginal))
			: convertedQuantityMetric

	return {
		...ingredientObj,
		dryIngredient,
		quantity: convertedQuantityMetric,
		unit: targetMetricUnit,
		unitPlural: targetMetricUnit + 's',
		symbol: getSymbol(targetMetricUnit, lang),
		minQty: convertedMinQtyMetric,
		maxQty: convertedMaxQtyMetric,
		usedDefaultDensity
	}
}

/**
 * Converts americanVolumetric cups to imperial (ounces/pounds) using ingredient-specific density.
 *
 * @param {Object} ingredientObj - The ingredient object to convert
 * @param {number} quantityInOriginalUnit - Amount in original unit
 * @param {string} fromUnit - Source unit name (must be 'cup')
 * @param {Object} dryIngredient - Ingredient density data (with gramsPerCup)
 * @param {boolean} usedDefaultDensity - Whether water density was used as fallback
 * @param {string} lang - Language code for symbols
 * @returns {Object|null} Converted ingredient object, or null if unit not 'cup'
 */
function convertAmericanVolumetricToImperial(
	ingredientObj,
	quantityInOriginalUnit,
	fromUnit,
	dryIngredient,
	usedDefaultDensity,
	lang
) {
	if (fromUnit !== 'cup') {
		return null // Only handles cups for now
	}

	// Convert cups to grams
	const { quantity: quantityInCups } = converter(quantityInOriginalUnit, fromUnit, 'cup')
	let convertedQuantityGrams = parseFloat((quantityInCups * dryIngredient.gramsPerCup).toFixed(1))

	// Find a suitable unit - if it's bigger than 28 ounces, use lb etc
	const targetImperialUnit = findSuitableUnit('imperial', convertedQuantityGrams)

	// Convert this unit to target imperial
	let convertedQuantityImperial
	;({ quantity: convertedQuantityImperial } = converter(
		convertedQuantityGrams,
		'gram',
		targetImperialUnit
	))

	// Convert to a float
	convertedQuantityImperial = parseFloat(convertedQuantityImperial.toFixed(1))

	const convertOriginalUnitToImperial = (qtyInOriginal) => {
		const { quantity: cups } = converter(qtyInOriginal, fromUnit, 'cup')
		const grams = parseFloat((cups * dryIngredient.gramsPerCup).toFixed(1))
		const { quantity: converted } = converter(grams, 'gram', targetImperialUnit)
		return parseFloat(converted.toFixed(1))
	}

	const minQtyOriginal = ingredientObj.minQty ?? ingredientObj.quantity
	const maxQtyOriginal = ingredientObj.maxQty ?? ingredientObj.quantity
	const convertedMinQtyImperial =
		minQtyOriginal !== null && minQtyOriginal !== undefined
			? convertOriginalUnitToImperial(Number(minQtyOriginal))
			: convertedQuantityImperial
	const convertedMaxQtyImperial =
		maxQtyOriginal !== null && maxQtyOriginal !== undefined
			? convertOriginalUnitToImperial(Number(maxQtyOriginal))
			: convertedQuantityImperial

	return {
		...ingredientObj,
		dryIngredient,
		quantity: convertedQuantityImperial,
		unit: targetImperialUnit,
		unitPlural: targetImperialUnit + 's',
		symbol: getSymbol(targetImperialUnit, lang),
		minQty: convertedMinQtyImperial,
		maxQty: convertedMaxQtyImperial,
		usedDefaultDensity
	}
}

/**
 * Converts standard weight units (grams/kg ↔ ounces/pounds) without ingredient density.
 *
 * This is the fallback conversion pathway for weight-to-weight conversions.
 *
 * @param {Object} ingredientObj - The ingredient object to convert
 * @param {number} quantity - Amount to convert
 * @param {string} fromUnit - Source unit name
 * @param {string} toSystem - Target measurement system
 * @param {string} lang - Language code for symbols
 * @returns {Object} Converted ingredient object
 */
function convertStandardWeightUnits(ingredientObj, quantity, fromUnit, toSystem, lang) {
	// Step 1: Convert to intermediate unit (grams)
	const intermediate = converter(quantity, fromUnit, 'gram')
	if (intermediate.error) return { error: intermediate.error }

	// Step 2: Convert to target unit
	const targetUnit = findSuitableUnit(toSystem, intermediate.quantity)
	const target = converter(intermediate.quantity, 'gram', targetUnit)
	if (target.error) return { error: target.error }

	// Step 3: Normalize and return
	const updatedIngredient = {
		...ingredientObj,
		quantity: target.quantity,
		unit: target.unit
	}

	return normalizeIngredient(updatedIngredient, {}, lang)
}

/** Denominators of the fractions recipes are written in: ½, ⅓, ¼, ⅙, ⅛ */
const COOKING_FRACTION_DENOMINATORS = [2, 3, 4, 6, 8]

/**
 * Round a quantity to a unit's decimal places, except when it is a common cooking fraction
 * (½, ⅓, ¼, ⅙, ⅛ and their multiples). Those keep 3 decimals, because the display turns
 * them back into fractions: rounding ¼ tbsp to 0.3 would show as ⅓, and ½ clove
 * (0 decimal places) to 1.
 *
 * @param {number} value
 * @param {number} decimalPlaces - The unit's precision
 * @returns {number}
 */
export function roundQuantity(value, decimalPlaces) {
	const fractional = Math.abs(value % 1)
	const isCookingFraction =
		fractional > 1e-9 &&
		COOKING_FRACTION_DENOMINATORS.some(
			(d) => Math.abs(fractional * d - Math.round(fractional * d)) < 1e-3 * d
		)
	return parseFloat(value.toFixed(isCookingFraction ? Math.max(decimalPlaces, 3) : decimalPlaces))
}

/**
 * Normalizes an ingredient object by standardizing units, rounding quantity, and adding metadata.
 * @param {Object} ingredientObj - The original ingredient object.
 * @param {Object} [options] - Optional settings.
 * @param {boolean} [options.skipRounding] - If true, skip rounding quantity.
 * @returns {Object} - Normalized ingredient object.
 */
export function normalizeIngredient(ingredientObj, options = {}, lang = 'eng') {
	const { quantity, unit } = ingredientObj
	const qtyNum =
		typeof quantity === 'string' ? Number(quantity) : typeof quantity === 'number' ? quantity : null
	const minQtyNum =
		typeof ingredientObj.minQty === 'string'
			? Number(ingredientObj.minQty)
			: typeof ingredientObj.minQty === 'number'
				? ingredientObj.minQty
				: null
	const maxQtyNum =
		typeof ingredientObj.maxQty === 'string'
			? Number(ingredientObj.maxQty)
			: typeof ingredientObj.maxQty === 'number'
				? ingredientObj.maxQty
				: null
	const unitData = findUnitData(unit, lang)

	// If unit is unknown, return as-is with optional fallback handling
	if (!unitData) return { ...ingredientObj }

	const normalizedUnit = unitData.canonical
	const plural = unitData.plural
	const symbol = getSymbol(normalizedUnit, lang)
	const decimalPlaces = unitData.decimalPlaces ?? 2

	/** @param {number|null} value */
	const round = (value) =>
		typeof value === 'number' && !Number.isNaN(value) && !options.skipRounding
			? roundQuantity(value, decimalPlaces)
			: value
	const roundedQuantity = round(qtyNum)
	const roundedMinQty = round(minQtyNum)
	const roundedMaxQty = round(maxQtyNum)

	return {
		...ingredientObj,
		quantity: roundedQuantity,
		unit: normalizedUnit,
		unitPlural: plural,
		symbol: symbol,
		minQty: roundedMinQty ?? roundedQuantity ?? ingredientObj.minQty,
		maxQty: roundedMaxQty ?? roundedQuantity ?? ingredientObj.maxQty
	}
}

/**
 * Manipulates an ingredient object to convert its quantity and unit from one system to another.
 *
 * This is the main conversion orchestrator that routes to specialized conversion functions
 * based on the source and target systems. It handles five main conversion pathways:
 *
 * 1. Metric volumetric → americanVolumetric (ml/L → cups/tbsp/tsp)
 * 2. Weight → americanVolumetric (grams → cups, using ingredient density)
 * 3. americanVolumetric → metric (cups → grams, using ingredient density)
 * 4. americanVolumetric → imperial (cups → oz/lb, using ingredient density)
 * 5. Standard weight conversions (grams ↔ ounces/pounds/kg)
 *
 * @param {Object} ingredientObj - The ingredient object to be manipulated
 * @param {string} fromSystem - The original measurement system ('metric', 'imperial', 'americanVolumetric')
 * @param {string} toSystem - The target measurement system
 * @param {import('fuse.js').default<any>} fuse - Fuse instance for ingredient density lookups
 * @param {string} lang - Language code for unit symbols
 * @param {SavedIngredientMatches} [savedMatches] - The user's confirmed density matches
 * @returns {Object} The converted ingredient object with updated quantity and unit
 *
 * @example
 * // Convert 2 cups of flour to metric
 * manipulateIngredient(
 *   { quantity: 2, unit: 'cup', ingredient: 'flour' },
 *   'americanVolumetric',
 *   'metric',
 *   fuseInstance,
 *   'eng'
 * )
 * // Returns: { quantity: 240, unit: 'gram', ingredient: 'flour', ... }
 */
export const manipulateIngredient = (
	ingredientObj,
	fromSystem,
	toSystem,
	fuse,
	lang,
	savedMatches
) => {
	const { quantity, unit, ingredient, instructions } = ingredientObj
	let matchResult = null

	// Early return: No unit provided
	if (!unit) {
		return normalizeIngredient(ingredientObj, {}, lang)
	}

	// Normalize unit to standard form
	const fromUnitData = findUnitData(unit, lang)
	const fromUnit = fromUnitData?.canonical
	const unitsData = getUnitsDataForLang(lang)
	const americanVolumetricUnits = new Set(
		Object.entries(unitsData)
			.filter(
				([, data]) =>
					data.unitType === 'volume' &&
					data.skipConversion === false &&
					['americanVolumetric', 'imperial', null].includes(data.system)
			)
			.map(([canonical]) => canonical)
	)
	const requiresDensityLookup =
		toSystem === 'americanVolumetric' ||
		(fromSystem === 'americanVolumetric' && americanVolumetricUnits.has(fromUnit))

	// If coming from americanVolumetric but using weight units (e.g., ounce), mark density as unused
	if (!requiresDensityLookup && fromSystem === 'americanVolumetric') {
		matchResult = { usedDefaultDensity: false }
	}

	// Pathway 1: Metric volumetric → americanVolumetric (direct volume conversion)
	if (toSystem === 'americanVolumetric' && (fromUnit === 'milliliter' || fromUnit === 'liter')) {
		return convertMetricVolumetricToAmerican(ingredientObj, fromUnit, quantity, lang)
	}

	// Convert to grams as intermediate unit (unless already in americanVolumetric)
	let quantityInGrams = quantity
	if (fromSystem !== 'americanVolumetric') {
		const { quantity: convertedQuantity, error } = converter(quantity, fromUnit, 'grams')
		if (error) {
			return { error }
		}
		quantityInGrams = convertedQuantity
	}

	// For conversions involving americanVolumetric, we need ingredient density
	if (requiresDensityLookup) {
		// Look up ingredient density (with water as fallback and multi-word support)
		// Pass instructions for improved matching (e.g., "sliced onions" might match "onions, sliced")
		matchResult = findIngredientDensity(ingredient, fuse, instructions, savedMatches)

		// No known density: keep the original amount rather than guess with water's, and
		// flag it so the user can pick a match or set a density
		if (matchResult.matchType === 'fallback') {
			return {
				...normalizeIngredient({ ...ingredientObj }, {}, lang),
				...matchMetadata(matchResult),
				densityUnknown: true
			}
		}
		const dryIngredient = matchResult.ingredient
		const usedDefaultDensity = matchResult.usedDefaultDensity

		// Pathway 2: Weight → americanVolumetric
		if (toSystem === 'americanVolumetric') {
			const converted = convertToAmericanVolumetric(
				ingredientObj,
				quantityInGrams,
				dryIngredient,
				usedDefaultDensity,
				lang
			)
			return { ...converted, ...matchMetadata(matchResult) }
		}

		// Pathway 3: americanVolumetric → metric
		if (fromSystem === 'americanVolumetric' && toSystem === 'metric') {
			const result = convertAmericanVolumetricToMetric(
				ingredientObj,
				quantity,
				fromUnit,
				dryIngredient,
				usedDefaultDensity,
				lang
			)
			if (result) {
				return { ...result, ...matchMetadata(matchResult) }
			}
			// If null, fall through to standard conversion
		}

		// Pathway 4: americanVolumetric → imperial
		if (fromSystem === 'americanVolumetric' && toSystem === 'imperial') {
			const result = convertAmericanVolumetricToImperial(
				ingredientObj,
				quantity,
				fromUnit,
				dryIngredient,
				usedDefaultDensity,
				lang
			)
			if (result) {
				return { ...result, ...matchMetadata(matchResult) }
			}
			// If null, fall through to standard conversion
		}
	}

	// Pathway 5: Standard weight conversions (fallback)
	const standardResult = convertStandardWeightUnits(
		ingredientObj,
		quantity,
		fromUnit,
		toSystem,
		lang
	)
	if (standardResult?.error) return standardResult

	// Preserve match metadata if we already looked it up (e.g., ounce → gram path)
	if (matchResult) {
		return {
			...standardResult,
			matchType: standardResult.matchType ?? matchResult.matchType,
			matchedWord: standardResult.matchedWord ?? matchResult.matchedWord,
			matchScore: standardResult.matchScore ?? matchResult.matchScore,
			matchConfidence: standardResult.matchConfidence ?? matchResult.matchConfidence,
			matchMine: standardResult.matchMine ?? matchResult.matchMine,
			matchText: standardResult.matchText ?? matchResult.matchText,
			usedDefaultDensity: standardResult.usedDefaultDensity ?? matchResult.usedDefaultDensity
		}
	}

	return standardResult
}

// Exported for testing
export { findIngredientDensity }

/**
 * Converts temperatures, highlights timings, and links ingredients in an array of direction strings.
 *
 * This function enhances recipe directions by:
 * 1. Converting temperatures from one system to another
 * 2. Highlighting timing expressions (e.g., "30 minutes", "1 hour")
 * 3. Linking ingredient references to interactive badges (if ingredients provided)
 * 4. Replacing ingredient amount markers (`{onion}`) with the name and its scaled amount
 *    (see `ingredientMarkers.js`); without ingredients they render as the plain name
 *
 * @param {string[]} directions - An array of direction strings.
 * @param {string} toSystem - The target temperature system for conversion.
 *                            Accepted values: 'metric', 'imperial', 'americanVolumetric'.
 * @param {string} fromSystem - The original temperature system of the values in the direction strings.
 *                              Accepted values: 'metric', 'imperial'.
 * @param {Array<Object>} ingredients - Optional array of parsed ingredient objects for matching.
 * @param {string} lang - Language code for i18n (eng, deu, ita, etc.). Defaults to 'eng'.
 * @param {import('./ingredientMarkers.js').MarkerRenderOptions} [markerOptions] - Scale and
 *   unit symbol preference for ingredient amount markers.
 *
 * @returns {string[]} - An array of enhanced direction strings with temperatures, timings, and ingredients highlighted.
 *
 * @example
 * parseRecipeText(["Preheat oven to 350°F", "Bake for 30 minutes"], "metric", "imperial", null, "eng");
 * // Returns: ["Preheat oven to <span class=\"text-secondary\">176°C</span>",
 * //           "Bake for <span class=\"text-accent\">30 minutes</span>"]
 *
 */
export function parseRecipeText(
	directions,
	toSystem,
	fromSystem,
	ingredients = null,
	lang = 'eng',
	markerOptions = {}
) {
	/** @param {string} text */
	const formatText = (text) => {
		let result = parseTemperature(text, toSystem, fromSystem, lang)
		result = parseTimings(result, lang)
		return ingredients ? matchIngredients(result, ingredients, lang) : result
	}
	/** @param {import('./ingredientMarkers.js').LocatedMarker} marker */
	const formatMarker = (marker) =>
		renderMarker(marker, ingredients, toSystem, { lang, ...markerOptions })

	return directions.map((direction) => formatAroundMarkers(direction, formatText, formatMarker))
}

/**
 * Converts temperatures in a given string from one system to another.
 *
 * The function identifies temperatures in Celsius, Fahrenheit, and generic "degrees" format.
 * It supports both single values and ranges (e.g., "70C", "70 to 80 degrees F").
 * Conversion is based on the specified source and target system.
 *
 * @param {string} direction - The input string containing temperature values.
 * @param {string} toSystem - The target system: 'metric', 'imperial', or 'americanVolumetric'.
 *                            Note: 'americanVolumetric' is treated as a subtype of 'imperial'.
 * @param {string} [fromSystem] - The recipe's system; when it matches `toSystem`,
 *   temperatures are left as they are.
 * @param {string} [lang='eng'] - Language code for i18n joiners (e.g., 'eng', 'deu', 'esp').
 *
 * @returns {string} - The string with converted temperatures, wrapped in `<span class="text-secondary">`, or original if no conversion needed.
 *
 * @example
 * parseTemperature("Preheat oven to 350°F", "metric", "imperial");
 * // => "Preheat oven to <span class=\"text-secondary\">176°C</span>"
 *
 * parseTemperature("Set water to 70 to 80 degrees C", "imperial", "metric");
 * // => "Set water to <span class=\"text-secondary\">158-176°F</span>"
 */
export function parseTemperature(direction, toSystem, fromSystem, lang = 'eng') {
	// ─────────────────────────────────────────────
	// Get language-specific joiners for temperature separators
	const langData = i18nMap[lang] ?? i18nMap.eng
	const joiners = langData.joiners || ['to', 'or']

	// Escape special regex characters in joiners
	const escapedJoiners = joiners.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

	// Build dynamic joiner pattern (e.g., "to|or" for English, "bis" for German, "a" for Spanish)
	const joinerPattern = escapedJoiners.join('|')

	// ─────────────────────────────────────────────
	// Regex to match Celsius temperatures
	// Matches single values ("70C") and ranges ("70-80C", "70 to 80C")
	// Capture groups:
	//   p1 = first number
	//   p2 = optional second number for range
	//   unit = °C, ºC, C, or degrees C
	const celsiusRegex =
		/(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s?(°C|ºC|C|degrees C)(?![a-zA-Z])/gi

	// Same structure as above for Fahrenheit values
	const fahrenheitRegex =
		/(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s?(°F|ºF|F|degrees F)(?![a-zA-Z])/gi

	// Matches generic "degrees" without °C/°F (e.g., "175 degrees", "175 degrees Fahrenheit")
	const genericDegreesRegex = /(\d+(?:\.\d+)?) degrees(?: (F(ahrenheit)?|C(elcius)?))?\b/gi

	// ─────────────────────────────────────────────
	// Determine if conversion is to/from imperial system
	const isTargetImperial = ['imperial', 'americanVolumetric'].includes(toSystem)
	const isSourceImperial = ['imperial', 'americanVolumetric'].includes(fromSystem)

	// Find all temperature matches in the string
	const celsiusMatches = direction.match(celsiusRegex) || []
	const fahrenheitMatches = direction.match(fahrenheitRegex) || []
	const genericDegreesMatches = direction.match(genericDegreesRegex) || []

	// ─────────────────────────────────────────────
	// Rule 1: If both Celsius and Fahrenheit exist, filter to show only user's preferred system
	if (celsiusMatches.length && fahrenheitMatches.length) {
		// Remove the non-preferred unit based on target system
		if (isTargetImperial) {
			// User wants Fahrenheit, remove Celsius
			// Match patterns like "180°C (350°F)", "180C / 350F", or "180C or 350F" and keep only Fahrenheit
			let result = direction

			// Use dynamic joiner pattern from i18n (e.g., "to|or" for English)
			// Match Celsius followed by separator and Fahrenheit (e.g., "180C / 350F" → remove "180C /")
			const celsiusBeforeFahrenheit = new RegExp(
				`\\d+(?:\\.\\d+)?\\s*(?:°C|ºC|C|degrees C)\\s*(?:[/\\\\|]|${joinerPattern})\\s+(?=\\d+(?:\\.\\d+)?\\s*(?:°F|ºF|F|degrees F))`,
				'gi'
			)
			// Match Fahrenheit followed by separator and Celsius (e.g., "350F / 180C" → remove "/ 180C")
			const celsiusAfterFahrenheit = new RegExp(
				`\\s+(?:[/\\\\|]|${joinerPattern})\\s+\\d+(?:\\.\\d+)?\\s*(?:°C|ºC|C|degrees C)(?=\\s|\\.|,|$)`,
				'gi'
			)
			// Remove Celsius in parentheses (e.g., "(180C)")
			result = result.replace(/\s*\(\s*\d+(?:\.\d+)?\s*(?:°C|ºC|C|degrees C)\s*\)/gi, '')
			// Remove Celsius before parenthesized Fahrenheit (e.g., "180C (350F)" → "(350F)")
			result = result.replace(/\d+(?:\.\d+)?\s*(?:°C|ºC|C|degrees C)\s+(?=\()/gi, '')
			// Remove Celsius when it's explicitly with Fahrenheit
			result = result.replace(celsiusBeforeFahrenheit, '')
			result = result.replace(celsiusAfterFahrenheit, '')
			// Remove parentheses around Fahrenheit (e.g., "(350F)" → "350F")
			result = result.replace(/\(\s*(\d+(?:\.\d+)?)\s*(°F|ºF|F|degrees F)\s*\)/gi, '$1$2')

			// Clean up extra spaces
			result = result.replace(/\s+/g, ' ').trim()
			// Style the remaining Fahrenheit values
			result = result.replace(fahrenheitRegex, (match) => {
				return `<span class="text-secondary"><b>${match}</b></span>`
			})
			return result
		} else {
			// User wants Celsius, remove Fahrenheit
			// Match patterns like "180°C (350°F)", "350F / 180C", or "350F or 180C" and keep only Celsius
			let result = direction

			// Use dynamic joiner pattern from i18n (e.g., "to|or" for English)
			// Match Fahrenheit followed by separator and Celsius (e.g., "350F / 180C" → remove "350F /")
			const fahrenheitBeforeCelsius = new RegExp(
				`\\d+(?:\\.\\d+)?\\s*(?:°F|ºF|F|degrees F)\\s*(?:[/\\\\|]|${joinerPattern})\\s+(?=\\d+(?:\\.\\d+)?\\s*(?:°C|ºC|C|degrees C))`,
				'gi'
			)
			// Match Celsius followed by separator and Fahrenheit (e.g., "180C / 350F" → remove "/ 350F")
			const fahrenheitAfterCelsius = new RegExp(
				`\\s+(?:[/\\\\|]|${joinerPattern})\\s+\\d+(?:\\.\\d+)?\\s*(?:°F|ºF|F|degrees F)(?=\\s|\\.|,|$)`,
				'gi'
			)
			// Remove Fahrenheit in parentheses (e.g., "(350F)")
			result = result.replace(/\s*\(\s*\d+(?:\.\d+)?\s*(?:°F|ºF|F|degrees F)\s*\)/gi, '')
			// Remove Fahrenheit before parenthesized Celsius (e.g., "340 degrees F (171 C)" → "(171 C)")
			result = result.replace(/\d+(?:\.\d+)?\s*(?:degrees\s+)?(?:°F|ºF|F)\s+(?=\()/gi, '')
			// Remove Fahrenheit when it's explicitly with Celsius
			result = result.replace(fahrenheitBeforeCelsius, '')
			result = result.replace(fahrenheitAfterCelsius, '')
			// Remove parentheses around Celsius (e.g., "(171 C)" → "171 C")
			result = result.replace(/\(\s*(\d+(?:\.\d+)?)\s*(°C|ºC|C|degrees C)\s*\)/gi, '$1 $2')

			// Clean up extra spaces
			result = result.replace(/\s+/g, ' ').trim()
			// Style the remaining Celsius values
			result = result.replace(celsiusRegex, (match) => {
				return `<span class="text-secondary"><b>${match}</b></span>`
			})
			return result
		}
	}
	// Rule 2: Skip if Celsius only and target is metric (no change needed, just style)
	if (celsiusMatches.length && toSystem === 'metric') {
		return direction.replace(celsiusRegex, (match) => {
			return `<span class="text-secondary"><b>${match}</b></span>`
		})
	}
	// Rule 3: Skip if Fahrenheit only and target is imperial (no change needed, just style)
	if (fahrenheitMatches.length && toSystem === 'imperial') {
		return direction.replace(fahrenheitRegex, (match) => {
			return `<span class="text-secondary"><b>${match}</b></span>`
		})
	}

	// ─────────────────────────────────────────────
	// Converts a numeric value from one system to another
	function convertValue(value, from, to) {
		if (from === 'imperial' && to === 'metric') {
			return ((value - 32) * 5) / 9
		} else if (from === 'metric' && to === 'imperial') {
			return (value * 9) / 5 + 32
		}
		return value // Same system, return unchanged
	}

	// ─────────────────────────────────────────────
	// Handles matched temperatures (both ranges and single values)
	function convertMatch(match, p1, p2, unit, from, to, toUnit) {
		const val1 = parseFloat(p1)
		const val2 = p2 ? parseFloat(p2) : null

		if (val2 !== null) {
			// Convert both numbers in a range
			const converted1 = convertValue(val1, from, to).toFixed(0)
			const converted2 = convertValue(val2, from, to).toFixed(0)
			return `<span class="text-secondary"><b>${converted1}-${converted2}${toUnit}</b></span>`
		} else {
			// Single value conversion
			const converted = convertValue(val1, from, to).toFixed(0)
			return `<span class="text-secondary"><b>${converted}${toUnit}</b></span>`
		}
	}

	// ─────────────────────────────────────────────
	// Replace Celsius matches if converting to imperial
	if (celsiusMatches.length && isTargetImperial) {
		return direction.replace(celsiusRegex, (match, p1, p2, unit) =>
			convertMatch(match, p1, p2, unit, 'metric', 'imperial', '°F')
		)
	}

	// Replace Fahrenheit matches if converting to metric
	if (fahrenheitMatches.length && !isTargetImperial) {
		return direction.replace(fahrenheitRegex, (match, p1, p2, unit) =>
			convertMatch(match, p1, p2, unit, 'imperial', 'metric', '°C')
		)
	}

	// ─────────────────────────────────────────────
	// Replace generic "degrees" matches, e.g., "175 degrees"
	if (genericDegreesMatches.length > 0) {
		// Skip if systems are the same or both imperial
		if (fromSystem === toSystem || (isSourceImperial && isTargetImperial)) {
			return direction
		} else {
			// Convert each generic "degrees" match
			return direction.replace(genericDegreesRegex, (match, value) => {
				const converted = convertValue(parseFloat(value), fromSystem, toSystem).toFixed(0)
				const targetUnit = isTargetImperial ? '°F' : '°C'
				return `<span class="text-secondary"><b>${converted}${targetUnit}</b></span>`
			})
		}
	}

	// ─────────────────────────────────────────────
	// No matches or conversions required
	return direction
}
