import { parse } from 'node-html-parser'
import { parseJSONLD } from './parseHelpers.js'

/** Most characters of page content sent to an LLM. */
export const MAX_LLM_CONTENT = 40000

/** Keeps oversized JSON-LD (reviews, comments) from crowding out the page text. */
const MAX_JSON_LD = 10000

/** Less visible text than this means a page that only renders with JavaScript. */
const MIN_PAGE_TEXT = 200

const HIDDEN_ELEMENTS = 'script, style, noscript, template, svg, iframe'

const META_NAMES = ['og:title', 'og:description', 'og:image', 'description', 'author']

/**
 * The page's title and the `<meta>` tags that describe a recipe (name, image, author), one per line.
 *
 * @param {import('node-html-parser').HTMLElement} root
 * @returns {string[]}
 */
function describePage(root) {
	const lines = [`title: ${root.querySelector('title')?.text.trim() ?? ''}`]
	for (const meta of root.querySelectorAll('meta')) {
		const name = meta.getAttribute('property') || meta.getAttribute('name') || ''
		const content = meta.getAttribute('content')
		if (content && META_NAMES.includes(name.toLowerCase())) lines.push(`${name}: ${content}`)
	}
	return lines
}

/**
 * Fit a page into the LLM content limit without losing the recipe. Large pages can have
 * 100,000+ characters of styles, scripts and markup before the recipe starts, so cutting the
 * raw HTML would drop it. Pages over the limit are reduced to their title and description
 * tags, recipe JSON-LD and visible text; pages within it are returned unchanged.
 *
 * @param {string} html - The raw page HTML.
 * @returns {string} At most `MAX_LLM_CONTENT` characters.
 */
export function condenseHtml(html) {
	if (html.length <= MAX_LLM_CONTENT) return html

	const root = parse(html, { lowerCaseTagName: true })
	const jsonLd = parseJSONLD(root)
	const header = describePage(root)
	if (jsonLd) header.push(`JSON-LD: ${JSON.stringify(jsonLd).substring(0, MAX_JSON_LD)}`)

	root.querySelectorAll(HIDDEN_ELEMENTS).forEach((element) => element.remove())
	const text = (root.querySelector('body') ?? root).structuredText
	if (!jsonLd && text.length < MIN_PAGE_TEXT) return html.substring(0, MAX_LLM_CONTENT)

	return `${header.join('\n')}\n\n${text}`.substring(0, MAX_LLM_CONTENT)
}
