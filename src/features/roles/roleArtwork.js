// Shared role artwork. Every role tile/hero uses a 2:1 illustration whose
// subject sits on the right side, so images are anchored right and the empty
// left edge is the part that gets cropped.
export const ROLE_ARTWORK_ASPECT = 1774 / 887;

export const roleArtwork = {
  customer: require('../../../assets/role-customer.jpg'),
  professional: require('../../../assets/role-professional.jpg'),
  business: require('../../../assets/role-business.jpg'),
  hiring: require('../../../assets/role-hiring.jpg'),
};

export function roleArtworkFor(slug) {
  return roleArtwork[slug];
}
