# Usage

## Recipe List View

![Recipe View Desktop](../images/screen-desktop-list-light.png)

### Buttons

From left to right:

- **Dark/Light Theme Mode**
- **All Recipes**: List of all the public recipes on your Vanilla Instance
- **Add Recipe**: Add a new recipe
- **[Shopping List](apps.md#shopping)**: A simple list to help you with your weekly shop
- **[Calendar](apps.md#calendar)**: Visual record of your previous cooked recipes
- **Settings**: Configuration section

### Filters

From left to right

- **Display Nutrition** - Show or hide nutrition information on recipe pages
- **Filter with text string** - Search by multiple methods
- **Search Fields (cog dropdown)** - Select Name/Ingredients/Source/Notes cumulatively
- **Filter favourites** - List all your favourite recipes
- **Filter cooked** - List all the cooked recipes (sort by x cooked, then alphabetically)
- **Sort (dropdown)** - Date, Title or Rating with 3-state cycle (desc/asc/off)

### Recipe Card

Displays info about your recipes.

## Recipe View

![Recipe Card](../images/screen-desktop-first-recipe-light.png)

### Recipe Buttons

From left to right:

- **Share** share recipe link
- **Edit in place** (pencil) - turns edit mode on and off, see [Editing in Place](#editing-in-place)
- **Manage Images**
- **Make Recipe Public**
- **Favourite Recipe**
- **Mark Recipe as Cooked today**
- **Show Cooked List** (button only visible if cooked.length > 1)
- **Delete Recipe**

### Editing in Place

![Recipe edit mode](../images/recipe-edit-mode.png)

Hit the pencil to switch the recipe page into edit mode. Each section gets a dashed outline, and tapping one opens its text right there: name, source, servings, times, ingredients, directions, equipment, description, notes and nutrition. Empty sections show an "Add …" placeholder so you can fill them in without leaving the page.

![Editing ingredients in place](../images/recipe-edit-ingredients.png)

Tapping away (or the tick) saves that section, and **Esc** (or the cross) cancels. Only the section you edited is saved. Ingredients open as their original text, so this is also the quickest way to see an ingredient line exactly as it was written.

Edit mode is off until you turn it on, so tapping ingredients while you cook still just ticks them off. Press **Done** or the pencil again to leave edit mode. For everything else (categories, images, translation), use **Full editor** in the edit bar.

With AI turned on, the [Clean Ingredients](#clean-ingredients), [Summarize Directions](#summarize-directions), Add Tips and [Clean Nutrition](#clean-nutrition) buttons appear under the text while you edit that section. The result goes in the box for you to check, with **Undo**, and is only saved when you save the section. The edit bar also gets an [Ask AI](#ask-ai) button.

### Recipe About

All your recipe info is here. Ratings, source, creation date, servings.

### Recipe Instructions

Description, Instructions and Notes sections will appear here. Markdown is fully supported.

#### Ingredient Amounts in Directions

On a phone you can't see the ingredients and the directions at the same time. To show an ingredient's amount right in the step that needs it, wrap the ingredient in curly braces in the directions: `Fry the {onion} until soft` displays as *Fry the onion (150 g) until soft*. The amount follows the scaler and the selected unit system.

Only marked mentions show an amount, so later mentions ("dice the onion", "add the diced onion") stay plain. In the editor, select an ingredient (or put the cursor on it) and press **Show amount** to add or remove the braces.

- `{sugar#2}` picks the second ingredient with that name, e.g. sugar for a topping
- `{sugar*1/2}` shows part of the amount, for "add half the sugar"

The name in the braces must match the ingredient's name in the ingredient list, ignoring case and plurals: `{onion}` or `{Onions}` for "1 onion", but `{plain flour}`, not `{flour}`, for "150 g plain flour". The editor lists markers that don't match any ingredient; these display as plain text.

### Recipe Ingredients

Your list of ingredients and scaling appear here. Markdown is also fully supported. The ingredients are stored as plain text and parsed by the backend. This allows for conversion from US volumetric to weight conversion.

Please see the [ingredients docs](ingredients.md) for more details about how to correctly format your ingredients.

Click on the ingredient line to mark as "checked" for the duration of the recipe.

Hover over and click the shopping basket button to the left of the ingredient to add it to the shopping list.

### Nutrition

Nutrition appears below ingredients in the recipe view as a simple 2-column table:

- `Nutrient`
- `Amount`

The app parses existing `nutritional_info` text at runtime and shows a status line:

- `Per serving` when per-serving phrases are detected.
- `Per recipe (scaled)` when values are recipe-level and ingredient scaling is active.

*Note: If nutrition is per serving and being scaled, you'll currently need to add a "Per Serving" string at the top of the nutrition block to override this.*

If parsing confidence is low, the raw nutrition text is shown so no information is hidden.

### Ingredient Buttons

You can set your default options in the settings.

#### First Row - Systems

By default, your chosen system will be selected. The recipe system will have an outline.

US Vol = US volumetric, e.g. cups etc.

#### Extra Text

Ingredient display has been optimised for easy skimming. We remove some extra stuff, but sometimes you need to check it.

Extra text is what goes after a comma or in brackets, e.g. "1 potato, King Edward". It's hidden by default. Lines that have some show a small **…** after the ingredient: tap it to show that line's extra text, and tap the text to hide it again. To show it on every line by default, turn on **Display Extra** in your recipe settings.

To see an ingredient line as it was written, open the ingredients in [edit mode](#editing-in-place), or turn on **Display Original** in your recipe settings.

#### Check Matches

When converting between Vol <-> Weight, each ingredient is matched with a database of ingredient densities. Sometimes this fails, so it's worth checking before you start baking a cake. Matches that aren't certain get a warning icon, and **Check matches** under the ingredients lets you review and fix them. See [checking and fixing matches](ingredients.md#checking-and-fixing-matches).

Unit symbols (for example `tsp` instead of `teaspoon`) are now controlled from the recipe display options in Settings.

## Recipe Add

![Recipe View Desktop](../images/screen-desktop-new-dracula.png)

Add your recipe here. Multiple sources accepted:

- Websites with Schema.org recipe schema (most of the web)
- Websites with no schema
- YouTube videos (three-stage pipeline with AI fallback)
- Pasted text
- Prompted text
- Images of recipes

**Android PWA sharing** a URL or text to the new page is supported.

![PWA Share 1](../images/PWA_share_1.png)

![PWA Share 2](../images/PWA_share_2.png)

### Websites

Either use the old skool bookmarklet (found in /user/options/bookmark), or paste the URL in the first box, then press scrape.

If the site has a well-formed Schema.org recipe object, you should get a returned, fully formed recipe quite quickly.

If the standard recipe scrape fails (criteria being: no name, no ingredients), it'll try with an OpenAI API key.

### AI Assist

AI-powered features help with recipe scraping, text parsing, image recognition, and ingredient cleanup.

#### Configuration

**Step 1: Add API Keys**

Add one or more providers to your `.env` file:

```env
# Add keys for the providers you want to use
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=sk-ant-...
GOOGLE_API_KEY=...
# For local models
OLLAMA_BASE_URL=http://localhost:11434
# Any OpenAI-compatible server (LiteLLM, OpenRouter, LM Studio, vLLM, ...)
OPENAI_COMPATIBLE_BASE_URL=http://localhost:4000/v1
OPENAI_COMPATIBLE_API_KEY=... # optional; local servers often don't need one
```

**Step 2: Configure in Site Settings**

Go to **Options > Site** (admin only) to configure LLM features:

- **Enable LLM Features** - Turn AI features on/off
- **Provider** - Choose from the providers configured in `.env`
- **Model** - Type a model name, or pick one from the suggestions, which are fetched live from the provider (`-latest` aliases first, previews last). A link to the provider's model list sits under each field. A model must be set for AI features to work: if AI is enabled without one, admins see a warning at the top of every page until a model is saved.
- **Test Enabled Providers** - Checks each configured section and shows the provider's own error message if something is wrong

**Supported Providers:**

| Provider          | Text | Image analysis   | Image generation   | Embeddings        |
| ----------------- | ---- | ---------------- | ------------------ | ----------------- |
| OpenAI            | Yes  | Yes              | Yes                | Yes               |
| Anthropic         | Yes  | Yes              | No                 | No                |
| Google            | Yes  | Yes              | Yes                | Yes               |
| Ollama            | Yes  | No               | Via compatible API | Yes               |
| OpenAI-compatible | Yes  | If the model can | If the server can  | If the server can |

**OpenAI-compatible** covers proxies like [LiteLLM](https://docs.litellm.ai/), multi-model services like [OpenRouter](https://openrouter.ai/), and local servers like LM Studio or vLLM. Set `OPENAI_COMPATIBLE_BASE_URL` to the server's API root (usually ending in `/v1`). It can be used alongside OpenAI itself, for example OpenRouter for text and OpenAI for image generation. Embeddings have no default model for this provider: enter one your server offers.

#### Ask AI

Turn on edit mode on one of your recipes and press **Ask AI** in the edit bar, then say what you'd like to do with the recipe: "make it vegan", "adapt it for an air fryer", "halve the sugar".

The AI changes whichever parts of the recipe need it and shows you the lines it removed and added. Nothing is saved yet. From there you can:

- ask for another change on top
- **Update recipe** to save the changes
- **Save as new recipe** to keep the original and create a private copy with the changes
- **Start over** to drop them

#### Translate Recipe

Recipe language is detected locally. If the user language is different to the recipe language, the user will have an option to translate the recipe into their own language.

<video width="640" height="360" controls>
  <source src="../../videos/translate-recipe.mp4" type="video/mp4">
  Your browser does not support the video tag.
</video>

#### YouTube Videos

Paste a YouTube URL into the URL field and press **Scrape URL**. The app runs a three-stage pipeline, showing progress in the feedback bar:

1. **Check description for links** — Fetches the video description and looks for links to external recipe pages. If a link points to a recognisable recipe site, that page is scraped as normal (no AI required).
2. **Parse description with AI** — If no recipe link is found, the full video description is sent to your configured LLM to extract a recipe directly from the text.
3. **Fetch transcript with AI** — If the description contains no recipe, the video's caption transcript is fetched and sent to the LLM for parsing.

Each stage falls back to the next automatically. If all three stages find no recipe content, an error is shown. When the recipe has no image of its own, the video thumbnail is used.

Sharing a YouTube link to the app (from the YouTube app or a mobile browser) or using the bookmarklet on a video page runs the same pipeline. Videos covering several recipes import the first one.

> **Note:** Stages 2 and 3 require AI to be configured. Stage 1 works without an API key if the description links to a standard recipe site.

**Blocked platforms:** Instagram and TikTok block server-side fetching. If you paste one of these URLs, the app will tell you to copy the post/caption text and use the **Text** tab instead.

#### Scrape Fallback

If the standard recipe scrape fails (no name or ingredients found), it'll automatically submit the HTML to your configured LLM for parsing.

Test the demo on [this URL](https://pastebin.com/raw/zwgsuVKd) to check it works.

Here's a demo of it working:

<video width="640" height="360" controls>
  <source src="../../videos/scrape_and_parse_demo.mp4" type="video/mp4">
  Your browser does not support the video tag.
</video>

#### Text Parsing

Click on the Parse button at the top of the + new page (hidden if AI is not configured) and you'll be presented with a large input box. Paste your recipe in there and see whether an LLM can make something of the data! It works pretty well in the demo above.

#### Image Recognition

Beta-ish, but working on my test computer. Upload up to 3 images; the app will resize and stitch them together for better multi-page parsing, then send to the configured image-capable LLM. It may take a bit longer than text parsing, but not too long. Pukka!

Here's a demo, feel free to fast forward the middle bit where it's waiting for the response... Unless 20 seconds of me wiggling my mouse around sounds attractive.

<video width="640" height="360" controls>
  <source src="../../videos/image_parsing.mp4" type="video/mp4">
  Your browser does not support the video tag.
</video>

#### Clean Ingredients

When adding or editing a recipe, you'll find a "Clean Ingredients" button below the ingredients field (available when AI is enabled). This feature uses AI to tidy up your ingredient list according to these rules:

1. **Remove dual units** - If ingredients have both metric and imperial measurements (e.g., "28g (1oz) flour"), it keeps only your preferred unit system
2. **Standardize alternatives** - Moves alternative ingredients after a comma with "or" (e.g., "1 tomato or 0.5 tin tomatoes" → "1 tomato, or 0.5 tin tomatoes")
3. **Remove brackets** - Removes parentheses while keeping important info after a comma
4. **Move preparation instructions** - Places prep details after a comma (e.g., "1 onion (chopped)" → "1 onion, chopped")
5. **Remove conversational text** - Strips out non-essential text while keeping ingredient data
6. **Use decimal numbers** - Converts fractions to decimals (e.g., "1 1/2 kg" → "1.5 kg")
7. **Remove prepositions** - Eliminates words like "of" (e.g., "1.5 kg of flour" → "1.5 kg flour")

This feature respects your language settings and preferred unit system (metric/US/imperial). With **Teaspoons instead of grams** turned on in your recipe settings, teaspoons and tablespoons are kept as they are rather than converted to grams or milliliters.

<video width="640" height="360" controls>
  <source src="../../videos/ingredients_tidy_demo.mp4" type="video/mp4">
  Your browser does not support the video tag.
</video>

#### Clean Nutrition

When adding or editing a recipe, a `Clean Nutrition` button appears below the nutrition field when AI features are enabled.

- Normalizes nutrition text to a consistent newline format.
- Preserves per-serving context and uses the locale-preferred per-serving label.
- Keeps units where possible (`kcal`, `g`, `mg`, `mcg`, `IU`, `%`).
- Updates `nutritional_info` with clean text that is easier to parse and scale.

If AI is unavailable, cleanup controls are hidden and existing nutrition text is left unchanged.

#### Summarize Directions

Similar to the ingredient cleanup, the "Summarize Directions" button appears below the directions field. This feature condenses verbose recipe instructions to their essential steps, removing:

- Conversational tone and extra explanations
- Unnecessary tips and commentary
- Redundant information

The AI assumes an intermediate level of culinary experience, keeping all necessary steps but making each one more concise. This is particularly useful for recipes scraped from blogs that include lengthy personal anecdotes or overly detailed explanations.

Summarizing keeps existing [ingredient amount markers](#ingredient-amounts-in-directions) and adds new ones at the steps where an ingredient is measured out or added. Translating a recipe keeps the markers and translates the names inside them.

<video width="640" height="360" controls>
  <source src="../../videos/directions_summarize_demo.mp4" type="video/mp4">
  Your browser does not support the video tag.
</video>

### Semantic Search

Semantic search is optional and **admin-controlled**. Users do not need to toggle it.

#### Enablement

1. Add a supported embedding provider in `.env`:
   - `OPENAI_API_KEY` or
   - `GOOGLE_API_KEY` (Gemini embeddings) or
   - `OLLAMA_BASE_URL` or
   - `OPENAI_COMPATIBLE_BASE_URL` (enter an embedding model your server offers)
2. In **Options > Site** (admin), enable semantic search.
3. In **Options > Site** (admin), select embedding provider/model.

#### Cost note

- Search-time embedding sends only the query text (for example, `"Japanese"`), not your full recipe database.
- Ballpark with OpenAI `text-embedding-3-small` pricing (~$0.02 per 1M input tokens):
  - **1,000 searches** (short queries): roughly **<$0.001** (typically around $0.0001-$0.0004)
  - **Embedding 1,000 recipes** (one-time index): roughly **$0.01-$0.04** depending on recipe length
- With Ollama, there is no per-request API billing; cost is local CPU/RAM usage.
- Ollama embedding model suggestions:
  - `embeddinggemma` (good default)
  - `qwen3-embedding` (strong quality option)
  - `all-minilm` (lightweight/fast)
- Prices can change over time, so treat these as approximate figures.

#### Build Embedding Index

In **Options > Site** (admin), use the Semantic Embedding Index action to generate embeddings.

- Processing runs in batches.
- You can run repeatedly until remaining reaches zero.
- Progress/status is shown in the admin page and backend logs.

#### When Embeddings Update

- Existing recipes: via admin batch generation.
- New/updated recipes: embedding regeneration is triggered automatically after save/update in the background (non-blocking).

#### Search Behavior

- **No search fields selected (default)**:
  - Search uses semantic + fuzzy/hybrid relevance.
- **Any fields selected** (Name / Ingredients / Source / Notes):
  - Search is scoped to those fields using fuzzy/text matching.
  - Semantic request is skipped in this scoped mode.
- **Sort override**:
  - With no query, default order is most recent first.
  - With a query, default order is relevance.
  - Manual sort selection overrides relevance until cleared.

### Add it

Complete the recipe form, then click the **Add Recipe** button at the bottom. The Edit page is basically the same as this. If the images are successfully saved, they'll be in the *uploads/images* folder. Image URLs should grab the image and save it there.

## OAuth / SSO

Enable social login with GitHub, Google, or any OpenID Connect provider (Authentik, Keycloak, etc.). You can configure multiple providers - they all appear as options on the login page, and users can link multiple providers to the same account.

### GitHub

Add to your `.env`:

```shell
GITHUB_CLIENT_ID=your_client_id
GITHUB_CLIENT_SECRET=your_client_secret
```

Setup:

- Go to [Developer Settings](https://github.com/settings/developers) > OAuth Apps > New OAuth App
- **Homepage URL**: `https://my-vanilla-site.com`
- **Authorization Callback URL**: `https://my-vanilla-site.com/api/oauth/callback`

### Google

Add to your `.env`:

```shell
GOOGLE_CLIENT_ID=your_client_id
GOOGLE_CLIENT_SECRET=your_client_secret
```

Setup:

- Go to [Cloud Console](https://console.cloud.google.com) > APIs and Services > Credentials
- Create Credentials > OAuth Client ID
- **Authorised JavaScript origins**: `https://my-vanilla-site.com`
- **Authorised redirect URIs**: `https://my-vanilla-site.com/api/oauth/callback`

### Generic OIDC (Authentik, Keycloak, etc.)

For self-hosted identity providers that support OpenID Connect.

Add to your `.env`:

```shell
OIDC_ISSUER_URL=https://auth.example.com/application/o/vanilla/
OIDC_CLIENT_ID=vanilla-cookbook
OIDC_CLIENT_SECRET=your_client_secret
OIDC_NAME=Authentik  # Optional: button label (default: "OIDC")
```

Setup varies by provider, but the key steps are:

1. Create an OAuth2/OpenID application with Authorization Code flow
2. Set redirect URI to `https://my-vanilla-site.com/api/oauth/callback`
3. Use the provider's issuer URL as `OIDC_ISSUER_URL`

See [authentication docs](../technical/authentication.md#generic-oidc-provider) for detailed provider setup examples and claim mapping.

## Public Recipes

![Public Recipes](../images/screen-desktop-recipes-dracula.png)

The public recipes page at `/recipes` shows all recipes that have been marked as public by their owners. This allows visitors to browse shared recipes without needing to log in (unless the site has "Require Login" enabled).

## Options

![Settings](../images/screen-desktop-options-settings-dracula.png)

I've tried to keep most of the under the hood stuff here.

### Settings

Account and privacy settings:

- **Username** - View your username (read-only)
- **Email** - Update your email address
- **Change Password** - Update your password
- **Profile public** - show/hide your profile in the */users* view
- **Recipes public** - make your recipe public by default

### Recipe Settings

![Recipe Settings](../images/screen-desktop-options-recipes-dracula.png)

Configure how ingredients are displayed. See also [ingredients docs](./ingredients.md)

- **Teaspoons instead of grams** - use these instead of weight for smaller measures
- **Show Unit Switch** - show the Metric / US Vol / Imperial buttons on recipes
- **Show Display Toggles** - show the small **…** toggle on ingredient lines with extra text
- **Display Cup Match** - show each ingredient's density match (and its confidence) inline when converting to and from US Cups
- **Display Original** - show ingredient lines as written instead of parsed
- **Display Extra** - set as default
- **Selected System** - Choose your preferred measurement system
- **Selected Language** - Choose your language for the app UI, ingredient parsing defaults, and recipe translation target

Here's a demo of the language and **Display Original** setting working.

<video width="640" height="360" controls>
  <source src="../../videos/lang_settings.mp4" type="video/mp4">
  Your browser does not support the video tag.
</video>

### Bookmark

![Bookmark](../images/screen-desktop-options-bookmark-dracula.png)

Grab your bookmarklet for saving recipes to the site.

### Import / Export

![Import](../images/screen-desktop-options-import-dracula.png)
![Export](../images/screen-desktop-options-export-dracula.png)

See the [Import Docs](import.md) for details on importing and exporting recipes.

### Users (Admin)

![Users](../images/screen-desktop-admin-users-dracula.png)

Admin only. User management including:

- Change passwords
- Add and remove users
- Manage admin privileges

### Site (Admin)

![Site](../images/screen-desktop-admin-site-dracula.png)

Admin only. Site-wide settings including:

- **Registration** - Turn on/off new user registration
- **Require Login** - Enable private site mode (all visitors must log in to access any page)
- **LLM Configuration** - Enable AI features, choose provider and models
- **Password Requirements** - View current password policy (configured via .env)
- **Database Backups** - View backup schedule and create manual backups
