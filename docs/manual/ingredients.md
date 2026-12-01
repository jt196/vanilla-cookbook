# Ingredients

I spent a lot of time trying to make the ingredients of a recipe **very easy** to parse by eye, with minimal input from the user.

The way ingredients are written on the internet is *really* messy and unfortunately, I can't account for some of the patterns. If your ingredients look off, tidy them up or run **Clean Ingredients** (if you have an LLM set up) in the recipe edit to tidy them up a bit.

Each ingredient line is analysed by the system and split into:

- Quantity (bold)
- Unit (italic)
- Ingredient (regular)
- Extra (muted, optional)

You'll also see small badges for parser “flags”:

- `~` approx
- `opt` optional
- `srv` to-serve
- `tt` to-taste

Instructions/states (e.g. “finely chopped”, “lukewarm”, “rinsed”) are kept as a muted tail after the ingredient. Inline alternatives that are ingredient-only appear on the same line separated by `|`; quantity/unit alternatives live behind a chevron.

## Original Ingredient

This is the ingredient list as it was written. You'll see it when you open the ingredients in [edit mode](usage.md#editing-in-place), or on every recipe if you turn on **Display Original** in your recipe settings.

![volumetric-conversion-original](../images/ingredients-volconv-original.png)

## Parsed Ingredient

![volumetric-conversion-simple](../images/ingredients-volconv-simple.png)

## Ingredient Headings

You can add section headings to ingredients using markdown-style hash prefixes at the start of a line:

- `#` for a large heading
- `##` for a medium heading
- `###` (and more hashes) for smaller headings

This is useful for grouping ingredients, for example `## Sauce` or `## Toppings`.

### Heading Input (Markdown)

![ingredient heading markdown input](../images/ingredients-heading-markdown.png)

### Heading Rendered

![ingredient heading rendered](../images/ingredients-heading-rendered.png)

Literal HTML heading tags (for example `<h2>Sauce</h2>`) are no longer supported in ingredient lines. Use markdown hashes instead.

## Quick pattern summary

*tldr;* Here are the common ingredient patterns the parser recognises.

- Quantities: whole numbers, decimals, fractions (including unicode), and ranges (`1-2`, `1 to 2`, `¼-½`).
- Written numbers: `one`, `five`, `twenty-one`, `a` (treated as 1).
- Units: standard units + abbreviations (`tbsp`, `tbs.`, `kg`, `c`, `fl oz`, etc.) and common food units (clove, stick, pinch, bunch, pack, can).
- Flags: `optional`, `to taste`, `to serve`, and `approx` (e.g. `about`, `approx.`, `~`, `roughly`).
- Instructions: preparation/state words are kept as muted instructions (e.g. `finely chopped`, `lukewarm`, `peeled`, `freshly ground`).
- Extras: comma/bracket notes are pulled into the extra tail, with nested brackets supported.
- Alternatives: ingredient-only alternatives stay inline (`black pepper | white pepper`), quantity/unit alternatives go behind a chevron.
- Multipliers: `2 x 150 g` or `3x250ml` multiply the quantity and show per-item amounts.
- Size notes: sizes like `1-inch`, `3-inch`, or `large` are preserved without breaking the ingredient.

## Quantity

*tldr;* scale your recipe, with a variety of formats!

This can be:

A number/decimal or range with an optional fraction and unit joined, or with a space. e.g.

- 4 vanilla beans (number) => **4** vanilla beans
- 4.5 vanilla beans (decimal) => **4.5** vanilla beans
- 4-5 vanilla beans (range) => **4-5** vanilla beans
- 1 tsp vanilla essence (attached fraction) => **1** *teaspoon* vanilla essence
- 1 ½ tbsp vanilla essence (spaced fraction) => **1.5** *tablespoons* vanilla essence

The parser will normalise any fractions to decimals e.g.

**1½** and **1 ½** will become **1.5**.

When displayed, metric recipes show decimals (**1.5 kg**) and US/imperial recipes show fractions (**1½ cups**). Spoon measures (teaspoons, tablespoons and their equivalents in other languages) always show fractions, as that's how they're written in every system: **¼ tsp**, not **0.3 tsp**.

The parser will attempt process any ranges in the ingredient line as well, e.g. **4-5** vanilla beans.

"What's the point in all this?" I hear you say! When we identify the numbers, we can run calculations with them, e.g. scale recipes.

## Units

Units of measurement, e.g.

- gram
- ounce
- pint
- cup

If you want to dig under the hood, have a look at the [lang.eng.js](https://github.com/jt196/recipe-ingredient-parser/blob/main/src/i18n/lang.eng.js) file from the parser module.

```js
const units = {
    ...
    bottle: ['bottle', 'btl', 'btl.'],
    container: ['container', 'cont', 'cont.'],
    cup: ['cup', 'c', 'c.'],
    kilogram: ['kilogram', 'kg', 'kg.'],
    stick: ['stick', 'sticks'],
    tablespoon: ['tablespoon', 'tbs', 'tbsp', 'tbspn', 'tbs.', 'tbsp.', 'tbspn.'],
    ...
}
```

We're basically looking for units like can, cup, stick, then **normalising** them with a standard unit, e.g.

- **1** *btl* milk => **1** *bottle* milk.
- **1** *kg* sugar => **1** *kilogram* sugar.

The idea being, if we know what to expect in the ingredients, they're easier to read and manipulate.

### Plurals

When the quantity is over 1, the units will return as plural, e.g.

- 1 tsp sugar => **1** *teaspoon* sugar
- 2 tsp sugar => **2** *teaspoons* sugar

### Unit systems and symbols

The parser tags each unit with a system (`metric`, `imperial`, `americanVolumetric`) and supplies a symbol when one is available (e.g. `g`, `oz`, `c`). The UI shows a legend for the detected systems and lets you switch between Metric / US Vol / Imperial. teaspoons/tablespoons are treated as system-neutral and don’t force a system choice.

### Languages

*tldr;* change your default language in the user settings.

Currently Supported:

- English
- German
- Italian
- Spanish
- French
- Portuguese
- Indonesian
- Hindi
- Russian
- Arabic
- Hungarian
- Czech

Obviously, different units and even numbers look different depending on your native tongue.

- **1.5** *kilogram* potatoes in German => **1,5** *Kilogramm* Kartoffeln

The above ingredients need to be interpreted differently, depending on what language they're in.

In our user [options](usage.md#settings), we need to set the language to the one closest to our mother tongue, or turn off parsing altogether (check **Display Original** in the settings, or individual recipe).

If your native language isn't supported, hit me up with an [issue](https://github.com/jt196/vanilla-cookbook/issues) and I'll try to get it added asap.

Have a look at this demo for an example of language switching:

<video width="640" height="360" controls>
  <source src="../../videos/lang_settings.mp4" type="video/mp4">
  Your browser does not support the video tag.
</video>

## Ingredient and Extra

*tldr;* the bit that goes after the ingredient, hidden by default.

I'll talk about these together, as they're intrinsically related.

A common pattern of recipes is to include any instructions or specifics after the recipe in brackets, or separated by one or more commas, e.g.

- 1 cup of sugar, granulated => **1** *cup* sugar *| granulated*
- 1 cup of sugar, granulated, caster is fine. => **1** *cup* sugar *| granulated, caster is fine.*
- 200g flour (sifted) => **200** *grams* flour *| sifted*

You'll also notice that the "of" has been removed, yep, it's doing that. All in the interest of brevity = readability.

By default, the Extra is hidden, to allow for a clean ingredients list. You can change the default setting in the user [options](usage.md#settings) section.

![volumetric-conversion-original](../images/ingredients-extra-hidden.png)

Lines with extra text show a small **…** after the ingredient. Tap it to show that line's extra text, and tap the text to hide it again:

![volumetric-conversion-original](../images/ingredients-extra-visible.png)

### Instructions vs Extras

The parser actively pulls instruction/state words into `instructions` and removes them from `ingredient`/`additional` (e.g. “lukewarm” won’t leave stray “luke”). New tidy-up stopwords keep filler like “and/or” from cluttering extras.

### Alternatives

Used to display optional inline ingredients. This can get very messy, so doesn't work super well on complex strings, **Clean Ingredients** is your friend, it should tidy things up a bit.

- Ingredient-only alternatives stay inline: `black pepper | white pepper`.
- Quantity/unit alternatives appear in the dropdown panel with small badges:
  - `ing` when an alternative ingredient is provided
  - `unit` when an alternative quantity/unit/system is provided
- Parenthetical or slash alternatives are captured without leaking units into the primary ingredient.

#### Original

![alternative ingredient original](../images/ingredients-alternative-original.png)

#### Alternative Hidden

![alternative ingredient hidden](../images/ingredients-alternative-hidden.png)

#### Alternative Shown

Scaling should work on the alternative ingredient.

![alternative ingredient shown](../images/ingredients-alternative-shown.png)

### Parsing Errors

If your ingredients are looking a bit wonky, then this is likely the cause of it. Our parser doesn't like:

- Ingredient separated from unit by comma
  - ❌ "1 teaspoon, sugar"
  - ✅ "1 teaspoon sugar"
- Double brackets
  - ❌ "1 cup water (bottled water is great, pond water is best (muddier the better))"
  - ✅ "1 cup water (bottled water is great, pond water is best, muddier the better)"
- Multiple units or quantities
  - ❌ "2 13.5 ounce cans full-fat coconut milk"
  - ✅ "2 cans full-fat coconut milk (13.5 ounces)"
  - ✅ "2 cans full-fat coconut milk, 13.5 ounces"

I'll try to add to more of these (or fix the parsing error) as and when they come up.

If it's truly borked and you don't want to edit the recipe, just check **Display Original**.

## Conversion

*tldr;* Set your default measurement system in the settings, or change it in the dropdown below the ingredients. Metric, imperial are supported well, US Cups/Volumetric is supported, kind of.

At the bottom of the ingredients section is a rather nifty feature, ingredient conversion.

Weight and volumes of liquid are easy enough to convert from one system to another as they involve relatively simple calculations. US Volumetric is it's own headache for most of us non-American users. So many of the internet's recipes use this, so I wanted to find a way to convert them. It turns out to be non-trivial, but it's working, kinda.

- **US Cups to Metric** - Measurement Dropdown

- 1 cup vegetable oil => **216** *grams* vegetable oil | *Vegetable oil (216 g/cup)*

That last bit isn't the extra, but the **Cup Match**. It's off by default; turn it on in your recipe settings to see every match inline, or use **Check matches** (below) to review them whenever you want reassurance you're not adding an incorrect match to your baking recipe.

"How do you perform this feat of conjuring"? I hear you ask!

First we figure out the measurement system from the units contained within the ingredients.

- grams + kilograms + litres => **Metric**
- pounds + ounces + fluid ounces => **Imperial**
- cups => **US Cups**

If they're mixed, it'll try and get the system by counting the instances of each one belonging to whatever category, e.g. grams *2, cups* 1 => metric. If they're equal, it'll get a bit confused. They shouldn't be there anyway, so take them out!

Note, teaspoons/tablespoons is system agnostic, as many folks use them for smaller ingredient quantities in recipes. However, if the system is found to be **US Cups**, it will attempt to convert them to grams. You can prevent this behaviour by checking **Use teaspoons and tablespoons instead of grams.** in the user settings.

Once we have a **Measurement System**, we can work out what conversion to do. Select the system you want to use in the dropdown (or select a default in the user options), and watch Vanilla perform its magic.

What we have is a big list of ingredients, and their approximate volumetric weight in grams, we can use this to run the conversion. It'll help if the ingredient is as simple as possible to run this. If nothing matches, Vanilla doesn't guess: the amount stays as written, with an asterisk, until you match it or set a density yourself (see below).

- 1 cup Madagascan weeping bee honey => **1** *cup* Madagascan weeping bee honey \*
- 1 cup honey => **336** *grams* honey | *Honey (336 g/cup)*

### Per-item quantities and multipliers

If a line has a multiplier (e.g. `6 x 50 g patties`), the main quantity remains as entered, and a muted tail shows the per-item amount `(per item: 50 g)`.

As you can see the longer honey ingredient failed. If you want it to work better, just move the extra bit to after a comma or in brackets:

- 1 cup honey, Madagascan weeping bee => **336** *grams* honey *| Madagascan weeping bee | Honey (336 g/cup)*

### Checking and fixing matches

When you're logged in and converting between cups and weights, any ingredient whose match isn't a sure thing gets a small warning icon next to it: amber when the match is **Likely** (e.g. "flour" matched "Flour (self-raising)"), red when it's a **Guess** or there's **No match** (the amount is left as written). An ingredient whose name is exactly a database name gets no icon.

![Match warning icons](../images/ingredients-match-flags.png)

Tap the icon to fix that one ingredient, or use **Check matches** under the ingredient list to see every match in the recipe at once. Each row shows the match and how confident it is. Hit **Change** to search the ingredient database and pick the right one, untick anything you don't want to save, then **Save matches**.

![Check matches dialog](../images/ingredients-match-dialog.png)

### Setting a density yourself

If the ingredient isn't in the database at all (katsuobushi, say), hit **Set density** (it opens by itself when there's no match) and tell Vanilla how heavy a cup of it is, in whichever way suits you:

- Drag the **slider** from lightest to heaviest. It tells you which familiar ingredients yours sits between, e.g. "Between Popcorn and Fresh herbs".
- Tap a familiar ingredient it's about as heavy as: popcorn, fresh herbs, corn flakes, panko, oats, flour, sugar, oil, water, peanut butter, salt or honey.
- Type the **g/cup** figure if you know it.
- Weigh some: fill a teaspoon, tablespoon, cup or 100 ml level, put it on the scale, enter the grams and hit **Use**. A level tablespoon of katsuobushi at 1 g works out at 16 g/cup.

Custom densities are saved and shared just like matches, and show as **Custom density** in the dialog.

Saved matches apply to every recipe with that ingredient name, not just this one, and they don't change the recipe text. Matches are shared: anything one person saves helps everyone on the site (if two people disagree, the most recent save wins), but the recipe owner's saved matches come before the shared ones, and your own come first of all. "yellow onions" saved as "Onions (minced)" stays matched in every recipe that uses yellow onions. Saved matches show as **Saved**; use **Forget** to send an ingredient back to automatic matching.

## Advanced: Ingredient Matching Configuration

The conversion feature uses fuzzy matching (Fuse.js) to find ingredients in the density database. The defaults work well for most cases, but advanced users can fine-tune the matching behaviour via environment variables.

| Variable | Default | Description |
| --- | --- | --- |
| `FUSE_THRESHOLD_STRICT` | `0.3` | Threshold for strict matching (0.0 = perfect match, 1.0 = match anything). Lower = stricter. |
| `FUSE_THRESHOLD_RELAXED` | `0.5` | Threshold for relaxed matching on individual words (e.g. "yellow onions" → "onions"). |
| `FUSE_MIN_WORD_LENGTH` | `3` | Minimum word length to attempt matching (prevents matching "of", "in", etc.). |
| `FUSE_DISTANCE` | `100` | How far from the start of text a match can be. Lower = matches must be near the beginning. |
| `FUSE_MIN_MATCH_CHAR_LENGTH` | `2` | Minimum characters that must match for a valid result. |

These are optional overrides - only set them if you're experiencing matching issues and understand Fuse.js parameters.
