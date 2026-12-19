import { useCallback, useEffect, useMemo, useState } from 'react';
import { router, useIsFocused } from 'expo-router';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../../auth/AuthProvider';
import {
  AppButton,
  AppInput,  AppPressable,
  AppText,
  Badge,
  DateField,
  InlineAlert,
  LoadingState,
  SearchBar,
} from '../../components/ui';
import MessageInteractionButton from '../../components/MessageInteractionButton';
import {
  getCategoriesRequest,
  getFavoritesRequest,
  getMarketplaceCategoryTreeRequest,
  listServicesRequest,
  listProductsRequest,
  listJobsRequest,
  getMyApplicationsRequest,
  listProjectsRequest,
  listProfessionalsRequest,
  listBusinessesRequest,
  removeFavoriteRequest,
  saveFavoriteRequest,} from '../../services/marketplace/marketplaceService';
import { colors, radii, shadows, spacing } from '../../theme/tokens';
import ProductCard from '../marketplace/ProductCard';
import ServiceListingCard from '../marketplace/ServiceListingCard';
import MarketplaceListingCard from '../marketplace/MarketplaceListingCard';
import OpportunityCard from '../marketplace/OpportunityCard';
import HomeListingCard from '../marketplace/HomeListingCard';
import AreaListingCard from '../marketplace/AreaListingCard';
import {
  DashboardAccountTypeSwitcher,
  DashboardDetail,
  DashboardGreeting,
  DashboardImageBackdrop,
  DashboardLayout,
  DashboardModuleCard,
  DashboardProfileCard,
  DashboardProfileStatus,
  DashboardSection,
} from './DashboardUi';
import { dashboardAssets } from './dashboardAssets';
import { discoveryIconFor } from './discoveryIcons';
import ExploreCategoryGrid from './ExploreCategoryGrid';
import {
  ExploreAreaSwitcher,
  ExploreFilterPanel,
  FilterChoice,
  FilterChips,
  FilterGroup,
} from './ExploreFilters';
import useResponsive from '../../theme/useResponsive';

const tabs = [
  { key: 'home', label: 'Home', icon: 'home-outline', activeIcon: 'home' },
  { key: 'explore', label: 'Explore', icon: 'compass-outline', activeIcon: 'compass' },
  { key: 'bookings', label: 'Bookings', icon: 'calendar-month-outline', activeIcon: 'calendar-month' },
  { key: 'favorites', label: 'Saved', icon: 'heart-outline', activeIcon: 'heart' },
  { key: 'profile', label: 'Profile', icon: 'account-outline', activeIcon: 'account' },
];

const discoverySections = [
  { key: 'services', label: 'Services', icon: 'wrench-outline' },
  { key: 'products', label: 'Shopping', icon: 'shopping-outline' },
  { key: 'professionals', label: 'Pros', icon: 'account-tie-outline' },
  { key: 'jobs', label: 'Jobs', icon: 'briefcase-outline' },
  { key: 'projects', label: 'Projects', icon: 'rocket-launch-outline' },
  { key: 'businesses', label: 'Shops', icon: 'storefront-outline' },
];

// Area tabs shown at the top of the Explore tab.
const exploreSections = [
  { key: 'services', label: 'Services' },
  { key: 'products', label: 'Shopping & Products' },
  { key: 'professionals', label: 'Professionals' },
  { key: 'jobs', label: 'Jobs & Employment' },
  { key: 'projects', label: 'Freelance Projects' },
  { key: 'businesses', label: 'Businesses & Shops' },
];

// Home preview sections for the five marketplace areas beyond Services.
const homeAreaSections = [
  {
    key: 'products',
    title: 'Shopping & Products',
    subtitle: 'Great finds from local shops and sellers',
    loadingMessage: 'Loading products...',
    emptyTitle: 'No products yet',
    icon: 'shopping-outline',
    emptySubtitle: 'Published products from shops will appear here.',
    itemType: 'product',
    buildPath: (item) => `/product/${item.id}`,
  },
  {
    key: 'professionals',
    title: 'Professionals & Freelancers',
    subtitle: 'Skilled pros ready to take on your work',
    loadingMessage: 'Loading professionals...',
    emptyTitle: 'No professionals yet',
    icon: 'account-tie-outline',
    emptySubtitle: 'Published professional profiles will appear here.',
    itemType: 'professional',
    buildPath: (item) => `/listing/${item.listingId || item.id}`,
  },
  {
    key: 'jobs',
    title: 'Jobs & Employment',
    subtitle: 'Latest openings hiring right now',
    loadingMessage: 'Loading jobs...',
    emptyTitle: 'No jobs yet',
    icon: 'briefcase-outline',
    emptySubtitle: 'New job openings will appear here.',
    itemType: 'job',
    buildPath: (item) => `/job/${item.id}`,
  },
  {
    key: 'projects',
    title: 'Freelance Projects',
    subtitle: 'Open projects looking for talent',
    loadingMessage: 'Loading projects...',
    emptyTitle: 'No projects yet',
    icon: 'rocket-launch-outline',
    emptySubtitle: 'New freelance projects will appear here.',
    itemType: 'project',
    buildPath: (item) => `/project/${item.id}`,
  },
  {
    key: 'businesses',
    title: 'Businesses & Shops',
    subtitle: 'Discover local businesses near you',
    loadingMessage: 'Loading businesses...',
    emptyTitle: 'No businesses yet',
    icon: 'storefront-outline',
    emptySubtitle: 'Published business profiles will appear here.',
    itemType: 'business',
    buildPath: (item) => `/listing/${item.listingId || item.id}`,
  },
];

const emptyHomeArea = { items: [], loading: true, error: null };

const favoriteLabels = {
  service: 'Services',
  product: 'Products',
  professional: 'Professionals',
  professional_profile: 'Professionals',
  job: 'Jobs',
  project: 'Projects',
  freelance_project: 'Projects',
  business: 'Businesses',
  business_profile: 'Businesses',
};

const favoriteTypeLabels = {
  service: 'Service',
  product: 'Product',
  professional: 'Professional',
  professional_profile: 'Professional',
  job: 'Job',
  project: 'Project',
  freelance_project: 'Project',
  business: 'Business',
  business_profile: 'Business',
};

function openFavorite(item) {
  const id = item.listingId || item.id;
  if (item.type === 'service') return router.push(`/service/${id}`);
  if (item.type === 'product') return router.push(`/product/${id}`);
  if (item.type === 'job') return router.push(`/job/${id}`);
  if (item.type === 'project' || item.type === 'freelance_project') {
    return router.push(`/project/${id}`);
  }
  return router.push(`/listing/${id}`);
}

export default function CustomerDashboardScreen({
  dashboard,
  refreshing,
  onRefresh,
  error,
}) {
  const [activeTab, setActiveTab] = useState('home');
  const [searchText, setSearchText] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [serviceResult, setServiceResult] = useState({
    key: null,
    services: [],
    pagination: null,
    page: 1,
    error: null,
  });
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoryError, setCategoryError] = useState(null);
  const [locationInput, setLocationInput] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [minPriceInput, setMinPriceInput] = useState('');
  const [maxPriceInput, setMaxPriceInput] = useState('');
  const [minPriceFilter, setMinPriceFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [pricingFilter, setPricingFilter] = useState('');
  const [deliveryFilter, setDeliveryFilter] = useState('');
  const [providerRoleFilter, setProviderRoleFilter] = useState('');
  const [availableDayFilter, setAvailableDayFilter] = useState('');
  const [minRatingFilter, setMinRatingFilter] = useState('');
  const [sort, setSort] = useState('newest');
  const [activeCategoryId, setActiveCategoryId] = useState('');
  const [activeSubcategoryId, setActiveSubcategoryId] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [activeSection, setActiveSection] = useState('services');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [discoveryResult, setDiscoveryResult] = useState({
    loading: false,
    loadingMore: false,
    items: [],
    pagination: null,
    page: 1,
    error: null,
  });
  const [jobTree, setJobTree] = useState([]);
  const [jobCategoryError, setJobCategoryError] = useState(null);
  const [jobFilterValues, setJobFilterValues] = useState({
    categoryId: '',
    subcategoryId: '',
    employmentType: '',
    workMode: '',
    location: '',
    experienceMax: '',
    minSalary: '',
    maxSalary: '',
    skills: '',
    education: '',
    postedWithin: '',
    sort: 'newest',
  });
  const [jobFilters, setJobFilters] = useState({});
  const [projectTree, setProjectTree] = useState([]);
  const [projectCategoryError, setProjectCategoryError] = useState(null);
  const [projectFilterValues, setProjectFilterValues] = useState({
    categoryId: '',
    subcategoryId: '',
    minBudget: '',
    maxBudget: '',
    deadline: '',
    location: '',
    workMode: '',
    skills: '',
    sort: 'newest',
  });
  const [projectFilters, setProjectFilters] = useState({});
  const [professionalFilterValues, setProfessionalFilterValues] = useState({
    category: '',
    skill: '',
    location: '',
    minExperience: '',
    maxExperience: '',
    sort: 'newest',
  });
  const [professionalFilters, setProfessionalFilters] = useState({});
  const [businessFilterValues, setBusinessFilterValues] = useState({
    category: '',
    location: '',
    sort: 'newest',
  });
  const [businessFilters, setBusinessFilters] = useState({});
  const [homeAreas, setHomeAreas] = useState(() => ({
    products: emptyHomeArea,
    professionals: emptyHomeArea,
    jobs: emptyHomeArea,
    projects: emptyHomeArea,
    businesses: emptyHomeArea,
  }));
  const [myApplications, setMyApplications] = useState([]);
  const [myApplicationsLoading, setMyApplicationsLoading] = useState(false);
  const [myApplicationsError, setMyApplicationsError] = useState(null);
  const [productTree, setProductTree] = useState([]);
  const [marketplaceCategoryTrees, setMarketplaceCategoryTrees] = useState([]);
  const [areaCategoriesLoading, setAreaCategoriesLoading] = useState(true);
  const [areaCategoryError, setAreaCategoryError] = useState(null);
  const [prodCategoryId, setProdCategoryId] = useState('');
  const [prodSubcategoryId, setProdSubcategoryId] = useState('');
  const [prodBrand, setProdBrand] = useState('');
  const [prodSize, setProdSize] = useState('');
  const [prodColor, setProdColor] = useState('');
  const [prodAttributeFilters, setProdAttributeFilters] = useState({});
  const [prodCondition, setProdCondition] = useState('');
  const [prodInStockOnly, setProdInStockOnly] = useState(false);
  const [prodSort, setProdSort] = useState('newest');
  const [prodResult, setProdResult] = useState({
    loading: false,
    loadingMore: false,
    items: [],
    facets: { brands: [], sizes: [], colors: [], conditions: [], filterableKeys: [] },
    pagination: null,
    page: 1,
    error: null,
  });
  const { session } = useAuth();
  const responsive = useResponsive();
  const isFocused = useIsFocused();
  const productColumns = responsive.contentWidth >= 420 ? 3 : 2;
  const productCardWidth = Math.floor(
    (responsive.contentWidth - 10 * (productColumns - 1)) / productColumns
  );
  const [favorites, setFavorites] = useState([]);
  const [favoritePagination, setFavoritePagination] = useState(null);
  const [favoritesLoadingMore, setFavoritesLoadingMore] = useState(false);
  const [favoriteError, setFavoriteError] = useState(null);

  useEffect(() => {
    if (!isFocused || !session?.token) return undefined;
    let active = true;
    getFavoritesRequest(session, { page: 1, limit: 50 })
      .then((response) => {
        if (active) {
          setFavorites(response.favorites || []);
          setFavoritePagination(response.pagination || null);
          setFavoriteError(null);
        }
      })
      .catch((requestError) => {
        if (active) setFavoriteError(requestError?.message || 'Could not load saved listings.');
      });
    return () => {
      active = false;
    };
  }, [isFocused, refreshKey, session]);

  const loadMoreFavorites = async () => {
    if (!favoritePagination?.hasMore || favoritesLoadingMore) return;
    setFavoritesLoadingMore(true);
    setFavoriteError(null);
    try {
      const response = await getFavoritesRequest(session, {
        page: favoritePagination.page + 1,
        limit: favoritePagination.limit,
      });
      setFavorites((current) => [...current, ...(response.favorites || [])]);
      setFavoritePagination(response.pagination || null);
    } catch (requestError) {
      setFavoriteError(requestError?.message || 'Could not load more saved items.');
    } finally {
      setFavoritesLoadingMore(false);
    }
  };

  const toggleFavorite = async (type, id) => {
    if (!session?.token) {
      setFavoriteError('Sign in to save marketplace listings.');
      return;
    }
    const alreadySaved = favorites.some((item) => item.type === type && item.id === id);
    setFavoriteError(null);
    try {
      if (alreadySaved) {
        await removeFavoriteRequest(session, type, id);
        setFavorites((current) => current.filter((item) => !(item.type === type && item.id === id)));
      } else {
        await saveFavoriteRequest(session, type, id);
        setFavorites((current) => [...current, { type, id }]);
      }
    } catch (requestError) {
      setFavoriteError(requestError?.message || 'Could not update saved listings.');
    }
  };

  useEffect(() => {
    setFiltersOpen(false);
  }, [activeSection]);

  useEffect(() => {
    let active = true;
    getCategoriesRequest()
      .then((res) => {
        if (active) {
          setCategories(res.categories || []);
          setCategoryError(null);
        }
      })
      .catch((err) => {
        if (active) setCategoryError(err?.message || 'Could not load service categories.');
      })
      .finally(() => {
        if (active) setCategoriesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    setAreaCategoriesLoading(true);
    const loadTree = (section) => getMarketplaceCategoryTreeRequest(section)
      .then((res) => ({ res }))
      .catch((err) => ({ err }));
    Promise.all([loadTree(), loadTree('product')])
      .then(([allTree, productResult]) => {
        if (!active) return;
        if (allTree.res) setMarketplaceCategoryTrees(allTree.res.tree || []);
        if (productResult.res) {
          const tree = productResult.res.tree || [];
          const root = tree.find((n) => n.listingType === 'product' || n.slug === 'shopping-products');
          setProductTree(
            root?.children?.length ? root.children : tree.filter((n) => n.listingType === 'product')
          );
        }
        const requestError = allTree.err || productResult.err;
        setAreaCategoryError(
          requestError ? requestError.message || 'Could not load marketplace categories.' : null
        );
      })
      .finally(() => {
        if (active) setAreaCategoriesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const currentProductFilters = useMemo(() => ({
    q: submittedSearch || undefined,
    categoryId: prodCategoryId || undefined,
    subcategoryId: prodSubcategoryId || undefined,
    brand: prodBrand || undefined,
    size: prodSize || undefined,
    color: prodColor || undefined,
    attributeFilters: Object.keys(prodAttributeFilters).length ? prodAttributeFilters : undefined,
    condition: prodCondition || undefined,
    inStock: prodInStockOnly ? 'true' : undefined,
    minPrice: minPriceFilter || undefined,
    maxPrice: maxPriceFilter || undefined,
    sort: prodSort,
    limit: 10,
  }), [
    maxPriceFilter,
    minPriceFilter,
    prodBrand,
    prodAttributeFilters,
    prodCategoryId,
    prodColor,
    prodCondition,
    prodInStockOnly,
    prodSize,
    prodSort,
    prodSubcategoryId,
    submittedSearch,
  ]);

  useEffect(() => {
    if (activeSection !== 'products') return;
    let active = true;
    setProdResult((curr) => ({ ...curr, loading: true, error: null }));
    listProductsRequest({ ...currentProductFilters, page: 1 })
      .then((res) => {
        if (!active) return;
        setProdResult({
          loading: false,
          loadingMore: false,
          items: res.items || res.products || [],
          facets: res.facets || { brands: [], sizes: [], colors: [], conditions: [], filterableKeys: [] },
          pagination: res.pagination || null,
          page: 1,
          error: null,
        });
      })
      .catch((err) => {
        if (!active) return;
        setProdResult((curr) => ({
          ...curr,
          loading: false,
          loadingMore: false,
          error: err?.message || 'Could not load products.',
        }));
      });
    return () => {
      active = false;
    };
  }, [activeSection, currentProductFilters, refreshKey]);

  const loadMoreProducts = async () => {
    if (!prodResult.pagination?.hasMore || prodResult.loadingMore) return;
    const nextPage = (prodResult.page || 1) + 1;
    setProdResult((curr) => ({ ...curr, loadingMore: true }));
    try {
      const res = await listProductsRequest({ ...currentProductFilters, page: nextPage });
      setProdResult((curr) => ({
        ...curr,
        loadingMore: false,
        items: [...curr.items, ...(res.items || res.products || [])],
        pagination: res.pagination || null,
        page: nextPage,
      }));
    } catch (err) {
      setProdResult((curr) => ({
        ...curr,
        loadingMore: false,
        error: err?.message || 'Could not load more products.',
      }));
    }
  };

  useEffect(() => {
    let active = true;
    getMarketplaceCategoryTreeRequest('job')
      .then((response) => {
        if (active) setJobTree(response.tree || []);
      })
      .catch((err) => {
        if (active) setJobCategoryError(err?.message || 'Could not load job categories.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getMarketplaceCategoryTreeRequest('project')
      .then((response) => {
        if (active) setProjectTree(response.tree || response.categories || []);
      })
      .catch((err) => {
        if (active) setProjectCategoryError(err?.message || 'Could not load project categories.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'home') return undefined;
    let active = true;
    setHomeAreas((current) => {
      const next = {};
      for (const key of Object.keys(current)) {
        next[key] = { ...current[key], loading: true, error: null };
      }
      return next;
    });
    const requests = [
      ['products', () => listProductsRequest({ page: 1, limit: 6 }), (r) => r.items || r.products || []],
      ['professionals', () => listProfessionalsRequest({ page: 1, limit: 6 }), (r) => r.professionals || r.items || []],
      ['jobs', () => listJobsRequest({ page: 1, limit: 6 }), (r) => r.jobs || r.items || []],
      ['projects', () => listProjectsRequest({ page: 1, limit: 6 }), (r) => r.projects || r.items || []],
      ['businesses', () => listBusinessesRequest({ page: 1, limit: 6 }), (r) => r.businesses || r.items || []],
    ];
    requests.forEach(([key, request, pickItems]) => {
      Promise.resolve()
        .then(request)
        .then((response) => {
          if (!active) return;
          setHomeAreas((current) => ({
            ...current,
            [key]: { items: pickItems(response || {}), loading: false, error: null },
          }));
        })
        .catch((requestError) => {
          if (!active) return;
          setHomeAreas((current) => ({
            ...current,
            [key]: {
              items: [],
              loading: false,
              error: requestError?.message || 'Could not load listings.',
            },
          }));
        });
    });
    return () => {
      active = false;
    };
  }, [activeTab, refreshKey]);

  useEffect(() => {
    if (activeSection === 'services' || activeSection === 'products') return;
    let active = true;
    setDiscoveryResult({
      loading: true,
      loadingMore: false,
      items: [],
      pagination: null,
      page: 1,
      error: null,
    });
    const request = {
      professionals: listProfessionalsRequest,
      jobs: listJobsRequest,
      projects: listProjectsRequest,
      businesses: listBusinessesRequest,
    }[activeSection];
    const requestParams = {
      q: submittedSearch || undefined,
      page: 1,
      limit: 10,
      ...(activeSection === 'professionals' ? professionalFilters : {}),
      ...(activeSection === 'businesses' ? businessFilters : {}),
      ...(activeSection === 'jobs' ? { ...jobFilters, page: 1, limit: 10 } : {}),
      ...(activeSection === 'projects' ? { ...projectFilters, page: 1, limit: 10 } : {}),
    };
    Promise.resolve(request ? request(requestParams) : { items: [] })
      .then((response) => {
        if (!active) return;
        const items =
          response.professionals || response.jobs ||
          response.projects || response.businesses || [];
        setDiscoveryResult({
          loading: false,
          loadingMore: false,
          items,
          pagination: response.pagination || null,
          page: 1,
          error: null,
        });
      })
      .catch((err) => {
        if (active) setDiscoveryResult({
          loading: false,
          loadingMore: false,
          items: [],
          pagination: null,
          page: 1,
          error: err?.message || 'Could not load marketplace listings.',
        });
      });
    return () => {
      active = false;
    };
  }, [
    activeSection,
    businessFilters,
    jobFilters,
    professionalFilters,
    projectFilters,
    refreshKey,
    submittedSearch,
  ]);

  useEffect(() => {
    if (activeSection !== 'jobs' || !session?.token) return undefined;
    let active = true;
    setMyApplicationsLoading(true);
    setMyApplicationsError(null);
    getMyApplicationsRequest(session)
      .then((response) => {
        if (active) setMyApplications(response.items || []);
      })
      .catch((err) => {
        if (active) setMyApplicationsError(err?.message || 'Could not load your applications.');
      })
      .finally(() => {
        if (active) setMyApplicationsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeSection, refreshKey, session]);

  const loadMoreJobs = async () => {
    if (!discoveryResult.pagination?.hasMore || discoveryResult.loadingMore) return;
    const nextPage = (discoveryResult.page || 1) + 1;
    setDiscoveryResult((current) => ({ ...current, loadingMore: true }));
    try {
      const response = await listJobsRequest({
        q: submittedSearch || undefined,
        ...jobFilters,
        page: nextPage,
        limit: 10,
      });
      setDiscoveryResult((current) => ({
        ...current,
        loadingMore: false,
        items: [...current.items, ...(response.jobs || response.items || [])],
        pagination: response.pagination || null,
        page: nextPage,
      }));
    } catch (err) {
      setDiscoveryResult((current) => ({
        ...current,
        loadingMore: false,
        error: err?.message || 'Could not load more jobs.',
      }));
    }
  };

  const loadMoreProjects = async () => {
    if (!discoveryResult.pagination?.hasMore || discoveryResult.loadingMore) return;
    const nextPage = (discoveryResult.page || 1) + 1;
    setDiscoveryResult((current) => ({ ...current, loadingMore: true }));
    try {
      const response = await listProjectsRequest({
        q: submittedSearch || undefined,
        ...projectFilters,
        page: nextPage,
        limit: 10,
      });
      setDiscoveryResult((current) => ({
        ...current,
        loadingMore: false,
        items: [...current.items, ...(response.projects || response.items || [])],
        pagination: response.pagination || null,
        page: nextPage,
      }));
    } catch (err) {
      setDiscoveryResult((current) => ({
        ...current,
        loadingMore: false,
        error: err?.message || 'Could not load more projects.',
      }));
    }
  };

  const loadMorePeopleOrBusinesses = async () => {
    if (!discoveryResult.pagination?.hasMore || discoveryResult.loadingMore) return;
    const nextPage = (discoveryResult.page || 1) + 1;
    const request = activeSection === 'professionals'
      ? listProfessionalsRequest
      : listBusinessesRequest;
    setDiscoveryResult((current) => ({ ...current, loadingMore: true }));
    try {
      const response = await request({
        q: submittedSearch || undefined,
        ...(activeSection === 'professionals' ? professionalFilters : businessFilters),
        page: nextPage,
        limit: 10,
      });
      const items = activeSection === 'professionals'
        ? response.professionals || response.items || []
        : response.businesses || response.items || [];
      setDiscoveryResult((current) => ({
        ...current,
        loadingMore: false,
        items: [...current.items, ...items],
        pagination: response.pagination || null,
        page: nextPage,
      }));
    } catch (requestError) {
      setDiscoveryResult((current) => ({
        ...current,
        loadingMore: false,
        error: requestError?.message || 'Could not load more listings.',
      }));
    }
  };

  const currentServiceFilters = useMemo(() => ({
    q: submittedSearch || undefined,
    categoryId: activeCategoryId || undefined,
    subcategoryId: activeSubcategoryId || undefined,
    location: locationFilter.trim() || undefined,
    minPrice: minPriceFilter || undefined,
    maxPrice: maxPriceFilter || undefined,
    pricingType: pricingFilter || undefined,
    deliveryMethod: deliveryFilter || undefined,
    providerRole: providerRoleFilter || undefined,
    availableDay: availableDayFilter !== '' ? availableDayFilter : undefined,
    minRating: minRatingFilter || undefined,
    verified: verifiedOnly ? true : undefined,
    sort,
  }), [
    activeCategoryId,
    activeSubcategoryId,
    availableDayFilter,
    deliveryFilter,
    locationFilter,
    maxPriceFilter,
    minPriceFilter,
    minRatingFilter,
    pricingFilter,
    providerRoleFilter,
    sort,
    submittedSearch,
    verifiedOnly,
  ]);
  const serviceQueryKey = JSON.stringify({ ...currentServiceFilters, refreshKey });
  const currentServiceResult = serviceResult.key === serviceQueryKey ? serviceResult : null;
  const liveServices = currentServiceResult?.services || [];
  const pagination = currentServiceResult?.pagination || null;
  const page = currentServiceResult?.page || 1;
  const servicesError = currentServiceResult?.error || null;
  const servicesLoading = currentServiceResult === null;

  useEffect(() => {
    let active = true;
    listServicesRequest({ ...currentServiceFilters, page: 1, limit: 8 })
      .then((res) => {
        if (!active) return;
        setServiceResult({
          key: serviceQueryKey,
          services: res.services || [],
          pagination: res.pagination || null,
          page: 1,
          error: null,
        });
      })
      .catch((err) => {
        if (active) {
          setServiceResult({
            key: serviceQueryKey,
            services: [],
            pagination: null,
            page: 1,
            error: err?.message || 'Could not load services.',
          });
        }
      })
    return () => {
      active = false;
    };
  }, [
    currentServiceFilters,
    serviceQueryKey,
  ]);

  const { profile, user, profileCompletion, verificationStatus } = dashboard;
  const profileName = profile.fullName || user.name;
  const location = [profile.city, profile.state].filter(Boolean).join(', ');
  const activeCategory = categories.find((category) => category.id === activeCategoryId);
  const jobCategoryRoot = jobTree.find((category) =>
    category.listingType === 'job' || category.slug === 'jobs-employment'
  );
  const jobCategories = jobCategoryRoot?.children?.length
    ? jobCategoryRoot.children
    : jobTree.filter((category) => category.listingType === 'job');
  const projectCategoryRoot = projectTree.find((category) =>
    category.listingType === 'project' || category.slug === 'freelance-projects'
  );
  const projectCategories = projectCategoryRoot?.children?.length
    ? projectCategoryRoot.children
    : projectTree.filter((category) => category.listingType === 'project');
  const activeProjectCategory = projectCategories.find((category) =>
    category.id === projectFilterValues.categoryId
  );
  const activeJobCategory = jobCategories.find((category) =>
    category.id === jobFilterValues.categoryId
  );
  const professionalCategoryRoot = marketplaceCategoryTrees.find((category) =>
    category.listingType === 'professional' || category.slug === 'professionals-freelancers'
  );
  const professionalCategories = professionalCategoryRoot?.children?.length
    ? professionalCategoryRoot.children
    : marketplaceCategoryTrees.filter((category) => category.listingType === 'professional');
  const businessCategoryRoot = marketplaceCategoryTrees.find((category) =>
    category.listingType === 'business' || category.slug === 'businesses-shops'
  );
  const businessCategories = businessCategoryRoot?.children?.length
    ? businessCategoryRoot.children
    : marketplaceCategoryTrees.filter((category) => category.listingType === 'business');
  const editProfile = () => router.push('/role-profile/customer');

  const submitSearch = () => setSubmittedSearch(searchText.trim());
  const refreshMarketplace = useCallback(async () => {
    setRefreshKey((current) => current + 1);
    await onRefresh?.();
  }, [onRefresh]);
  const loadMoreServices = async () => {
    if (!pagination?.hasMore || loadingMore) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const response = await listServicesRequest({
        ...currentServiceFilters,
        page: nextPage,
        limit: 8,
      });
      setServiceResult((current) => current.key === serviceQueryKey
        ? {
          ...current,
          services: [...current.services, ...(response.services || [])],
          pagination: response.pagination || null,
          page: nextPage,
          error: null,
        }
        : current);
    } catch (err) {
      setServiceResult((current) => current.key === serviceQueryKey
        ? { ...current, error: err?.message || 'Could not load more services.' }
        : current);
    } finally {
      setLoadingMore(false);
    }
  };
  const filtersFromValues = (values) =>
    Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ''));

  const selectServiceCategory = (category) => {
    setActiveCategoryId(category?.id || '');
    setActiveSubcategoryId('');
  };

  const selectProductCategory = (category) => {
    setProdCategoryId(category?.id || '');
    setProdSubcategoryId('');
    setProdBrand('');
    setProdSize('');
    setProdColor('');
    setProdAttributeFilters({});
    setProdCondition('');
  };

  const selectProfessionalCategory = (category) => {
    const next = { ...professionalFilterValues, category: category?.name || '' };
    setProfessionalFilterValues(next);
    setProfessionalFilters(filtersFromValues(next));
  };

  const selectBusinessCategory = (category) => {
    const next = { ...businessFilterValues, category: category?.name || '' };
    setBusinessFilterValues(next);
    setBusinessFilters(filtersFromValues(next));
  };

  const selectJobCategory = (category) => {
    const next = {
      ...jobFilterValues,
      categoryId: category?.id || '',
      subcategoryId: '',
    };
    setJobFilterValues(next);
    setJobFilters(filtersFromValues(next));
  };

  const selectProjectCategory = (category) => {
    const next = {
      ...projectFilterValues,
      categoryId: category?.id || '',
      subcategoryId: '',
    };
    setProjectFilterValues(next);
    setProjectFilters(filtersFromValues(next));
  };

  const renderSearch = () => (
    <SearchBar
      onChangeText={(value) => {
        setSearchText(value);
      }}
      onSubmit={() => {
        if (activeTab === 'home') {
          router.push({
            pathname: '/marketplace-search',
            params: { q: searchText.trim() },
          });
        } else {
          submitSearch();
        }
      }}
      placeholder="Search across services, products, people, and work..."
      value={searchText}
    />
  );

  const toOptions = (pairs) => pairs.map(([value, label]) => ({ value, label }));

  const renderSubcategoryRail = (label, items, value, onChange) => {
    if (!items?.length) return null;
    return (
      <FilterChips
        onChange={onChange}
        options={[
          { value: '', label: `All ${label}` },
          ...items.map((item) => ({ value: item.id, label: item.name })),
        ]}
        value={value}
      />
    );
  };

  const applyJobValues = (next) => {
    setJobFilterValues(next);
    setJobFilters(filtersFromValues(next));
  };

  const clearJobFilters = () => {
    const cleared = { ...jobFilterValues };
    Object.keys(cleared).forEach((key) => {
      cleared[key] = key === 'sort' ? 'newest' : '';
    });
    setJobFilterValues(cleared);
    setJobFilters({});
    setSubmittedSearch('');
    setSearchText('');
  };

  const renderJobFilters = () => {
    const activeCount = Object.entries(jobFilterValues).filter(
      ([key, value]) => key !== 'sort' && value !== ''
    ).length;
    return (
      <ExploreFilterPanel
        activeCount={activeCount}
        onApply={() => {
          setJobFilters(filtersFromValues(jobFilterValues));
          setFiltersOpen(false);
        }}
        onClear={clearJobFilters}
        onToggle={() => setFiltersOpen((value) => !value)}
        open={filtersOpen}
      >
        {jobCategoryError ? <InlineAlert message={jobCategoryError} variant="error" /> : null}

        <FilterGroup label="Employment type">
          <FilterChips
            onChange={(value) => applyJobValues({ ...jobFilterValues, employmentType: value })}
            options={toOptions([
              ['', 'Any'],
              ['full-time', 'Full-time'],
              ['part-time', 'Part-time'],
              ['contract', 'Contract'],
              ['temporary', 'Temporary'],
              ['internship', 'Internship'],
            ])}
            value={jobFilterValues.employmentType}
            wrap
          />
        </FilterGroup>

        <FilterGroup label="Work mode">
          <FilterChips
            onChange={(value) => applyJobValues({ ...jobFilterValues, workMode: value })}
            options={toOptions([
              ['', 'Any'],
              ['on-site', 'On-site'],
              ['remote', 'Remote'],
              ['hybrid', 'Hybrid'],
            ])}
            value={jobFilterValues.workMode}
            wrap
          />
        </FilterGroup>

        <FilterGroup label="Location & experience">
          <AppInput
            onChangeText={(value) => setJobFilterValues((current) => ({ ...current, location: value }))}
            placeholder="City, state, or country"
            value={jobFilterValues.location}
          />
          <AppInput
            keyboardType="number-pad"
            onChangeText={(value) => setJobFilterValues((current) => ({ ...current, experienceMax: value }))}
            placeholder="Max experience required (years)"
            value={jobFilterValues.experienceMax}
          />
        </FilterGroup>

        <FilterGroup label="Salary range">
          <View style={styles.priceRange}>
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="number-pad"
              onChangeText={(value) => setJobFilterValues((current) => ({ ...current, minSalary: value }))}
              placeholder="Minimum"
              value={jobFilterValues.minSalary}
            />
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="number-pad"
              onChangeText={(value) => setJobFilterValues((current) => ({ ...current, maxSalary: value }))}
              placeholder="Maximum"
              value={jobFilterValues.maxSalary}
            />
          </View>
        </FilterGroup>

        <FilterGroup label="Skills & education">
          <AppInput
            onChangeText={(value) => setJobFilterValues((current) => ({ ...current, skills: value }))}
            placeholder="Skills, comma separated"
            value={jobFilterValues.skills}
          />
          <AppInput
            onChangeText={(value) => setJobFilterValues((current) => ({ ...current, education: value }))}
            placeholder="Education / qualification"
            value={jobFilterValues.education}
          />
        </FilterGroup>

        <FilterGroup label="Posted">
          <FilterChips
            onChange={(value) => applyJobValues({ ...jobFilterValues, postedWithin: value })}
            options={toOptions([
              ['', 'Any time'],
              ['24h', 'Last 24 hours'],
              ['7d', 'Last 7 days'],
              ['30d', 'Last 30 days'],
            ])}
            value={jobFilterValues.postedWithin}
            wrap
          />
        </FilterGroup>

        <FilterGroup label="Sort by">
          <FilterChips
            onChange={(value) => applyJobValues({ ...jobFilterValues, sort: value })}
            options={toOptions([
              ['newest', 'Newest'],
              ['salary_desc', 'Salary: high to low'],
              ['salary_asc', 'Salary: low to high'],
            ])}
            value={jobFilterValues.sort}
            wrap
          />
        </FilterGroup>
      </ExploreFilterPanel>
    );
  };

  const applyProjectValues = (next) => {
    setProjectFilterValues(next);
    setProjectFilters(filtersFromValues(next));
  };

  const clearProjectFilters = () => {
    const cleared = { ...projectFilterValues };
    Object.keys(cleared).forEach((key) => {
      cleared[key] = key === 'sort' ? 'newest' : '';
    });
    setProjectFilterValues(cleared);
    setProjectFilters({});
    setSubmittedSearch('');
    setSearchText('');
  };

  const renderProjectFilters = () => {
    const activeCount = Object.entries(projectFilterValues).filter(
      ([key, value]) => key !== 'sort' && value !== ''
    ).length;
    return (
      <ExploreFilterPanel
        activeCount={activeCount}
        onApply={() => {
          setProjectFilters(filtersFromValues(projectFilterValues));
          setFiltersOpen(false);
        }}
        onClear={clearProjectFilters}
        onToggle={() => setFiltersOpen((value) => !value)}
        open={filtersOpen}
      >
        {projectCategoryError ? <InlineAlert message={projectCategoryError} variant="error" /> : null}

        <FilterGroup label="Budget range">
          <View style={styles.priceRange}>
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="decimal-pad"
              onChangeText={(value) => setProjectFilterValues((current) => ({ ...current, minBudget: value }))}
              placeholder="Minimum"
              value={projectFilterValues.minBudget}
            />
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="decimal-pad"
              onChangeText={(value) => setProjectFilterValues((current) => ({ ...current, maxBudget: value }))}
              placeholder="Maximum"
              value={projectFilterValues.maxBudget}
            />
          </View>
        </FilterGroup>

        <FilterGroup label="Deadline & location">
          <DateField
            label="Project deadline by"
            onChange={(value) => setProjectFilterValues((current) => ({ ...current, deadline: value }))}
            value={projectFilterValues.deadline}
          />
          <AppInput
            onChangeText={(value) => setProjectFilterValues((current) => ({ ...current, location: value }))}
            placeholder="City or region"
            value={projectFilterValues.location}
          />
        </FilterGroup>

        <FilterGroup label="Work mode">
          <FilterChips
            onChange={(value) => applyProjectValues({ ...projectFilterValues, workMode: value })}
            options={toOptions([
              ['', 'Any'],
              ['remote', 'Remote'],
              ['on-site', 'On-site'],
              ['hybrid', 'Hybrid'],
            ])}
            value={projectFilterValues.workMode}
            wrap
          />
        </FilterGroup>

        <FilterGroup label="Skills">
          <AppInput
            onChangeText={(value) => setProjectFilterValues((current) => ({ ...current, skills: value }))}
            placeholder="Skills, comma separated"
            value={projectFilterValues.skills}
          />
        </FilterGroup>

        <FilterGroup label="Sort by">
          <FilterChips
            onChange={(value) => applyProjectValues({ ...projectFilterValues, sort: value })}
            options={toOptions([
              ['newest', 'Newest'],
              ['budget_asc', 'Lowest budget'],
              ['budget_desc', 'Highest budget'],
            ])}
            value={projectFilterValues.sort}
            wrap
          />
        </FilterGroup>
      </ExploreFilterPanel>
    );
  };

  const clearProfessionalFilters = () => {
    const cleared = {
      category: '',
      skill: '',
      location: '',
      minExperience: '',
      maxExperience: '',
      sort: 'newest',
    };
    setProfessionalFilterValues(cleared);
    setProfessionalFilters({});
    setSubmittedSearch('');
    setSearchText('');
  };

  const renderProfessionalFilters = () => {
    const activeCount = Object.entries(professionalFilterValues).filter(
      ([key, value]) => key !== 'sort' && value !== ''
    ).length;
    return (
      <ExploreFilterPanel
        activeCount={activeCount}
        onApply={() => {
          setProfessionalFilters(filtersFromValues(professionalFilterValues));
          setFiltersOpen(false);
        }}
        onClear={clearProfessionalFilters}
        onToggle={() => setFiltersOpen((value) => !value)}
        open={filtersOpen}
      >
        <FilterGroup label="Skill & location">
          <AppInput
            onChangeText={(value) => setProfessionalFilterValues((current) => ({ ...current, skill: value }))}
            placeholder="Skill, e.g. Figma"
            value={professionalFilterValues.skill}
          />
          <AppInput
            onChangeText={(value) => setProfessionalFilterValues((current) => ({ ...current, location: value }))}
            placeholder="City or region"
            value={professionalFilterValues.location}
          />
        </FilterGroup>

        <FilterGroup label="Experience range (years)">
          <View style={styles.priceRange}>
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="number-pad"
              onChangeText={(value) => setProfessionalFilterValues((current) => ({ ...current, minExperience: value }))}
              placeholder="Minimum"
              value={professionalFilterValues.minExperience}
            />
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="number-pad"
              onChangeText={(value) => setProfessionalFilterValues((current) => ({ ...current, maxExperience: value }))}
              placeholder="Maximum"
              value={professionalFilterValues.maxExperience}
            />
          </View>
        </FilterGroup>

        <FilterGroup label="Sort by">
          <FilterChips
            onChange={(value) => {
              const next = { ...professionalFilterValues, sort: value };
              setProfessionalFilterValues(next);
              setProfessionalFilters(filtersFromValues(next));
            }}
            options={toOptions([
              ['newest', 'Newest'],
              ['name_asc', 'Name A–Z'],
              ['experience_desc', 'Most experienced'],
            ])}
            value={professionalFilterValues.sort}
            wrap
          />
        </FilterGroup>
      </ExploreFilterPanel>
    );
  };

  const clearBusinessFilters = () => {
    const cleared = { category: '', location: '', sort: 'newest' };
    setBusinessFilterValues(cleared);
    setBusinessFilters({});
    setSubmittedSearch('');
    setSearchText('');
  };

  const renderBusinessFilters = () => {
    const activeCount = Object.entries(businessFilterValues).filter(
      ([key, value]) => key !== 'sort' && value !== ''
    ).length;
    return (
      <ExploreFilterPanel
        activeCount={activeCount}
        onApply={() => {
          setBusinessFilters(filtersFromValues(businessFilterValues));
          setFiltersOpen(false);
        }}
        onClear={clearBusinessFilters}
        onToggle={() => setFiltersOpen((value) => !value)}
        open={filtersOpen}
      >
        <FilterGroup label="Location">
          <AppInput
            onChangeText={(value) => setBusinessFilterValues((current) => ({ ...current, location: value }))}
            placeholder="City or region"
            value={businessFilterValues.location}
          />
        </FilterGroup>

        <FilterGroup label="Sort by">
          <FilterChips
            onChange={(value) => {
              const next = { ...businessFilterValues, sort: value };
              setBusinessFilterValues(next);
              setBusinessFilters(filtersFromValues(next));
            }}
            options={toOptions([
              ['newest', 'Newest'],
              ['name_asc', 'Name A–Z'],
            ])}
            value={businessFilterValues.sort}
            wrap
          />
        </FilterGroup>
      </ExploreFilterPanel>
    );
  };

  const clearProductFilters = () => {
    setSearchText('');
    setSubmittedSearch('');
    setProdCategoryId('');
    setProdSubcategoryId('');
    setProdBrand('');
    setProdSize('');
    setProdColor('');
    setProdAttributeFilters({});
    setProdCondition('');
    setProdInStockOnly(false);
    setProdSort('newest');
    setMinPriceInput('');
    setMaxPriceInput('');
    setMinPriceFilter('');
    setMaxPriceFilter('');
  };

  const renderProductFilters = () => {
    const facets = prodResult.facets || {};
    const filterableKeys = facets.filterableKeys || [];
    const attributes = (facets.attributes || []).filter(
      (attribute) => !['brand', 'size', 'color', 'condition'].includes(attribute.key) && attribute.values?.length
    );
    const activeCount = [
      submittedSearch,
      prodCategoryId,
      prodSubcategoryId,
      prodBrand,
      prodSize,
      prodColor,
      Object.keys(prodAttributeFilters).length ? 'attributes' : '',
      prodCondition,
      prodInStockOnly ? 'in-stock' : '',
      minPriceFilter,
      maxPriceFilter,
      prodSort !== 'newest' ? prodSort : '',
    ].filter(Boolean).length;

    return (
      <ExploreFilterPanel
        activeCount={activeCount}
        applyLabel="Apply price & search"
        onApply={() => {
          setSubmittedSearch(searchText.trim());
          setMinPriceFilter(minPriceInput.trim());
          setMaxPriceFilter(maxPriceInput.trim());
          setFiltersOpen(false);
        }}
        onClear={clearProductFilters}
        onToggle={() => setFiltersOpen((value) => !value)}
        open={filtersOpen}
      >
        <FilterGroup hint="Tap apply after typing" label="Price range">
          <View style={styles.priceRange}>
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="decimal-pad"
              onChangeText={setMinPriceInput}
              placeholder="Min price"
              value={minPriceInput}
            />
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="decimal-pad"
              onChangeText={setMaxPriceInput}
              placeholder="Max price"
              value={maxPriceInput}
            />
          </View>
        </FilterGroup>

        <FilterGroup label="Availability">
          <View style={styles.filterRow}>
            <FilterChoice
              icon="check"
              label="In stock only"
              onPress={() => setProdInStockOnly((value) => !value)}
              selected={prodInStockOnly}
            />
          </View>
        </FilterGroup>

        <FilterGroup label="Sort by">
          <FilterChips
            onChange={setProdSort}
            options={toOptions([
              ['newest', 'Newest'],
              ['price_asc', 'Price: low to high'],
              ['price_desc', 'Price: high to low'],
              ['discount', 'Best discount'],
            ])}
            value={prodSort}
            wrap
          />
        </FilterGroup>

        {facets.brands?.length ? (
          <FilterGroup label="Brand">
            <FilterChips
              onChange={setProdBrand}
              options={[
                { value: '', label: 'All brands' },
                ...facets.brands.map((brandName) => ({ value: brandName, label: brandName })),
              ]}
              value={prodBrand}
            />
          </FilterGroup>
        ) : null}

        {filterableKeys.includes('size') && facets.sizes?.length ? (
          <FilterGroup label="Size">
            <FilterChips
              onChange={setProdSize}
              options={[
                { value: '', label: 'Any size' },
                ...facets.sizes.map((size) => ({ value: size, label: size })),
              ]}
              value={prodSize}
            />
          </FilterGroup>
        ) : null}

        {filterableKeys.includes('color') && facets.colors?.length ? (
          <FilterGroup label="Colour">
            <FilterChips
              onChange={setProdColor}
              options={[
                { value: '', label: 'Any colour' },
                ...facets.colors.map((clr) => ({ value: clr, label: clr })),
              ]}
              value={prodColor}
            />
          </FilterGroup>
        ) : null}

        {attributes.map((attribute) => (
          <FilterGroup key={`attribute-filter-${attribute.key}`} label={attribute.label}>
            <FilterChips
              onChange={(value) => setProdAttributeFilters((current) => {
                const next = { ...current };
                if (!value) delete next[attribute.key];
                else next[attribute.key] = value;
                return next;
              })}
              options={[
                { value: '', label: 'Any' },
                ...attribute.values.map((value) => ({ value, label: String(value) })),
              ]}
              value={prodAttributeFilters[attribute.key] ?? ''}
            />
          </FilterGroup>
        ))}

        {facets.conditions?.length ? (
          <FilterGroup label="Condition">
            <FilterChips
              onChange={setProdCondition}
              options={[
                { value: '', label: 'Any condition' },
                ...facets.conditions.map((cond) => ({
                  value: cond,
                  label: cond.replace(/_/g, ' '),
                })),
              ]}
              value={prodCondition}
            />
          </FilterGroup>
        ) : null}
      </ExploreFilterPanel>
    );
  };

  const clearServiceFilters = () => {
    setSearchText('');
    setSubmittedSearch('');
    setActiveCategoryId('');
    setActiveSubcategoryId('');
    setLocationFilter('');
    setLocationInput('');
    setMinPriceInput('');
    setMaxPriceInput('');
    setMinPriceFilter('');
    setMaxPriceFilter('');
    setPricingFilter('');
    setDeliveryFilter('');
    setProviderRoleFilter('');
    setAvailableDayFilter('');
    setMinRatingFilter('');
    setVerifiedOnly(false);
    setSort('newest');
  };

  const renderServiceFilters = () => {
    const activeCount = [
      submittedSearch,
      activeCategoryId,
      activeSubcategoryId,
      locationFilter,
      minPriceFilter,
      maxPriceFilter,
      pricingFilter,
      deliveryFilter,
      providerRoleFilter,
      availableDayFilter,
      minRatingFilter,
      verifiedOnly ? 'verified' : '',
      sort !== 'newest' ? sort : '',
    ].filter(Boolean).length;

    return (
      <ExploreFilterPanel
        activeCount={activeCount}
        onApply={() => {
          setSubmittedSearch(searchText.trim());
          setLocationFilter(locationInput.trim());
          setMinPriceFilter(minPriceInput.trim());
          setMaxPriceFilter(maxPriceInput.trim());
          setFiltersOpen(false);
        }}
        onClear={clearServiceFilters}
        onToggle={() => setFiltersOpen((value) => !value)}
        open={filtersOpen}
      >
        <FilterGroup hint="Tap apply after typing" label="Service area">
          <AppInput
            onChangeText={setLocationInput}
            placeholder="City, state, or area"
            value={locationInput}
          />
        </FilterGroup>

        <FilterGroup label="Price range">
          <View style={styles.priceRange}>
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="decimal-pad"
              onChangeText={setMinPriceInput}
              placeholder="Minimum"
              value={minPriceInput}
            />
            <AppInput
              containerStyle={styles.flexInput}
              keyboardType="decimal-pad"
              onChangeText={setMaxPriceInput}
              placeholder="Maximum"
              value={maxPriceInput}
            />
          </View>
        </FilterGroup>

        <FilterGroup label="Pricing">
          <FilterChips
            onChange={setPricingFilter}
            options={toOptions([
              ['', 'Any'],
              ['fixed', 'Fixed'],
              ['hourly', 'Hourly'],
              ['per_visit', 'Per visit'],
              ['quote_required', 'Quote required'],
              ['negotiable', 'Negotiable'],
            ])}
            value={pricingFilter}
            wrap
          />
        </FilterGroup>

        <FilterGroup label="Provider">
          <FilterChips
            onChange={setProviderRoleFilter}
            options={toOptions([
              ['', 'All providers'],
              ['professional', 'Individual'],
              ['business', 'Business'],
            ])}
            value={providerRoleFilter}
            wrap
          />
        </FilterGroup>

        <FilterGroup label="Available day">
          <FilterChips
            onChange={setAvailableDayFilter}
            options={toOptions([
              ['', 'Any day'],
              ['1', 'Mon'],
              ['2', 'Tue'],
              ['3', 'Wed'],
              ['4', 'Thu'],
              ['5', 'Fri'],
              ['6', 'Sat'],
              ['0', 'Sun'],
            ])}
            value={availableDayFilter}
          />
        </FilterGroup>

        <FilterGroup label="Rating & trust">
          <FilterChips
            onChange={setMinRatingFilter}
            options={toOptions([
              ['', 'Any rating'],
              ['4', '4★ & up'],
              ['3', '3★ & up'],
            ])}
            value={minRatingFilter}
            wrap
          />
          <View style={styles.filterRow}>
            <FilterChoice
              icon="shield-check-outline"
              label="Verified only"
              onPress={() => setVerifiedOnly((value) => !value)}
              selected={verifiedOnly}
            />
          </View>
        </FilterGroup>

        <FilterGroup label="Service format">
          <FilterChips
            onChange={setDeliveryFilter}
            options={toOptions([
              ['', 'Any'],
              ['customer_location', 'At your location'],
              ['provider_location', 'At provider'],
              ['online', 'Online'],
              ['remote', 'Remote'],
              ['hybrid', 'Hybrid'],
            ])}
            value={deliveryFilter}
            wrap
          />
        </FilterGroup>

        <FilterGroup label="Sort by">
          <FilterChips
            onChange={setSort}
            options={toOptions([
              ['newest', 'Recently added'],
              ['price_asc', 'Price: low to high'],
              ['price_desc', 'Price: high to low'],
              ['rating_desc', 'Highest rated'],
            ])}
            value={sort}
            wrap
          />
        </FilterGroup>
      </ExploreFilterPanel>
    );
  };

  const renderPopularServices = () => (
    <ScrollView
      contentContainerStyle={styles.homeRail}
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      {liveServices.slice(0, 6).map((service) => (
        <HomeListingCard
          key={service.id}
          onPress={() => router.push(`/service/${service.id}`)}
          service={service}
        />
      ))}
    </ScrollView>
  );

  const homeCategoriesFor = (sectionKey) => {
    if (sectionKey === 'services') return categories;
    if (sectionKey === 'products') return productTree;
    if (sectionKey === 'professionals') return professionalCategories;
    if (sectionKey === 'jobs') return jobCategories;
    if (sectionKey === 'projects') return projectCategories;
    if (sectionKey === 'businesses') return businessCategories;
    return [];
  };

  const renderHomeAreaSections = () =>
    homeAreaSections.map((section) => {
      const area = homeAreas[section.key] || emptyHomeArea;
      return (
        <DashboardSection
          key={`home-area-${section.key}`}
          actionLabel="Explore"
          onAction={() => {
            setActiveSection(section.key);
            setActiveTab('explore');
          }}
          subtitle={section.subtitle}
          title={section.title}
        >
          {area.loading && !area.items.length ? (
            <LoadingState message={section.loadingMessage} />
          ) : null}
          {area.error ? <InlineAlert message={area.error} variant="error" /> : null}
          {!area.loading && !area.error && !area.items.length ? (
            <DashboardModuleCard
              actionLabel={`Explore ${section.title}`}
              icon={section.icon}
              onAction={() => {
                setActiveSection(section.key);
                setActiveTab('explore');
              }}
              subtitle={section.emptySubtitle}
              title={section.emptyTitle}
            />
          ) : null}
          {area.items.length ? (
            <ScrollView
              contentContainerStyle={styles.areaRail}
              horizontal
              showsHorizontalScrollIndicator={false}
            >
              {area.items.slice(0, 8).map((item) => (
                <AreaListingCard
                  key={`${section.key}-${item.id}`}
                  item={item}
                  onPress={() => router.push(section.buildPath(item))}
                  type={section.itemType}
                />
              ))}
            </ScrollView>
          ) : null}
        </DashboardSection>
      );
    });

  const openServices = () => {
    setActiveSection('services');
    setActiveTab('explore');
  };

  const renderEditorialHero = () => (
    <View style={styles.heroWrap}>
      <DashboardImageBackdrop
        imageStyle={styles.heroImageRadius}
        source={dashboardAssets.customer}
        style={[styles.heroImage, styles.heroImageRadius]}
      >
        <LinearGradient
          colors={['rgba(7, 42, 32, 0.94)', 'rgba(11, 59, 46, 0.78)', 'rgba(20, 82, 63, 0.4)']}
          end={{ x: 1, y: 1 }}
          start={{ x: 0, y: 0 }}
          style={styles.heroGradient}
        >
          <View pointerEvents="none" style={styles.heroOrbLarge} />
          <View pointerEvents="none" style={styles.heroOrbSmall} />
          <View style={styles.heroBadge}>
            <View style={styles.heroBadgeDot} />
            <AppText color={colors.inverse} variant="overline">
              KonnectX Marketplace
            </AppText>
          </View>
          <View style={styles.heroBottom}>
            <AppText color={colors.inverse} style={styles.heroTitle}>
              Everything you need, in one place
            </AppText>
            <AppText
              color="rgba(255, 255, 255, 0.86)"
              style={styles.heroSub}
              variant="body"
            >
              Book trusted services, shop local products, hire experts and find
              your next opportunity.
            </AppText>
            <View style={styles.heroCtaRow}>
              <AppButton
                onPress={openServices}
                size="sm"
                title="Explore services"
                variant="primary"
              />
            </View>
          </View>
        </LinearGradient>
      </DashboardImageBackdrop>
    </View>
  );

  const renderHome = () => (
    <View style={styles.stack}>
      <DashboardGreeting
        asset={profile.profilePhoto}
        location={location}
        name={profileName}
        onAvatarPress={() => setActiveTab('profile')}
        subtitle="Welcome back"
      />
      {renderSearch()}
      {renderEditorialHero()}

      <DashboardSection
        actionLabel="See all"
        onAction={() => setActiveTab('explore')}
        subtitle="Explore every marketplace area"
        title="Discover"
      >
        <View style={styles.discoveryGrid}>
          {discoverySections.map((sec) => (
            <AppPressable
              key={`discover-${sec.key}`}
              accessibilityLabel={sec.label}
              accessibilityRole="button"
              onPress={() => {
                setActiveSection(sec.key);
                setActiveTab('explore');
              }}
              scaleTo={0.96}
              style={styles.discoveryTile}
            >
              <View style={styles.discoveryIconWrap}>
                <Image
                  accessibilityIgnoresInvertColors
                  fadeDuration={0}
                  resizeMode="contain"
                  source={discoveryIconFor(sec.key)}
                  style={styles.discoveryIcon}
                />
              </View>
              <AppText
                color={colors.text}
                numberOfLines={1}
                style={styles.discoveryLabel}
                variant="caption"
              >
                {sec.label}
              </AppText>
            </AppPressable>
          ))}
        </View>
      </DashboardSection>

      <DashboardSection
        actionLabel="Explore"
        onAction={() => setActiveTab('explore')}
        subtitle="Newly published by service providers"
        title="Available Services"
      >
        {servicesLoading ? <LoadingState message="Loading services..." /> : null}
        {servicesError ? <InlineAlert message={servicesError} variant="error" /> : null}
        {!servicesLoading && !servicesError && !liveServices.length ? (
          <DashboardModuleCard
            actionLabel="Explore categories"
            icon="briefcase-search-outline"
            onAction={() => setActiveTab('explore')}
            subtitle="Published service listings will appear here."
            title="No services available yet"
          />
        ) : null}
        {liveServices.length ? renderPopularServices() : null}
      </DashboardSection>

      {renderHomeAreaSections()}
    </View>
  );

  const exploreCategoryMeta = {
    services: {
      title: 'Service Categories',
      subtitle: 'Browse services by specialty',
      selectedKey: activeCategoryId,
      getKey: (category) => category.id,
      onSelect: selectServiceCategory,
      groupLabel: 'Refine service',
      getSubcategories: () => activeCategory?.subcategories,
      getSubcategoryLabel: () => activeCategory?.name,
      subcategoryValue: activeSubcategoryId,
      onSubcategoryChange: setActiveSubcategoryId,
    },
    products: {
      title: 'Shopping Categories',
      subtitle: 'Browse products by department',
      selectedKey: prodCategoryId,
      getKey: (category) => category.id,
      onSelect: selectProductCategory,
    },
    professionals: {
      title: 'Professional Categories',
      subtitle: 'Find experts by their specialty',
      selectedKey: professionalFilters.category || '',
      getKey: (category) => category.name,
      onSelect: selectProfessionalCategory,
    },
    jobs: {
      title: 'Job Categories',
      subtitle: 'Explore openings by industry',
      selectedKey: jobFilterValues.categoryId,
      getKey: (category) => category.id,
      onSelect: selectJobCategory,
    },
    projects: {
      title: 'Project Categories',
      subtitle: 'Find project briefs by type of work',
      selectedKey: projectFilterValues.categoryId,
      getKey: (category) => category.id,
      onSelect: selectProjectCategory,
    },
    businesses: {
      title: 'Business Categories',
      subtitle: 'Discover shops and agencies by category',
      selectedKey: businessFilters.category || '',
      getKey: (category) => category.name,
      onSelect: selectBusinessCategory,
    },
  }[activeSection];

  const renderExplore = () => (
    <View style={styles.stack}>
      {renderSearch()}
      <ExploreAreaSwitcher
        onChange={setActiveSection}
        sections={exploreSections}
        value={activeSection}
      />
      {exploreCategoryMeta ? (
        <ExploreCategoryGrid
          key={`explore-category-grid-${activeSection}`}
          categories={homeCategoriesFor(activeSection)}
          error={activeSection === 'services' ? categoryError : areaCategoryError}
          getKey={exploreCategoryMeta.getKey}
          loading={activeSection === 'services' ? categoriesLoading : areaCategoriesLoading}
          onClear={() => exploreCategoryMeta.onSelect(null)}
          onSelect={exploreCategoryMeta.onSelect}
          selectedKey={exploreCategoryMeta.selectedKey}
          subtitle={exploreCategoryMeta.subtitle}
          title={exploreCategoryMeta.title}
        />
      ) : null}
      {activeSection === 'products' ? (
        <View style={styles.stack}>
          {(() => {
            const activeProdCat = productTree.find((c) => c.id === prodCategoryId);
            return renderSubcategoryRail(
              activeProdCat?.name,
              activeProdCat?.children,
              prodSubcategoryId,
              setProdSubcategoryId
            );
          })()}
          {renderProductFilters()}

          <DashboardSection
            subtitle="Published products from local & partner shops"
            title="Shopping & Products"
          >
            {prodResult.loading ? <LoadingState message="Loading products..." /> : null}
            {prodResult.error ? <InlineAlert message={prodResult.error} variant="error" /> : null}
            {!prodResult.loading && !prodResult.error && !prodResult.items.length ? (
              <DashboardModuleCard
                actionLabel="Clear product filters"
                icon="shopping-search-outline"
                onAction={clearProductFilters}
                subtitle="Try clearing filters or switching category."
                title="No products match these filters"
              />
            ) : null}
            {!prodResult.loading && prodResult.items.length ? (
              <View style={styles.productGrid}>
                {prodResult.items.map((prod) => (
                  <View key={prod.id} style={{ width: productCardWidth }}>
                    <ProductCard
                      compact
                      onPress={() => router.push(`/product/${prod.id}`)}
                      product={prod}
                    />
                  </View>
                ))}
              </View>
            ) : null}
            {prodResult.pagination?.hasMore ? (
              <AppButton
                loading={prodResult.loadingMore}
                onPress={loadMoreProducts}
                title="Load more products"
                variant="secondary"
              />
            ) : null}
          </DashboardSection>
        </View>
      ) : activeSection !== 'services' ? (
        <View style={styles.stack}>
          {activeSection === 'jobs'
            ? renderSubcategoryRail(
              activeJobCategory?.name,
              activeJobCategory?.children,
              jobFilterValues.subcategoryId,
              (value) => applyJobValues({ ...jobFilterValues, subcategoryId: value })
            )
            : null}
          {activeSection === 'projects'
            ? renderSubcategoryRail(
              activeProjectCategory?.name,
              activeProjectCategory?.children,
              projectFilterValues.subcategoryId,
              (value) => applyProjectValues({ ...projectFilterValues, subcategoryId: value })
            )
            : null}
          {activeSection === 'professionals' ? renderProfessionalFilters() : null}
          {activeSection === 'businesses' ? renderBusinessFilters() : null}
          {activeSection === 'jobs' ? renderJobFilters() : null}
          {activeSection === 'projects' ? renderProjectFilters() : null}
          <DashboardSection
            subtitle={{
              professionals: 'Verified experts ready to take on your work',
              jobs: 'Open roles from employers near you',
              projects: 'Project briefs with open budgets',
              businesses: 'Local shops, stores and agencies',
            }[activeSection] || 'Published marketplace listings'}
            title={{
              professionals: 'Professionals & Freelancers',
              jobs: 'Jobs & Employment',
              projects: 'Freelance Projects',
              businesses: 'Businesses & Shops',
            }[activeSection] || 'Marketplace'}
          >
            {discoveryResult.loading ? <LoadingState message="Loading listings..." /> : null}
            {discoveryResult.error ? <InlineAlert message={discoveryResult.error} variant="error" /> : null}
            {!discoveryResult.loading && !discoveryResult.error && !discoveryResult.items.length ? (
              <DashboardModuleCard
                icon="store-search-outline"
                subtitle="No published listings match this section yet."
                title="Nothing available yet"
              />
            ) : null}
            {!discoveryResult.loading && discoveryResult.items.map((item) => {
              const type = activeSection === 'professionals' ? 'professional'
                : activeSection === 'jobs' ? 'job'
                  : activeSection === 'projects' ? 'project' : 'business';
              const listingId = item.listingId || item.id;
              if (type === 'job' || type === 'project') {
                return (
                  <OpportunityCard
                    item={item}
                    key={item.id}
                    onPress={() => router.push(type === 'job' ? `/job/${item.id}` : `/project/${item.id}`)}
                    type={type}
                  />
                );
              }
              return (
                <MarketplaceListingCard
                  item={item}
                  key={item.id}
                  onPress={() => router.push(`/listing/${listingId}`)}
                  type={type}
                />
              );
            })}
            {['professionals', 'businesses'].includes(activeSection) && discoveryResult.pagination?.hasMore ? (
              <AppButton
                loading={discoveryResult.loadingMore}
                onPress={loadMorePeopleOrBusinesses}
                title={`Load more ${activeSection}`}
                variant="secondary"
              />
            ) : null}
            {activeSection === 'jobs' && discoveryResult.pagination?.hasMore ? (
              <AppButton
                loading={discoveryResult.loadingMore}
                onPress={loadMoreJobs}
                title="Load more jobs"
                variant="secondary"
              />
            ) : null}
            {activeSection === 'projects' && discoveryResult.pagination?.hasMore ? (
              <AppButton
                loading={discoveryResult.loadingMore}
                onPress={loadMoreProjects}
                title="Load more projects"
                variant="secondary"
              />
            ) : null}
          </DashboardSection>

          {activeSection === 'jobs' && session?.token ? (
            <DashboardSection subtitle="Your submitted applications" title="My Applications">
              {myApplicationsLoading ? <LoadingState message="Loading your applications..." /> : null}
              {myApplicationsError ? <InlineAlert message={myApplicationsError} variant="error" /> : null}
              {!myApplicationsLoading && !myApplicationsError && !myApplications.length ? (
                <DashboardModuleCard
                  icon="file-document-outline"
                  subtitle="Applications you submit to published jobs will appear here."
                  title="No applications yet"
                />
              ) : null}
              {myApplications.map((application) => (
                <View key={application.id} style={styles.jobCard}>
                  <View style={styles.jobApplicationHeader}>
                    <View style={styles.jobApplicationCopy}>
                      <AppText variant="label" color={colors.text}>{application.jobTitle}</AppText>
                      <AppText variant="caption" color={colors.muted}>
                        {[application.employerName, application.jobLocation, application.workMode].filter(Boolean).join(' · ')}
                      </AppText>
                    </View>
                    <Badge label={application.status} variant="info" />
                  </View>
                  <View style={styles.listingActions}>
                    <AppButton
                      onPress={() => router.push(`/job/${application.jobId}`)}
                      size="sm"
                      title="View Job"
                      variant="outline"
                    />
                    <MessageInteractionButton contextType="application" contextId={application.id} />
                  </View>
                </View>
              ))}
            </DashboardSection>
          ) : null}
        </View>
      ) : (
        <>
          {renderSubcategoryRail(
            activeCategory?.name,
            activeCategory?.subcategories,
            activeSubcategoryId,
            setActiveSubcategoryId
          )}
          {renderServiceFilters()}
          {servicesError ? <InlineAlert message={servicesError} variant="error" /> : null}
          {servicesLoading ? <LoadingState message="Finding available services..." /> : null}
          {!servicesLoading && liveServices.length ? (
            <DashboardSection subtitle="Published service listings" title="Available Services">
              <View style={styles.stack}>
                {liveServices.map((svc) => (
                  <ServiceListingCard
                    compact
                    key={svc.id}
                    onPress={() => router.push(`/service/${svc.id}`)}
                    service={svc}
                  />
                ))}
              </View>
            </DashboardSection>
          ) : null}
          {!servicesLoading && !liveServices.length ? (
            <DashboardModuleCard
              actionLabel="Clear filters"
              icon="briefcase-search-outline"
              onAction={clearServiceFilters}
              subtitle="Try a different search or category. Service listings appear here after a provider publishes them."
              title={submittedSearch ? `No services for "${submittedSearch}"` : 'No services match these filters'}
            />
          ) : null}
          {pagination?.hasMore ? (
            <AppButton
              title="Load more services"
              loading={loadingMore}
              onPress={loadMoreServices}
              variant="secondary"
            />
          ) : null}
        </>
      )}
    </View>
  );

  const renderBookings = () => (
    <View style={styles.stack}>
      <DashboardSection subtitle="Requested, upcoming, and past appointments" title="Your Bookings">
        <DashboardModuleCard
          actionLabel="View bookings"
          icon="calendar-check-outline"
          onAction={() => router.push('/service-bookings?view=customer')}
          singleLineTitle
          subtitle="Track provider confirmation, appointment times, and changes to your service bookings."
          title="Manage service bookings"
        />
      </DashboardSection>
      <DashboardSection subtitle="Product purchases and order status" title="Shopping Orders">
        <DashboardModuleCard
          actionLabel="View orders"
          icon="package-variant-closed"
          onAction={() => router.push('/orders')}
          singleLineTitle
          subtitle="Review order items, seller updates, and payment status."
          title="Your product orders"
        />
      </DashboardSection>
      <AppButton
        icon="cart-outline"
        onPress={() => router.push('/cart')}
        title="Open shopping cart"
        variant="outline"
      />
      <AppButton
        onPress={() => router.push('/marketplace-enquiries?view=sent')}
        title="Review sent enquiries"
        variant="outline"
      />
    </View>
  );

  const renderFavorites = () => {
    const groups = favorites.reduce((result, item) => {
      const key = item.type;
      if (!result[key]) result[key] = [];
      result[key].push(item);
      return result;
    }, {});

    return (
      <View style={styles.stack}>
        <DashboardSection subtitle="Items you saved across the marketplace" title="Saved">
          {favoriteError ? <InlineAlert message={favoriteError} variant="error" /> : null}
          {Object.entries(groups).map(([type, items]) => (
            <View key={type} style={styles.favoriteGroup}>
              <AppText variant="subtitle" color={colors.text}>
                {favoriteLabels[type] || type}
              </AppText>
              {items.map((item) => (
                <View key={`${item.type}-${item.id}`} style={styles.savedRow}>
                  <AppPressable
                    accessibilityRole="button"
                    disabled={!item.isAvailable}
                    onPress={() => openFavorite(item)}
                    style={styles.savedCopy}
                  >
                    <AppText variant="label" color={colors.text} numberOfLines={1}>
                      {item.title || 'Saved item'}
                    </AppText>
                    <View style={styles.savedMetaRow}>
                      <View style={styles.savedTypePill}>
                        <AppText color={colors.primary} variant="micro">
                          {favoriteTypeLabels[item.type] || 'Listing'}
                        </AppText>
                      </View>
                      <AppText variant="caption" color={item.isAvailable ? colors.muted : colors.warning}>
                        {item.isAvailable ? 'Available' : 'Currently unavailable'}
                      </AppText>
                    </View>
                  </AppPressable>
                  <AppButton
                    onPress={() => toggleFavorite(item.type, item.id)}
                    size="sm"
                    title="Remove"
                    variant="outline"
                  />
                </View>
              ))}
            </View>
          ))}
          {!favorites.length ? (
            <DashboardModuleCard
              actionLabel="Explore marketplace"
              icon="heart-outline"
              onAction={() => setActiveTab('explore')}
              subtitle="Save services, products, professionals, jobs, projects, and businesses."
              title="No saved items yet"
            />
          ) : null}
          {favoritePagination?.hasMore ? (
            <AppButton
              loading={favoritesLoadingMore}
              onPress={loadMoreFavorites}
              title="Load more saved items"
              variant="outline"
            />
          ) : null}
        </DashboardSection>
      </View>
    );
  };

  const renderProfile = () => (
    <View style={styles.stack}>
      <DashboardProfileCard
        asset={profile.profilePhoto}
        badge="Customer"
        name={profileName}
        onEdit={editProfile}
        subtitle={location || user.email}
      />
      <DashboardProfileStatus
        completion={profileCompletion}
        onEdit={editProfile}
        verificationStatus={verificationStatus}
      />
      <DashboardSection title="Account Details">
        <View style={styles.detailsCard}>
          <DashboardDetail label="Full Name" value={profile.fullName || user.name} />
          <DashboardDetail label="City" value={profile.city} />
          <DashboardDetail label="State" value={profile.state} />
          <DashboardDetail label="Email" value={user.email} />
          <DashboardDetail label="Phone" value={user.phone} />
        </View>
      </DashboardSection>
      <DashboardAccountTypeSwitcher currentRole="customer" />
    </View>
  );

  const tabContent = {
    home: renderHome,
    explore: renderExplore,
    bookings: renderBookings,
    favorites: renderFavorites,
    profile: renderProfile,
  };

  return (
    <DashboardLayout
      activeTab={activeTab}
      error={error}
      onRefresh={refreshMarketplace}
      onTabChange={setActiveTab}
      refreshing={refreshing}
      roleTitle="Customer"
      tabs={tabs}
    >
      {(tabContent[activeTab] || renderHome)()}

    </DashboardLayout>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.lg,
  },
  productGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  discoveryCard: {
    gap: spacing.sm,
  },
  jobFilters: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  flexInput: {
    flex: 1,
  },
  jobFilterActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  jobCard: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  jobApplicationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  jobApplicationCopy: {
    flex: 1,
    gap: 2,
  },
  productImage: {
    width: '100%',
    height: 180,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceMuted,
  },
  listingActions: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  favoriteGroup: {
    gap: spacing.sm,
  },
  savedCopy: {
    flex: 1,
    gap: spacing.xxs,
  },
  savedMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  savedTypePill: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
  },
  heroWrap: {
    borderRadius: radii.xxl,
    overflow: 'hidden',
    ...shadows.card,
  },
  heroImage: {
    width: '100%',
    height: 224,
    justifyContent: 'space-between',
  },
  heroImageRadius: {
    borderRadius: radii.xxl,
  },
  heroGradient: {
    flex: 1,
    padding: spacing.lg,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  heroOrbLarge: {
    position: 'absolute',
    top: -70,
    right: -56,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(143, 227, 190, 0.14)',
  },
  heroOrbSmall: {
    position: 'absolute',
    top: 36,
    right: 56,
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: 'rgba(143, 227, 190, 0.34)',
  },
  heroBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radii.full,
  },
  heroBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: '#8FE3BE',
  },
  heroBottom: {
    gap: spacing.xs,
  },
  heroTitle: {
    fontSize: 27,
    lineHeight: 32,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  heroSub: {
    maxWidth: '86%',
    lineHeight: 20,
  },
  heroCtaRow: {
    marginTop: spacing.sm,
    alignSelf: 'flex-start',
  },
  discoveryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  discoveryTile: {
    width: '31%',
    flexGrow: 1,
    alignItems: 'center',
    gap: spacing.xs + 2,
    paddingTop: spacing.sm + 4,
    paddingBottom: spacing.md,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  discoveryIconWrap: {
    width: 54,
    height: 54,
    borderRadius: radii.md,
    backgroundColor: '#F2F6F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  discoveryIcon: {
    width: 40,
    height: 40,
  },
  discoveryLabel: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  homeRail: {
    gap: spacing.sm,
    paddingRight: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  areaRail: {
    gap: spacing.sm + 2,
    paddingRight: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  filterRail: {
    gap: spacing.xs,
    paddingVertical: spacing.xxs,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  priceRange: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  filterChip: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  popularImage: {
    width: '100%',
    height: 136,
  },
  popularBody: {
    padding: spacing.md,
    gap: 4,
  },
  popularMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  detailsCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
});
