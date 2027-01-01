import { describe, it, expect } from 'vitest'
import { buildRecipeExtractionPrompt } from '$lib/utils/aiShared.js'
import { condenseHtml, MAX_LLM_CONTENT } from '$lib/utils/parse/condenseHtml.js'

const bulkyStyles = `<style>${'.a { color: red } '.repeat(6000)}</style>`

/**
 * A page whose recipe starts after 100,000 characters of styles.
 *
 * @param {{ head?: string, body?: string }} [parts]
 * @returns {string}
 */
function largePage({ head = '', body = '' } = {}) {
	return `<html><head><title>Puha mézeskalács</title>${bulkyStyles}${head}</head><body>
		<script>var tracking = 1</script>${body}</body></html>`
}

const recipe = `<h2>Hozzávalók</h2><ul><li><span>50</span> <b>dkg</b> liszt</li><li>2 tojás</li></ul>
	<h2>Elkészítés</h2><p>Gyúrjuk &amp; pihentessük a tésztát legalább egy órán át.</p>
	<p>${'Süssük aranybarnára. '.repeat(10)}</p>`

describe('condenseHtml', () => {
	it('leaves pages within the limit unchanged', () => {
		const html = `<html><body>${recipe}</body></html>`
		expect(condenseHtml(html)).toBe(html)
	})

	it('keeps a recipe that starts beyond the limit, one line per block', () => {
		const html = largePage({ body: recipe })
		expect(html.indexOf('Hozzávalók')).toBeGreaterThan(MAX_LLM_CONTENT)

		const result = condenseHtml(html)
		expect(result).toContain('title: Puha mézeskalács')
		expect(result).toContain('Hozzávalók\n50 dkg liszt\n2 tojás\nElkészítés\nGyúrjuk & pihentessük')
		expect(result).not.toContain('color: red')
		expect(result).not.toContain('tracking')
	})

	it('keeps the image, author and recipe JSON-LD', () => {
		const head = `<meta property="og:image" content="https://example.com/cake.jpg">
			<meta name="author" content="Zsuzsa"><meta name="viewport" content="width=device-width">
			<script type="application/ld+json">{"@type":"Recipe","name":"Cake","cookTime":"PT20M"}</script>`
		const result = condenseHtml(largePage({ head, body: recipe }))

		expect(result).toContain('og:image: https://example.com/cake.jpg')
		expect(result).toContain('author: Zsuzsa')
		expect(result).toContain('"cookTime":"PT20M"')
		expect(result).not.toContain('viewport')
	})

	it('does not let huge JSON-LD push out the page text', () => {
		const jsonLd = JSON.stringify({ '@type': 'Recipe', name: 'Cake', review: 'x'.repeat(90000) })
		const head = `<script type="application/ld+json">${jsonLd}</script>`
		expect(condenseHtml(largePage({ head, body: recipe }))).toContain('50 dkg liszt')
	})

	it('falls back to the cut-off HTML when the page has no visible text', () => {
		const html = largePage({ body: '<div id="app"></div>' })
		expect(condenseHtml(html)).toBe(html.substring(0, MAX_LLM_CONTENT))
	})

	it('never exceeds the limit', () => {
		const html = largePage({ body: recipe + '<p>Nice recipe!</p>'.repeat(10000) })
		expect(condenseHtml(html)).toHaveLength(MAX_LLM_CONTENT)
	})
})

describe('buildRecipeExtractionPrompt', () => {
	it('condenses HTML but not pasted text', () => {
		const content = largePage({ body: recipe })
		expect(buildRecipeExtractionPrompt({ inputLabel: 'HTML', content })).toContain('50 dkg liszt')
		expect(buildRecipeExtractionPrompt({ inputLabel: 'Text', content })).toContain('color: red')
	})
})
