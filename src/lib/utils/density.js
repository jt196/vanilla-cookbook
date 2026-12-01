// Helpers for setting an ingredient's density by hand: the slider's scale, the reference
// ingredients along it, and turning a kitchen-scale reading into grams per US cup.

/** Lightest density the slider offers, in grams per US cup (air-popped popcorn is ~8). */
export const MIN_GRAMS_PER_CUP = 4
/** Heaviest density the slider offers, in grams per US cup (honey is ~336). */
export const MAX_GRAMS_PER_CUP = 400
/** Largest custom density the API accepts, for anything heavier than the slider goes. */
export const MAX_CUSTOM_GRAMS_PER_CUP = 1000

/** Millilitres in one US cup. */
const ML_PER_CUP = 236.588

/**
 * @typedef {Object} DensityAnchor
 * @property {string} key - i18n key under `ingredientMatch.anchor`
 * @property {number} gramsPerCup - Value from the ingredient table
 */

/**
 * Familiar ingredients from the ingredient table, light to heavy, to compare against.
 *
 * @type {DensityAnchor[]}
 */
export const DENSITY_ANCHORS = [
	{ key: 'popcorn', gramsPerCup: 8 },
	{ key: 'herbs', gramsPerCup: 24 },
	{ key: 'cornflakes', gramsPerCup: 30 },
	{ key: 'panko', gramsPerCup: 50 },
	{ key: 'oats', gramsPerCup: 97 },
	{ key: 'flour', gramsPerCup: 120 },
	{ key: 'sugar', gramsPerCup: 198 },
	{ key: 'oil', gramsPerCup: 216 },
	{ key: 'water', gramsPerCup: 237 },
	{ key: 'peanutButter', gramsPerCup: 270 },
	{ key: 'salt', gramsPerCup: 288 },
	{ key: 'honey', gramsPerCup: 336 }
]

/**
 * Volumes a kitchen-scale reading can be taken in, as a fraction of a US cup.
 *
 * @type {Record<string, number>}
 */
export const MEASURE_CUPS = {
	teaspoon: 1 / 48,
	tablespoon: 1 / 16,
	quarterCup: 1 / 4,
	halfCup: 1 / 2,
	cup: 1,
	hundredMl: 100 / ML_PER_CUP
}

const LOG_MIN = Math.log(MIN_GRAMS_PER_CUP)
const LOG_RANGE = Math.log(MAX_GRAMS_PER_CUP) - LOG_MIN

/**
 * Slider position (0 to 1000) for a density. The scale is logarithmic, so the light end
 * (flakes, herbs) gets as much room as the heavy end.
 *
 * @param {number} gramsPerCup
 * @returns {number}
 */
export function densityToSlider(gramsPerCup) {
	const clamped = Math.min(Math.max(gramsPerCup, MIN_GRAMS_PER_CUP), MAX_GRAMS_PER_CUP)
	return Math.round(((Math.log(clamped) - LOG_MIN) / LOG_RANGE) * 1000)
}

/**
 * Density for a slider position (0 to 1000), rounded to a sensible precision.
 *
 * @param {number} position
 * @returns {number} Grams per US cup
 */
export function sliderToDensity(position) {
	const value = Math.exp(LOG_MIN + (Math.min(Math.max(position, 0), 1000) / 1000) * LOG_RANGE)
	return roundDensity(value)
}

/**
 * Rounds a density to one decimal place below 20 g/cup and to whole grams above.
 *
 * @param {number} gramsPerCup
 * @returns {number}
 */
export function roundDensity(gramsPerCup) {
	return gramsPerCup < 20 ? Math.round(gramsPerCup * 10) / 10 : Math.round(gramsPerCup)
}

/**
 * Grams per US cup from weighing a measured volume ("a level tablespoon weighs 1 g").
 *
 * @param {number} grams - Weight on the scale
 * @param {string} measure - Key of `MEASURE_CUPS`
 * @returns {number|null} Density, or null for a missing or impossible reading
 */
export function densityFromWeighing(grams, measure) {
	const cups = MEASURE_CUPS[measure]
	if (!cups || !Number.isFinite(grams) || grams <= 0) return null
	return roundDensity(grams / cups)
}

/**
 * The reference ingredients closest to a density: the nearest lighter and heavier one
 * (either may be missing at the ends of the scale).
 *
 * @param {number} gramsPerCup
 * @returns {{ lighter: DensityAnchor|null, heavier: DensityAnchor|null }}
 */
export function nearestAnchors(gramsPerCup) {
	const lighter = [...DENSITY_ANCHORS].reverse().find((a) => a.gramsPerCup <= gramsPerCup) ?? null
	const heavier = DENSITY_ANCHORS.find((a) => a.gramsPerCup > gramsPerCup) ?? null
	return { lighter, heavier }
}

/**
 * Whether a custom density is one the API accepts.
 *
 * @param {unknown} gramsPerCup
 * @returns {gramsPerCup is number}
 */
export function isValidCustomDensity(gramsPerCup) {
	return (
		typeof gramsPerCup === 'number' &&
		Number.isFinite(gramsPerCup) &&
		gramsPerCup > 0 &&
		gramsPerCup <= MAX_CUSTOM_GRAMS_PER_CUP
	)
}
