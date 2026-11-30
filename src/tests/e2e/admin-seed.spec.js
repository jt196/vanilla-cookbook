import { test, expect } from '@playwright/test'

test.setTimeout(120_000)

const admin = {
	username: 'e2e_admin',
	email: 'e2e_admin@example.com',
	password: 'E2Epassw0rd!'
}

const seededRecipes = [
	'Kewpie-Style Mayonnaise',
	'Spaghetti alla puttanesca',
	"Chef John's Fresh Salmon Cakes"
]

async function expectOk(response) {
	expect(response, 'Expected a response object').toBeTruthy()
	expect(response.ok(), `Expected ${response.url()} to be ok`).toBeTruthy()
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} path
 * @param {{ heading?: string | RegExp, text?: string | RegExp, selector?: string }} expectations
 * @param {string} projectName
 */
async function assertPage(page, path, { heading, text, selector } = {}, projectName) {
	await test.step(`[${projectName}] ${path}`, async () => {
		const response = await page.goto(path, { waitUntil: 'networkidle' })
		await expectOk(response)
		const waitMs = 15000
		if (heading) {
			await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: waitMs })
		}
		if (text) {
			await expect(page.getByText(text, { exact: false })).toBeVisible({ timeout: waitMs })
		}
		if (selector) {
			await expect(page.locator(selector)).toBeVisible({ timeout: waitMs })
		}
	})
	console.log(`[${projectName}] PASS ${path}`)
}

test('fresh install admin seed, login, and page smoke tests', async ({ page }, testInfo) => {
	const failures = []
	const projectName = testInfo.project.name

	page.on('pageerror', (error) => {
		failures.push(`pageerror: ${error?.message || String(error)}`)
	})

	page.on('console', (msg) => {
		const type = msg.type()
		const text = msg.text()
		// Ignore known benign errors
		if (
			text.includes('Wake Lock error') ||
			text.includes('Load failed') // Happens when requests are cancelled during navigation
		) {
			return
		}
		if (type === 'error' || type === 'warning') {
			failures.push(`console.${type}: ${text}`)
		}
	})

	page.on('requestfailed', (request) => {
		const url = request.url()
		const method = request.method()
		const failure = request.failure()?.errorText || 'request failed'
		// Ignore aborted/cancelled requests (happen during navigation, not real errors)
		if (
			failure === 'NS_BINDING_ABORTED' ||
			failure === 'net::ERR_ABORTED' ||
			failure === 'cancelled' ||
			failure === 'Load failed'
		) {
			return
		}
		failures.push(`requestfailed: ${method} ${url} - ${failure}`)
	})

	await page.goto('/', { waitUntil: 'networkidle' })

	const setupHeading = page.getByRole('heading', { name: 'Welcome to Vanilla Cookbook' })
	if (await setupHeading.isVisible()) {
		await expect(setupHeading).toBeVisible()

		await page.getByLabel('Username', { exact: true }).fill(admin.username)
		await page.getByLabel('Email', { exact: true }).fill(admin.email)
		await page.getByLabel('Password', { exact: true }).fill(admin.password)
		await page.getByLabel('Confirm Password', { exact: true }).fill(admin.password)

		const seedCheckbox = page.getByLabel('Add Sample Recipes')
		if (!(await seedCheckbox.isChecked())) {
			await seedCheckbox.check()
		}

		await page.getByRole('button', { name: 'Create Admin' }).click()
		await page.waitForURL('**/user/**')
	} else {
		await page.goto('/login', { waitUntil: 'networkidle' })
	}

	const loginField = page.getByLabel('Username or email')
	if (await loginField.isVisible()) {
		await loginField.fill(admin.username)
		await page.getByLabel('Password').fill(admin.password)
		await page.getByRole('button', { name: 'Login' }).click()
		await page.waitForURL('/')
	}

	// Extract userId from the nav "My Recipes" link (works whether we arrived via setup or login)
	let userId = new URL(page.url()).pathname.split('/')[2]
	if (!userId) {
		const myRecipesLink = page.locator('a[href*="/user/"][href*="/recipes"]').first()
		await expect(myRecipesLink).toBeVisible({ timeout: 15000 })
		const href = await myRecipesLink.getAttribute('href')
		userId = href?.split('/')[2]
	}
	await page.goto(`/user/${userId}/recipes`, { waitUntil: 'networkidle' })

	for (const name of seededRecipes) {
		await expect(page.getByRole('link', { name })).toBeVisible()
	}

	const firstRecipeLink = page.getByRole('link', { name: seededRecipes[0] }).first()
	const firstRecipeHref = await firstRecipeLink.getAttribute('href')
	expect(firstRecipeHref).toBeTruthy()

	// Signed in, /recipes shows My Recipes / All Recipes tabs rather than a heading
	await assertPage(
		page,
		'/recipes',
		{ selector: 'a[aria-current="page"]:has-text("All Recipes")' },
		projectName
	)
	for (const name of seededRecipes) {
		await expect(page.getByRole('link', { name })).toBeVisible()
	}

	await assertPage(page, '/users', { heading: 'Vanilla Users' }, projectName)
	await assertPage(page, '/recipe/new', { heading: 'New Recipe' }, projectName)
	await assertPage(page, `/user/${userId}/shopping`, { heading: 'Shopping' }, projectName)
	await assertPage(page, `/user/${userId}/calendar`, { heading: 'Cooking History' }, projectName)
	await assertPage(page, `/user/${userId}/options/settings`, { heading: 'Account' }, projectName)
	await assertPage(
		page,
		`/user/${userId}/options/recipes`,
		{ text: 'Select language' },
		projectName
	)
	await assertPage(
		page,
		`/user/${userId}/options/bookmark`,
		{
			text: 'Drag This Bookmark to Your Browser Toolbar'
		},
		projectName
	)
	await assertPage(
		page,
		`/user/${userId}/options/export`,
		{ heading: 'Export Recipes' },
		projectName
	)
	await assertPage(
		page,
		`/user/${userId}/options/import`,
		{ heading: 'Import Recipes' },
		projectName
	)
	await assertPage(
		page,
		`/user/${userId}/options/admin/site`,
		{ heading: 'Update Site Settings' },
		projectName
	)
	await assertPage(page, `/user/${userId}/options/admin/users`, { selector: 'table' }, projectName)

	await assertPage(page, firstRecipeHref, { heading: seededRecipes[0] }, projectName)

	// Test SSR refresh - catches issues where direct page load/refresh fails but client navigation works
	// This specifically tests the SSR code path in +layout.server.js
	await test.step(`[${projectName}] SSR refresh recipe page`, async () => {
		// We're already on the recipe page from assertPage above
		// Now reload to trigger a full SSR render (simulates browser refresh or direct URL access)
		const response = await page.reload({ waitUntil: 'networkidle' })
		// Check for successful HTTP status (2xx or 304 Not Modified which browsers may return on reload)
		const status = response?.status() ?? 0
		expect(
			status >= 200 && status < 400,
			`Expected ${response?.url()} to return 2xx/3xx, got ${status}`
		).toBeTruthy()
		await expect(page.getByRole('heading', { name: seededRecipes[0] })).toBeVisible({
			timeout: 15000
		})
	})
	console.log(`[${projectName}] PASS SSR refresh recipe page`)

	// Test recipe edit flow - this catches issues like extra fields breaking Prisma updates
	await test.step(`[${projectName}] edit recipe`, async () => {
		// Navigate to first recipe view page
		await page.goto(firstRecipeHref, { waitUntil: 'networkidle' })
		await expect(page.getByRole('heading', { name: seededRecipes[0] })).toBeVisible({
			timeout: 15000
		})

		// Turn on edit mode, then open the full editor from its bar
		await page.getByTestId('edit-button').click()
		const editLink = page.locator('a[href*="/edit"]').first()
		await expect(editLink).toBeVisible({ timeout: 5000 })
		await editLink.click()
		await page.waitForURL('**/edit**', { timeout: 15000 })

		// Wait for the form to be ready
		const submitButton = page.getByRole('button', { name: 'Update' }).first()
		await expect(submitButton).toBeVisible({ timeout: 15000 })

		// Make a small change to the notes field
		const notesField = page.locator('textarea[name="notes"]')
		await expect(notesField).toBeVisible({ timeout: 5000 })
		const timestamp = new Date().toISOString()
		await notesField.fill(`E2E test edit - ${timestamp}`)

		// Submit the form
		await submitButton.click()

		// Verify redirect back to view page (indicates success)
		await page.waitForURL('**/view**', { timeout: 30000 })
		await expect(page.getByRole('heading', { name: seededRecipes[0] })).toBeVisible({
			timeout: 15000
		})
	})
	console.log(`[${projectName}] PASS edit recipe`)

	// Test anonymous SSR access to public recipe (no auth session)
	// This catches issues where SSR fails for logged-out users
	await test.step(`[${projectName}] anonymous SSR access to public recipe`, async () => {
		// Brief wait to let any in-flight requests from previous test settle
		await page.waitForTimeout(500)
		// Clear auth session to simulate logged-out user
		await page.context().clearCookies()

		// Direct navigation to public recipe (firstRecipeHref is Kewpie-Style Mayonnaise which is_public: true)
		const response = await page.goto(firstRecipeHref, { waitUntil: 'networkidle' })
		// Check for successful HTTP status (2xx or 304 Not Modified)
		const status = response?.status() ?? 0
		expect(
			status >= 200 && status < 400,
			`Expected ${response?.url()} to return 2xx/3xx, got ${status}`
		).toBeTruthy()
		await expect(page.getByRole('heading', { name: seededRecipes[0] })).toBeVisible({
			timeout: 15000
		})

		// Reload to test anonymous SSR refresh
		const reloadResponse = await page.reload({ waitUntil: 'networkidle' })
		const reloadStatus = reloadResponse?.status() ?? 0
		expect(
			reloadStatus >= 200 && reloadStatus < 400,
			`Expected ${reloadResponse?.url()} to return 2xx/3xx on reload, got ${reloadStatus}`
		).toBeTruthy()
		await expect(page.getByRole('heading', { name: seededRecipes[0] })).toBeVisible({
			timeout: 15000
		})
	})
	console.log(`[${projectName}] PASS anonymous SSR access to public recipe`)

	if (failures.length > 0) {
		throw new Error(`Runtime errors detected:\\n${failures.join('\\n')}`)
	}
})
