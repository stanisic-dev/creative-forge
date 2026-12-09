/**
 * Ready-made CSVs for the demo brand (Halden Tea Co., fictional). Ten rows each, so
 * "batch from CSV" can be tried without preparing a file.
 */
const PRODUCTS = `headline,price,cta
Sencha Morning,$14,Shop sencha
Smoked Lapsang,$16,Shop lapsang
Jasmine Pearls,$22,Shop jasmine
Rooibos Vanilla,$12,Shop rooibos
Hojicha Roast,$15,Shop hojicha
Darjeeling First Flush,$24,Shop darjeeling
Mint Garden,$11,Shop mint
Oolong Ridge,$19,Shop oolong
Chai Spice,$13,Shop chai
Gyokuro Reserve,$29,Shop gyokuro
`;

const BANNERS = `headline,cta
Autumn blends are in,Shop now
Free shipping over $40,Order today
Taste six teas for $18,Get sampler
"Loose leaf, no plastic",See how
New: Hojicha Roast,Try it
Tea club: 10% off,Join free
Gift boxes from $25,Pick a box
Steep better at home,Read the guide
Cold brew season,Shop iced
Last call for Sencha,Order now
`;

const QUOTES = `quote,author
"The second cup is always the honest one.",Mara L.
"Tea is a pause you can hold.",Jonas P.
"Loose leaf changed my mornings.",Ida K.
"Smoky, sweet, and never bitter.",Theo R.
"I order the sampler every month.",Lena S.
"Jasmine pearls are pure calm.",Ravi D.
"Perfect with a book and rain.",Nora V.
"Finally a chai that is not syrup.",Ben A.
"The packaging is as good as the tea.",Sofia M.
"My office now runs on Sencha.",Ole H.
`;

const BY_TEMPLATE: Record<string, string> = {
  'product-post': PRODUCTS,
  'promo-banner': BANNERS,
  'quote-card': QUOTES,
};

export function sampleCsv(templateId: string): string | undefined {
  return BY_TEMPLATE[templateId];
}

export const SAMPLE_CSV_TEMPLATES = Object.keys(BY_TEMPLATE);
