import React, {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

const RouterContext = createContext(null);
const OutletContext = createContext(null);
const ParamsContext = createContext({});

function currentLocation() {
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
    hash: window.location.hash || '',
  };
}

function normalizePath(to) {
  if (typeof to !== 'string') return '/';
  try {
    return new URL(to, window.location.origin).pathname;
  } catch {
    return to.startsWith('/') ? to : '/' + to;
  }
}

function sameRoute(current, target) {
  if (target === '/') return current === '/';
  return current === target || current.startsWith(target + '/');
}

function renderWithOutlet(element, outlet, params) {
  return (
    <ParamsContext.Provider value={params || {}}>
      <OutletContext.Provider value={outlet}>{element}</OutletContext.Provider>
    </ParamsContext.Provider>
  );
}

function routeChildren(node) {
  return Children.toArray(node).filter(isValidElement);
}

function pathMatch(pattern, pathname) {
  if (!pattern) return { matched: true, params: {} };
  if (pattern === '*') return { matched: true, params: { '*': pathname.replace(/^\//, '') } };

  const base = pattern.endsWith('/*') ? pattern.slice(0, -2) : pattern;
  const wantsSplat = pattern.endsWith('/*');

  if (wantsSplat) {
    if (pathname === base) return { matched: true, params: { '*': '' } };
    if (pathname.startsWith(base + '/')) {
      return { matched: true, params: { '*': pathname.slice(base.length + 1) } };
    }
    return { matched: false, params: {} };
  }

  return { matched: pathname === base, params: {} };
}

function matchRoutes(children, pathname) {
  for (const child of routeChildren(children)) {
    const { path, element, children: nested } = child.props;

    if (path === undefined) {
      const outlet = matchRoutes(nested, pathname);
      if (outlet) return renderWithOutlet(element || <Outlet />, outlet, {});
      continue;
    }

    const match = pathMatch(path, pathname);
    if (!match.matched) continue;

    const outlet = nested ? matchRoutes(nested, pathname) : null;
    return renderWithOutlet(element || outlet, outlet, match.params);
  }

  return null;
}

export function BrowserRouter({ children }) {
  const [location, setLocation] = useState(currentLocation);

  useEffect(() => {
    const onPopState = () => setLocation(currentLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to, options = {}) => {
    const href = typeof to === 'number' ? to : String(to || '/');
    if (typeof to === 'number') {
      window.history.go(to);
      return;
    }
    if (options.replace) window.history.replaceState(null, '', href);
    else window.history.pushState(null, '', href);
    setLocation(currentLocation());
  }, []);

  const value = useMemo(() => ({ location, navigate }), [location, navigate]);

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function Routes({ children }) {
  const { location } = useLocationContext();
  return matchRoutes(children, location.pathname);
}

export function Route() {
  return null;
}

export function Outlet() {
  return useContext(OutletContext);
}

export function Navigate({ to, replace = false }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(to, { replace });
  }, [navigate, replace, to]);
  return null;
}

export function useLocation() {
  return useLocationContext().location;
}

export function useNavigate() {
  return useLocationContext().navigate;
}

export function useParams() {
  return useContext(ParamsContext);
}

export function Link({ to, replace = false, onClick, children, ...props }) {
  const navigate = useNavigate();
  const href = String(to || '/');

  function handleClick(event) {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey ||
      props.target
    ) {
      return;
    }
    event.preventDefault();
    navigate(href, { replace });
  }

  return (
    <a {...props} href={href} onClick={handleClick}>
      {children}
    </a>
  );
}

export function NavLink({ className, children, to, ...props }) {
  const { pathname } = useLocation();
  const isActive = sameRoute(pathname, normalizePath(to));
  const resolvedClassName =
    typeof className === 'function' ? className({ isActive }) : className;

  return (
    <Link {...props} to={to} className={resolvedClassName}>
      {typeof children === 'function' ? children({ isActive }) : children}
    </Link>
  );
}

function useLocationContext() {
  const context = useContext(RouterContext);
  if (!context) throw new Error('Router hooks must be used inside <BrowserRouter>.');
  return context;
}
