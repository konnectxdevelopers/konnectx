// 3D marketplace-area icons (Microsoft Fluent Emoji, MIT licensed) used by the
// customer home "Discover" grid. Bundled locally so they load instantly.
const discoveryIcons = {
  services: require('../../../assets/discover/services.png'),
  products: require('../../../assets/discover/shopping.png'),
  professionals: require('../../../assets/discover/professionals.png'),
  jobs: require('../../../assets/discover/jobs.png'),
  projects: require('../../../assets/discover/projects.png'),
  businesses: require('../../../assets/discover/shops.png'),
};

export function discoveryIconFor(key) {
  return discoveryIcons[key] || discoveryIcons.services;
}
