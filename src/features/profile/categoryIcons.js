// 3D category icons (Microsoft Fluent Emoji, MIT licensed) for the customer
// category grids and listing fallbacks. Bundled locally so they load instantly.
const categoryIcons = {
  // Services
  'home-cleaning': require('../../../assets/categories/home-cleaning.png'),
  plumbing: require('../../../assets/categories/plumbing.png'),
  electrical: require('../../../assets/categories/electrical.png'),
  painting: require('../../../assets/categories/painting.png'),
  'beauty-wellness': require('../../../assets/categories/beauty-wellness.png'),
  photography: require('../../../assets/categories/photography.png'),
  'event-management': require('../../../assets/categories/event-management.png'),
  'interior-design': require('../../../assets/categories/interior-design.png'),
  'web-development': require('../../../assets/categories/web-development.png'),
  'graphic-design': require('../../../assets/categories/graphic-design.png'),
  'digital-marketing': require('../../../assets/categories/digital-marketing.png'),
  transportation: require('../../../assets/categories/transportation.png'),
  'education-training': require('../../../assets/categories/education-training.png'),
  'repair-maintenance': require('../../../assets/categories/repair-maintenance.png'),
  'other-services': require('../../../assets/categories/other-services.png'),

  // Shopping & Products
  fashion: require('../../../assets/categories/fashion.png'),
  electronics: require('../../../assets/categories/electronics.png'),
  'home-furniture': require('../../../assets/categories/interior-design.png'),
  grocery: require('../../../assets/categories/grocery.png'),
  'beauty-products': require('../../../assets/categories/beauty-wellness.png'),
  sports: require('../../../assets/categories/sports.png'),
  footwear: require('../../../assets/categories/footwear.png'),
  accessories: require('../../../assets/categories/accessories.png'),

  // Professionals & Freelancers
  'software-developers': require('../../../assets/categories/web-development.png'),
  designers: require('../../../assets/categories/graphic-design.png'),
  'content-writers': require('../../../assets/categories/content-writers.png'),
  consultants: require('../../../assets/discover/jobs.png'),

  // Jobs & Employment
  'it-software': require('../../../assets/categories/web-development.png'),
  'sales-marketing': require('../../../assets/categories/digital-marketing.png'),
  'finance-accounting': require('../../../assets/categories/finance-accounting.png'),
  healthcare: require('../../../assets/categories/healthcare.png'),
  'construction-trades': require('../../../assets/discover/services.png'),

  // Freelance Projects
  'website-development-project': require('../../../assets/categories/web-development.png'),
  'mobile-development-project': require('../../../assets/categories/mobile-development-project.png'),
  'graphic-design-project': require('../../../assets/categories/graphic-design.png'),
  'marketing-project': require('../../../assets/categories/digital-marketing.png'),

  // Businesses & Shops
  'retail-shop': require('../../../assets/discover/shops.png'),
  restaurant: require('../../../assets/categories/restaurant.png'),
  'digital-agency': require('../../../assets/categories/electronics.png'),
  'service-agency': require('../../../assets/discover/services.png'),
};

const fallbackIcon = categoryIcons['other-services'];

export function categoryIconFor(category = {}) {
  const slug = String(category.slug || '').trim().toLowerCase();
  if (categoryIcons[slug]) return categoryIcons[slug];

  const label = `${category.name || ''} ${slug}`.toLowerCase();
  if (/restaurant|cafe|café|bakery|dining|bistro|food joint/.test(label)) {
    return categoryIcons.restaurant;
  }
  if (/fashion|clothing|apparel|ethnic|dress|saree|garment/.test(label)) return categoryIcons.fashion;
  if (/footwear|shoe|sandal|sneaker|boot/.test(label)) return categoryIcons.footwear;
  if (/accessor|handbag|jewel|watch|bag\b/.test(label)) return categoryIcons.accessories;
  if (/grocery|supermarket|grocer|kirana|vegetable|fruit/.test(label)) return categoryIcons.grocery;
  if (/health|doctor|medical|clinic|nurse|hospital|dental/.test(label)) {
    return categoryIcons.healthcare;
  }
  if (/finance|account|money|tax|audit|bookkeep|bank/.test(label)) {
    return categoryIcons['finance-accounting'];
  }
  if (/writer|writing|content|copywrit|editor/.test(label)) {
    return categoryIcons['content-writers'];
  }
  if (/consult/.test(label)) return categoryIcons.consultants;
  if (/sport|gym|fitness|athlet|game/.test(label)) return categoryIcons.sports;
  if (/electronic|laptop|computer|mobile|phone|gadget|camera|tv\b/.test(label)) {
    return categoryIcons.electronics;
  }
  if (/clean|housekeep|maid|pest/.test(label)) return categoryIcons['home-cleaning'];
  if (/plumb|pipe|water/.test(label)) return categoryIcons.plumbing;
  if (/electric|wiring/.test(label)) return categoryIcons.electrical;
  if (/paint/.test(label)) return categoryIcons.painting;
  if (/beauty|wellness|salon|spa|makeup|hair|massage|groom/.test(label)) {
    return categoryIcons['beauty-wellness'];
  }
  if (/photo|camera/.test(label)) return categoryIcons.photography;
  if (/event|party|wedding/.test(label)) return categoryIcons['event-management'];
  if (/interior|decor|furnish|furniture|home &/.test(label)) return categoryIcons['interior-design'];
  if (/web|software|app\b|development|it\b/.test(label)) return categoryIcons['web-development'];
  if (/graphic|brand|logo|design/.test(label)) return categoryIcons['graphic-design'];
  if (/marketing|digital|seo|social/.test(label)) return categoryIcons['digital-marketing'];
  if (/transport|delivery|logistic|cab|taxi|driver/.test(label)) {
    return categoryIcons.transportation;
  }
  if (/education|tutor|training|coaching|school/.test(label)) {
    return categoryIcons['education-training'];
  }
  if (/repair|maintenance|appliance|mechanic/.test(label)) {
    return categoryIcons['repair-maintenance'];
  }
  return fallbackIcon;
}
