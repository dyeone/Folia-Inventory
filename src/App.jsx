import { useState, useEffect, useMemo, useRef, useContext, useCallback, useDeferredValue, lazy, Suspense } from 'react';
import {
  Plus, Upload, Trash2, TrendingUp, Archive, Calendar, CalendarDays, Leaf,
  Layers, Users, LogOut, Shield, User, Key, Check, Printer, Package, PackageOpen, LineChart, Truck, ShoppingCart,
  MoreHorizontal, X as XIcon, RotateCcw, Globe, Film, Award, Clock, Sprout, Store,
} from 'lucide-react';
import { api, setAuthUserId, setAuthBrandId } from './api.js';
import { AuthContext } from './AuthContext.js';
import { userBrands, resolveActiveBrand, brandLogo, brandName } from './brands.js';
import { rolesOf, primaryRole, rolesLabel } from './roles.js';
import { newTaskId } from './tasks/taskHelpers.js';

// Eager imports: auth screen, the always-rendered chrome, and the default
// (Dashboard) tab. Everything else is code-split via React.lazy below so a
// fresh phone load doesn't have to download xlsx / jspdf / live-bridge code
// before the dashboard can paint.
import { AuthScreen } from './auth/AuthScreen.jsx';
import { DEFAULT_ITEM_TYPE } from './constants.js';
import { Dashboard } from './dashboard/Dashboard.jsx';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';
import { exportPalmstreetCsv, exportAvailableToPalmstreet } from './sales/palmstreetExport.js';
// Eager too: the #follower-board hash route renders before any Suspense
// boundary exists, and the audience board is tiny.
import { FollowerBoard } from './sales/FollowerBoard.jsx';
import { ShowBoard } from './sales/ShowBoard.jsx';

// All named exports — wrap in `.then(m => ({ default: m.X }))` so React.lazy
// (which expects a default export) gets a usable module.
const lazyNamed = (loader, name) => lazy(() => loader().then(m => ({ default: m[name] })));

const InventoryView = lazyNamed(() => import('./inventory/InventoryView.jsx'), 'InventoryView');
const SalesView = lazyNamed(() => import('./sales/SalesView.jsx'), 'SalesView');
const PackingView = lazyNamed(() => import('./packing/PackingView.jsx'), 'PackingView');
const FinancialView = lazyNamed(() => import('./financial/FinancialView.jsx'), 'FinancialView');
const PurchasingView = lazyNamed(() => import('./purchasing/PurchasingView.jsx'), 'PurchasingView');
const OrdersPane = lazyNamed(() => import('./purchasing/OrdersPane.jsx'), 'OrdersPane');
const RecentlyDeletedView = lazyNamed(() => import('./inventory/RecentlyDeletedView.jsx'), 'RecentlyDeletedView');
const UsersView = lazyNamed(() => import('./users/UsersView.jsx'), 'UsersView');
const TasksView = lazyNamed(() => import('./tasks/TasksView.jsx'), 'TasksView');
const ScheduleView = lazyNamed(() => import('./schedule/ScheduleView.jsx'), 'ScheduleView');
const AcclimationView = lazyNamed(() => import('./acclimation/AcclimationView.jsx'), 'AcclimationView');
const ForSaleView = lazyNamed(() => import('./forsale/ForSaleView.jsx'), 'ForSaleView');
const StreamerView = lazyNamed(() => import('./streamer/StreamerView.jsx'), 'StreamerView');
const CareCalendarView = lazyNamed(() => import('./care/CareCalendarView.jsx'), 'CareCalendarView');
const BaeLandingEditor = lazyNamed(() => import('./landing/BaeLandingEditor.jsx'), 'BaeLandingEditor');
const BaeVideoStudio = lazyNamed(() => import('./video/BaeVideoStudio.jsx'), 'BaeVideoStudio');
const LoyaltyAdmin = lazyNamed(() => import('./loyalty/LoyaltyAdmin.jsx'), 'LoyaltyAdmin');

const ChangePasswordModal = lazyNamed(() => import('./auth/ChangePasswordModal.jsx'), 'ChangePasswordModal');
const ItemFormModal = lazyNamed(() => import('./inventory/ItemFormModal.jsx'), 'ItemFormModal');
const ConvertModal = lazyNamed(() => import('./inventory/ConvertModal.jsx'), 'ConvertModal');
const BulkImportModal = lazyNamed(() => import('./inventory/BulkImportModal.jsx'), 'BulkImportModal');
const CatalogModal = lazyNamed(() => import('./inventory/CatalogModal.jsx'), 'CatalogModal');
const SaleFormModal = lazyNamed(() => import('./sales/SaleFormModal.jsx'), 'SaleFormModal');
const LineupBuilder = lazyNamed(() => import('./sales/LineupBuilder.jsx'), 'LineupBuilder');
const SalesUploadModal = lazyNamed(() => import('./sales/SalesUploadModal.jsx'), 'SalesUploadModal');
const LiveScanModal = lazyNamed(() => import('./sales/LiveScanModal.jsx'), 'LiveScanModal');
const LiveModal = lazyNamed(() => import('./sales/LiveModal.jsx'), 'LiveModal');
const SaleEvalModal = lazyNamed(() => import('./sales/SaleEvalModal.jsx'), 'SaleEvalModal');
const SellersModal = lazyNamed(() => import('./sales/SellersModal.jsx'), 'SellersModal');
const SellerSettlementModal = lazyNamed(() => import('./sales/SellerSettlementModal.jsx'), 'SellerSettlementModal');
const LabelSheet = lazyNamed(() => import('./labels/LabelSheet.jsx'), 'LabelSheet');
const BoxLabelSheet = lazyNamed(() => import('./labels/BoxLabelSheet.jsx'), 'BoxLabelSheet');
const PackerView = lazyNamed(() => import('./packing/PackerView.jsx'), 'PackerView');
const ConsultantView = lazyNamed(() => import('./consult/ConsultantView.jsx'), 'ConsultantView');
const ShippingSettingsModal = lazyNamed(() => import('./packing/ShippingSettingsModal.jsx'), 'ShippingSettingsModal');

// Lightweight fallback for Suspense boundaries — modals and tab transitions
// should be near-instant once chunks are cached, so no spinner needed.
const LazyFallback = () => null;

// Brand switcher for the 3babes shell. One brand → a static pill; multiple →
// a segmented control. Switching reloads all brand-scoped data (App remounts).
function BrandSwitcher({ brands, activeBrand, onSwitch }) {
  if (!brands || brands.length === 0) return null;
  if (brands.length === 1) {
    const b = brands[0];
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold"
        style={{ background: `${b.accent}1a`, color: b.accent }}
      >
        <span className="w-2 h-2 rounded-full" style={{ background: b.accent }} />
        {b.name}
      </span>
    );
  }
  return (
    <div className="inline-flex items-center rounded-full bg-gray-100 p-0.5">
      {brands.map((b) => {
        const active = b.id === activeBrand;
        return (
          <button
            key={b.id}
            onClick={() => onSwitch(b.id)}
            title={`Switch to ${b.name}`}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold transition ${active ? 'bg-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
            style={active ? { color: b.accent } : undefined}
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{ background: b.accent, opacity: active ? 1 : 0.4 }}
            />
            {b.name}
          </button>
        );
      })}
    </div>
  );
}

export default function InventoryApp() {
  const [currentUser, setCurrentUser] = useState(null);
  // The active 3babes brand (Folia, BAE, …). Drives which brand's data the
  // whole app sees; sent on every API call via setAuthBrandId.
  const [activeBrand, setActiveBrand] = useState(null);
  const [loadingSession, setLoadingSession] = useState(true);
  // Hash mini-route: #follower-board renders the audience-facing follower
  // counter instead of the app — so a display device (spare tablet in the
  // camera frame) can live on that URL after logging in once.
  const [hashRoute, setHashRoute] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = () => setHashRoute(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Wire a signed-in user + their active brand into api.js and local state.
  const activate = (raw) => {
    const roles = rolesOf(raw);                                 // old names → current; the set
    const user = { ...raw, roles, role: primaryRole(roles) };
    const brand = resolveActiveBrand(user.brandIds, localStorage.getItem('active-brand'));
    setAuthUserId(user.id);
    setAuthBrandId(brand);
    setActiveBrand(brand);
    setCurrentUser(user);
  };

  // Restoring the saved sign-in on open. Only a real "not signed in" answer
  // (401 expired / 403 account off or mismatched) sends the person to the
  // login screen. Server or connection trouble keeps the sign-in and retries
  // (2026-11-21: a database outage logged every packer out on reload, and
  // logging back in failed until it ended).
  const [restoreTrouble, setRestoreTrouble] = useState('');
  const retryRestore = useRef(null);
  useEffect(() => {
    let stopped = false;
    let timer = null;
    const restore = async (tries) => {
      clearTimeout(timer);
      let id = null;
      try { id = JSON.parse(localStorage.getItem('session-current-user') || 'null')?.id || null; } catch { /* unreadable → sign in */ }
      if (!id) { setRestoreTrouble(''); setLoadingSession(false); return; }
      try {
        const user = await api.session(id);
        if (stopped) return;
        if (user) activate(user);
        setRestoreTrouble('');
        setLoadingSession(false);
      } catch (e) {
        if (stopped) return;
        if (e.status === 401 || e.status === 403) {
          localStorage.removeItem('session-current-user');
          setRestoreTrouble('');
          setLoadingSession(false);
          return;
        }
        setRestoreTrouble(e.message || 'The server isn\'t responding');
        timer = setTimeout(() => restore(tries + 1), Math.min(30000, 5000 * (tries + 1)));
      }
    };
    retryRestore.current = () => restore(0);
    restore(0);
    return () => { stopped = true; clearTimeout(timer); };
  }, []);

  // Give up waiting and sign in (maybe as someone else).
  const signInAgain = () => {
    retryRestore.current = null;
    localStorage.removeItem('session-current-user');
    setRestoreTrouble('');
    setLoadingSession(false);
  };

  // Theme the whole document by the active brand. emerald-* classes resolve to
  // the brand palette via [data-brand] (see tailwind.config.js + index.css), so
  // setting this on <html> re-themes everything, portaled modals included.
  // bae-gin is the default palette, so fall back to it when signed out.
  useEffect(() => {
    document.documentElement.setAttribute('data-brand', activeBrand || 'bae-gin');
  }, [activeBrand]);

  const login = (user) => {
    activate(user);
    localStorage.setItem('session-current-user', JSON.stringify({ id: user.id }));
  };

  const logout = async () => {
    // Do not leave an authenticated browser cookie behind on a failed request.
    // Keep the user signed in so they can retry instead of showing false logout.
    try { await api.logout(); } catch (e) { window.alert(e.message || 'Could not sign out. Please try again.'); return; }
    setCurrentUser(null);
    setActiveBrand(null);
    setAuthUserId(null);
    setAuthBrandId(null);
    localStorage.removeItem('session-current-user');
  };

  // Switch the active brand. Remounting the app (key={activeBrand}) re-runs
  // every initial data-load effect, so all brand-scoped data refetches for the
  // new brand without touching the individual fetch sites.
  const switchBrand = (id) => {
    if (!currentUser) return;
    const ids = currentUser.brandIds || [];
    if (!ids.includes(id) || id === activeBrand) return;
    setAuthBrandId(id);
    localStorage.setItem('active-brand', id);
    setActiveBrand(id);
  };

  if (loadingSession) {
    if (restoreTrouble) {
      return (
        <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
          <div className="max-w-sm w-full bg-white rounded-2xl shadow p-6 text-center space-y-3">
            <div className="text-base font-semibold text-gray-900">The server isn't responding</div>
            <p className="text-sm text-gray-600">You're still signed in — no need to log in again. This screen keeps trying and opens the app as soon as the server is back.</p>
            <p className="text-xs text-gray-400 break-words">{restoreTrouble}</p>
            <button type="button" onClick={() => retryRestore.current?.()} className="w-full py-2.5 rounded-xl bg-gray-900 text-white text-sm font-semibold">Try now</button>
            <button type="button" onClick={signInAgain} className="text-xs text-gray-500 underline">Sign in as someone else</button>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-500 text-sm">Loading...</div>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthScreen onLogin={login} />;
  }

  if (hashRoute.startsWith('#show-board')) {
    // Streamer-facing show dashboard (price trend + room activity + VIP
    // badges) — same pinning rules as the follower board below.
    const pinned = hashRoute.split('=')[1] || null;
    const boardBrands = userBrands(currentUser.brandIds);
    const boardBrand = boardBrands.some(b => b.id === pinned) ? pinned : activeBrand;
    return (
      <ShowBoard
        key={boardBrand}
        brandId={boardBrand}
        brands={boardBrands}
        onSwitchBrand={(id) => { window.location.hash = `#show-board=${id}`; }}
        onClose={() => { window.location.hash = ''; }}
      />
    );
  }

  if (hashRoute.startsWith('#follower-board')) {
    // `#follower-board=bae` pins the board to a brand regardless of the
    // device session's active brand; bare `#follower-board` follows it.
    const pinned = hashRoute.split('=')[1] || null;
    const boardBrands = userBrands(currentUser.brandIds);
    const boardBrand = boardBrands.some(b => b.id === pinned) ? pinned : activeBrand;
    return (
      <FollowerBoard
        key={boardBrand}
        brandId={boardBrand}
        brands={boardBrands}
        onSwitchBrand={(id) => { window.location.hash = `#follower-board=${id}`; }}
        onClose={() => { window.location.hash = ''; }}
      />
    );
  }

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        logout,
        setCurrentUser,
        activeBrand,
        brands: userBrands(currentUser.brandIds),
        switchBrand,
      }}
    >
      <InventorySystem key={activeBrand || 'none'} />
    </AuthContext.Provider>
  );
}

function InventorySystem() {
  // Packers get a totally separate mobile-first UI — they only need
  // the box / item scan workflow, none of the inventory / sales /
  // financial chrome. Route them off before the regular layout's
  // bulky useState/useEffect chain even runs.
  const { currentUser } = useContext(AuthContext);
  // Roles are a set: admins get the full app; a packer who also streams gets
  // the bench with a switch to the streamer screen (and back); the rest get
  // their own screen. Consultants: a mobile-only pricing screen over the
  // wholesale orders (list price + seller note per species), nothing else.
  // The CEO: the full app cut down to the Inventory and For Sale tabs.
  const roles = rolesOf(currentUser);
  if (!roles.includes('admin')) {
    if (roles.includes('ceo')) return <StaffOrAdminInventory />;
    if (roles.includes('packer') && roles.includes('streamer')) return <DualRoute />;
    if (roles.includes('packer')) return <PackerRoute />;
    if (roles.includes('streamer')) return <StreamerRoute />;
    if (roles.includes('consultant')) return <ConsultantRoute />;
  }
  return <StaffOrAdminInventory />;
}

function PackerRoute() {
  const { logout } = useContext(AuthContext);
  return <PackerView onLogout={logout} />;
}

function ConsultantRoute() {
  const { logout } = useContext(AuthContext);
  return <ConsultantView onLogout={logout} />;
}

function StreamerRoute() {
  const { logout } = useContext(AuthContext);
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-gray-500">Loading…</div>}>
      <StreamerView onLogout={logout} />
    </Suspense>
  );
}

// Packer + streamer: both screens, a switch in each top bar. The last mode
// used sticks per browser (the iPad at the bench stays on the bench).
function DualRoute() {
  const { logout } = useContext(AuthContext);
  const [mode, setMode] = useState(() => (localStorage.getItem('dual-mode') === 'streamer' ? 'streamer' : 'packer'));
  const go = (m) => { setMode(m); try { localStorage.setItem('dual-mode', m); } catch { /* fine */ } };
  if (mode === 'streamer') {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-gray-500">Loading…</div>}>
        <StreamerView onLogout={logout} onSwitchToPacker={() => go('packer')} />
      </Suspense>
    );
  }
  return <PackerView onLogout={logout} onSwitchToStreamer={() => go('streamer')} />;
}

// The CEO's tabs (roles.js 'ceo').
const CEO_TABS = ['inventory', 'forsale'];

function StaffOrAdminInventory() {
  const { currentUser, logout, activeBrand, brands, switchBrand } = useContext(AuthContext);
  const isAdmin = currentUser.role === 'admin';
  const isCeo = !isAdmin && rolesOf(currentUser).includes('ceo');

  const [activeTab, setActiveTab] = useState(isCeo ? 'inventory' : 'dashboard');
  const [items, setItems] = useState([]);
  const [deletedItems, setDeletedItems] = useState([]);
  const [sales, setSales] = useState([]);
  const [varieties, setVarieties] = useState([]);
  const [species, setSpecies] = useState([]);
  // Consignment sellers (BAE). Best-effort load; empty for Folia / un-migrated.
  const [sellers, setSellers] = useState([]);
  // Personal GTD tasks for the signed-in user (Calendar tab + dashboard widget).
  const [tasks, setTasks] = useState([]);
  // Active users — loaded for admins only, to populate the task "Assign to"
  // picker. Staff can't assign, so they never need this.
  const [users, setUsers] = useState([]);
  // Shared plant-care calendars (Plant Care tab). Visible to everyone.
  const [careCalendars, setCareCalendars] = useState([]);
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [catalogInitialTab, setCatalogInitialTab] = useState('species');
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  // Holds a partial item draft when "Add to this cultivar" is clicked from
  // an inventory group header — pre-seeds the add form's variety/species.
  const [addPrefill, setAddPrefill] = useState(null);
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showSaleModal, setShowSaleModal] = useState(false);
  const [editingSale, setEditingSale] = useState(null);
  const [showLineupBuilder, setShowLineupBuilder] = useState(false);
  const [lineupSale, setLineupSale] = useState(null);
  // Validate Sales modal — global, not per-sale-event. Boolean toggle.
  const [showValidateSales, setShowValidateSales] = useState(false);
  // Same modal in TikTok mode — TikTok "To Ship" export → separate tt… boxes.
  const [showValidateTikTok, setShowValidateTikTok] = useState(false);
  const [showLiveScan, setShowLiveScan] = useState(false);
  const [liveSale, setLiveSale] = useState(null);
  // { sale, mode: 'evaluate' | 'report' } for the read-only sales evaluation
  // popup; evalVersion bumps after a report is generated so the per-sale
  // "Financial Report" button appears immediately.
  const [saleEval, setSaleEval] = useState(null);
  const [evalVersion, setEvalVersion] = useState(0);
  // Consignment: brand-level "Manage sellers" modal, and the per-event
  // { sale } settlement report.
  const [showSellers, setShowSellers] = useState(false);
  const [sellerSettlement, setSellerSettlement] = useState(null);
  // Sale ids that have a saved evaluation in the DB — so the "Financial Report"
  // button appears even on a device whose localStorage cache is empty.
  const [evalSaleIds, setEvalSaleIds] = useState(() => new Set());
  const [editingItem, setEditingItem] = useState(null);
  const [convertingItem, setConvertingItem] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);

  // Global ideal profit rate — used as the fallback when an item has no
  // per-item rate set. Persisted per-browser in localStorage; small enough
  // and operator-specific enough that a DB-backed setting would be overkill.
  const [idealRate, setIdealRateState] = useState(() => {
    const stored = parseFloat(localStorage.getItem('ideal-profit-rate'));
    return Number.isFinite(stored) ? stored : 100;
  });
  const setIdealRate = (n) => {
    const num = parseFloat(n);
    const next = Number.isFinite(num) ? num : 0;
    setIdealRateState(next);
    localStorage.setItem('ideal-profit-rate', String(next));
  };
  // Default profit rate for items the operator marks "acclimated" — TCs
  // potted to recover get sold later as grown plants at a higher margin.
  // Applied at status-change time as a sticky bump on the item's profitRate
  // so it survives later status transitions and is visible in the row.
  const [acclimatedRate, setAcclimatedRateState] = useState(() => {
    const stored = parseFloat(localStorage.getItem('acclimated-profit-rate'));
    return Number.isFinite(stored) ? stored : 200;
  });
  const setAcclimatedRate = (n) => {
    const num = parseFloat(n);
    const next = Number.isFinite(num) ? num : 0;
    setAcclimatedRateState(next);
    localStorage.setItem('acclimated-profit-rate', String(next));
    // Shared with the server so bench scans (items action=acclimate) apply
    // the same bump as this browser's scan modal.
    api.putSettings(`acclimation:${activeBrand}`, { profitRate: next }).catch(() => { /* local value still applies here */ });
  };
  // The server's copy wins on load — another admin may have changed it.
  useEffect(() => {
    let cancelled = false;
    api.getSettings(`acclimation:${activeBrand}`).then((s) => {
      const n = parseFloat(s?.data?.profitRate);
      if (!cancelled && Number.isFinite(n)) { setAcclimatedRateState(n); localStorage.setItem('acclimated-profit-rate', String(n)); }
    }).catch(() => { /* keep the local value */ });
    return () => { cancelled = true; };
  }, [activeBrand]);
  const [showUserMenu, setShowUserMenu] = useState(false);
  // Mobile-nav overflow sheet. 8 tabs squished into the bottom bar were
  // unreadable at 375px — primary 4 stay visible, the rest live in a
  // bottom sheet behind a "More" button.
  const [showMoreNav, setShowMoreNav] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showShippingSettings, setShowShippingSettings] = useState(false);
  // Bumped each time Shipping Settings saves so the Shipping tab re-pulls
  // its box-size presets (order included) without a page reload.
  const [shippingSettingsVersion, setShippingSettingsVersion] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterSale, setFilterSale] = useState('all');
  const [toast, setToast] = useState(null);
  const [labelItems, setLabelItems] = useState(null);
  // 'code': tags printed from the For Sale tab lead with the plant's code.
  const [labelPrefer, setLabelPrefer] = useState('lot');
  const [boxLabelBoxes, setBoxLabelBoxes] = useState(null);
  // { items: [...], title: 'Added N items' } — summary dialog after creation
  const [addSummary, setAddSummary] = useState(null);
  // After a CSV import: the exact rows just created, for the Print-labels /
  // Undo-import summary modal.
  const [importSummary, setImportSummary] = useState(null);

  const showToast = useCallback((msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2500);
  }, []);

  // One catalog refresh for every tab that mutates it (inventory vendor
  // prices, purchasing, wholesale imports/updates). Varieties ride along:
  // the sheet modals can mint a new variety inline, and species rows
  // re-filed there need the variety list current too.
  const refreshSpecies = useCallback(async () => {
    const [sp, vs] = await Promise.all([api.getSpecies(), api.getVarieties()]);
    setSpecies(sp);
    setVarieties(vs);
  }, []);

  // Split an /items response into active (visible) and trash (soft-deleted)
  // and update both states. Centralizes ordering + the deletedAt partition.
  const applyItemsFresh = (fresh) => {
    const sorted = [...fresh].sort(
      (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    );
    setItems(sorted.filter(i => !i.deletedAt));
    setDeletedItems(sorted.filter(i => i.deletedAt));
  };

  // Fold server rows (For Sale tab actions return the rows they changed)
  // into the list without a full reload. A row the list doesn't have yet is
  // added at the top; a trashed one leaves. Partial patches ({ id, imageUrl }
  // from an upload that finished after a brand switch) only update rows the
  // list has — a full row always carries its sku.
  const mergeItems = useCallback((rows) => {
    if (!rows?.length) return;
    const byId = new Map(rows.map(r => [r.id, r]));
    setItems(prev => {
      const seen = new Set();
      const next = [];
      for (const i of prev) {
        const r = byId.get(i.id);
        if (!r) { next.push(i); continue; }
        seen.add(i.id);
        if (!r.deletedAt) next.push({ ...i, ...r });
      }
      const added = rows.filter(r => !seen.has(r.id) && !r.deletedAt && r.sku);
      return added.length ? [...added, ...next] : next;
    });
  }, []);

  // Personal GTD tasks — optimistic, mirroring the rest of the app: update
  // local state first, reconcile with the server's sanitized response, and
  // reload on failure so the UI never lies about what was saved. The server
  // owns completedAt; we mirror it locally just for instant done-styling.
  const saveTask = useCallback(async (input) => {
    const now = new Date().toISOString();
    const task = {
      notes: '', due: null, priority: 'normal', tag: null, status: 'todo',
      ...input,
      id: input.id || newTaskId(),
      createdAt: input.createdAt || now,
    };
    task.completedAt = task.status === 'done' ? (input.completedAt || now) : null;
    setTasks(prev => {
      const idx = prev.findIndex(t => t.id === task.id);
      if (idx >= 0) { const next = prev.slice(); next[idx] = task; return next; }
      return [task, ...prev];
    });
    try {
      const saved = await api.upsertTask(task);
      setTasks(prev => prev.map(t => (t.id === saved.id ? saved : t)));
    } catch (e) {
      showToast(e.message || 'Failed to save task', 'error');
      try { setTasks(await api.getTasks()); } catch { /* keep optimistic copy */ }
    }
  }, [showToast]);

  const removeTask = useCallback(async (id) => {
    let snapshot;
    setTasks(prev => { snapshot = prev; return prev.filter(t => t.id !== id); });
    try {
      await api.deleteTask(id);
    } catch (e) {
      showToast(e.message || 'Failed to delete task', 'error');
      if (snapshot) setTasks(snapshot);
    }
  }, [showToast]);

  const toggleTask = useCallback(
    (task) => saveTask({ ...task, status: task.status === 'done' ? 'todo' : 'done' }),
    [saveTask],
  );

  // Admin-only: assign a task into another user's list. Doesn't touch our own
  // `tasks` state (the task lives in the assignee's row); the "Assigned" view
  // re-fetches to show it. Returns the server result for the caller's toast.
  const assignTask = useCallback(async (targetUserId, input) => {
    const now = new Date().toISOString();
    const task = {
      notes: '', due: null, priority: 'normal', tag: null, status: 'todo',
      ...input,
      id: input.id || newTaskId(),
      createdAt: input.createdAt || now,
    };
    try {
      const r = await api.assignTask(targetUserId, task);
      showToast(`Assigned to ${r.assigneeName || 'user'}`, 'success');
      return r;
    } catch (e) {
      showToast(e.message || 'Failed to assign task', 'error');
    }
  }, [showToast]);

  // Plant-care calendars (shared). Create/edit (admin) replaces the whole
  // calendar; check-off toggles a single task. Optimistic with reconcile.
  const saveCareCalendar = useCallback(async (calendar) => {
    try {
      const saved = await api.saveCareCalendar(calendar);
      setCareCalendars(prev => {
        const idx = prev.findIndex(c => c.id === saved.id);
        if (idx >= 0) { const next = prev.slice(); next[idx] = saved; return next; }
        return [...prev, saved];
      });
      return saved;
    } catch (e) {
      showToast(e.message || 'Failed to save calendar', 'error');
    }
  }, [showToast]);

  const deleteCareCalendar = useCallback(async (id) => {
    let snapshot;
    setCareCalendars(prev => { snapshot = prev; return prev.filter(c => c.id !== id); });
    try {
      await api.deleteCareCalendar(id);
    } catch (e) {
      showToast(e.message || 'Failed to delete calendar', 'error');
      if (snapshot) setCareCalendars(snapshot);
    }
  }, [showToast]);

  const toggleCareTask = useCallback(async (calendarId, task) => {
    const done = !task.done;
    setCareCalendars(prev => prev.map(c => (c.id !== calendarId ? c : {
      ...c, tasks: c.tasks.map(t => (t.id === task.id ? { ...t, done } : t)),
    })));
    try {
      const updated = await api.toggleCareTask(calendarId, task.id, done);
      setCareCalendars(prev => prev.map(c => (c.id === updated.id ? updated : c)));
    } catch (e) {
      showToast(e.message || 'Failed to update task', 'error');
      try { setCareCalendars(await api.getCareCalendars()); } catch { /* keep optimistic */ }
    }
  }, [showToast]);

  // Admins load the active user list for the task "Assign to" picker. Staff
  // can't assign, so they never fetch it (the endpoint is admin-gated anyway).
  useEffect(() => {
    if (!isAdmin) return;
    (async () => {
      try { setUsers(await api.getUsers()); } catch { /* best-effort */ }
    })();
  }, [isAdmin]);

  // Background refresh while the Shipping tab is open. The packer is
  // marking items packed on a separate device; the admin should see
  // those changes without a manual page reload. Polls every 8s (only the
  // rows changed since the last read travel — src/itemCache.js),
  // pauses when the tab isn't visible or when the admin has switched
  // sections. Triggers an immediate fetch whenever the tab returns
  // to visible so coming back from a phone glance is instant.
  // Shopify (For Sale tab): is a store connected for this brand? Then the
  // Shipping tab's poll also pulls new Shopify orders (server-throttled), so
  // their boxes show up without anyone opening the For Sale tab.
  const [shopifyOn, setShopifyOn] = useState(false);
  useEffect(() => {
    api.poolStatus().then(r => setShopifyOn(!!r?.shopify?.configured)).catch(() => {});
  }, []);

  useEffect(() => {
    if (activeTab !== 'packing') return;
    let cancelled = false;
    let lastShopifyPull = 0;
    // The list's version when this poll last applied it: unchanged → no
    // re-render of thousands of rows (api.syncItems reads only changes).
    let appliedVersion = null;
    const refetch = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      if (shopifyOn && Date.now() - lastShopifyPull > 90_000) {
        lastShopifyPull = Date.now();
        api.poolSync().catch(() => { /* next round retries */ });
      }
      try {
        const { items: fresh, version } = await api.syncItems();
        if (cancelled || version === appliedVersion) return;
        appliedVersion = version;
        const sorted = [...fresh].sort(
          (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0),
        );
        setItems(sorted.filter(i => !i.deletedAt));
        setDeletedItems(sorted.filter(i => i.deletedAt));
      } catch { /* keep last good state — single failed poll is fine */ }
    };
    const id = setInterval(refetch, 8000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refetch();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeTab, shopifyOn]);

  useEffect(() => {
    (async () => {
      try {
        const [itemsData, salesData, varietiesData, speciesData] = await Promise.all([
          api.getItems(),
          api.getSales(),
          api.getVarieties(),
          api.getSpecies(),
        ]);
        const sortByCreated = (arr) =>
          [...arr].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        applyItemsFresh(itemsData);
        setSales(sortByCreated(salesData));
        setVarieties(varietiesData);
        setSpecies(speciesData);
      } catch (e) {
        showToast(e.message || 'Failed to load data', 'error');
      }
      setLoading(false);

      // Which sales already have a saved evaluation report. Best-effort and
      // isolated: a failure (older API, unmigrated table) just leaves the
      // "Financial Report" button driven by the localStorage cache.
      try {
        const ids = await api.getSaleEvalIds();
        setEvalSaleIds(new Set(ids));
      } catch { /* localStorage fallback only */ }

      // Personal GTD tasks for the dashboard widget + Calendar tab. Best-effort
      // and isolated — a failure (older API) just leaves the user with no tasks.
      try {
        const t = await api.getTasks();
        setTasks(Array.isArray(t) ? t : []);
      } catch { /* no tasks yet */ }

      // Shared plant-care calendars (Plant Care tab) — best-effort.
      try {
        const cals = await api.getCareCalendars();
        setCareCalendars(Array.isArray(cals) ? cals : []);
      } catch { /* none yet */ }

      // Consignment sellers (BAE) — best-effort and isolated: an older API or
      // an un-migrated brand just leaves an empty list (Folia has no sellers).
      try {
        const ss = await api.getSellers();
        setSellers(Array.isArray(ss) ? ss : []);
      } catch { /* no sellers */ }

      // Once the data is in, idle-prefetch the PDF/label chunks so the
      // first "Print label" tap doesn't have to download ~600 KB on the
      // hot path. requestIdleCallback when available, fallback to a
      // small setTimeout so it doesn't fight with first paint.
      const prefetch = () => {
        import('./labels/LabelSheet.jsx').catch(() => {});
      };
      if (typeof window !== 'undefined') {
        if ('requestIdleCallback' in window) window.requestIdleCallback(prefetch, { timeout: 3000 });
        else setTimeout(prefetch, 1500);
      }
    })();
  }, [showToast]);

  // Catalog mutations: create immediately to API, optimistic-add to local
  // state so the new item is selectable in the same modal session.
  const addVariety = async ({ name, code }) => {
    const v = await api.createVariety({ name, code });
    setVarieties(prev => [...prev, v].sort((a, b) => a.name.localeCompare(b.name)));
    return v;
  };
  const addSpecies = async ({ varietyId, epithet, commonName, notes, imageUrl }) => {
    const s = await api.createSpecies({ varietyId, epithet, commonName, notes, imageUrl });
    setSpecies(prev => [...prev, s].sort((a, b) => a.epithet.localeCompare(b.epithet)));
    return s;
  };
  const updateSpeciesRate = async (id, profitRate) => {
    await api.updateSpecies({ id, patch: { profitRate } });
    setSpecies(prev => prev.map(s => s.id === id ? { ...s, profitRate } : s));
  };
  // Cascade-delete species under the variety first so the API's "still has
  // species" guard doesn't block deletion of an otherwise-empty variety.
  // Accepts the full variety object so the confirm dialog can show the name.
  const deleteVariety = (variety) => {
    setConfirmDialog({
      title: `Delete variety "${variety.name}"?`,
      message: 'Any species under it will be deleted first. This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        try {
          const childSpecies = species.filter(s => s.varietyId === variety.id);
          for (const s of childSpecies) {
            await api.deleteSpecies(s.id);
          }
          await api.deleteVariety(variety.id);
          setSpecies(prev => prev.filter(s => s.varietyId !== variety.id));
          setVarieties(prev => prev.filter(v => v.id !== variety.id));
          showToast('Variety deleted');
        } catch (e) {
          showToast(e.message || 'Could not delete variety', 'error');
        }
      },
    });
  };

  // Diff two arrays and return only the rows that were added or changed.
  // Shallow JSON compare is fine here — item/sale objects have stable shapes.
  const diffChanged = (newArr, oldArr) => {
    const oldMap = new Map(oldArr.map(x => [x.id, JSON.stringify(x)]));
    return newArr.filter(x => oldMap.get(x.id) !== JSON.stringify(x));
  };

  // Returns true on success, false on failure — callers that report
  // success (toasts, clearing staged lists) must check it. On failure the
  // optimistic update is rolled back so the UI doesn't silently diverge
  // from the server.
  const saveItems = async (newItems) => {
    const oldItems = items;
    setItems(newItems);
    try {
      const newIds = new Set(newItems.map(i => i.id));
      const deletedIds = oldItems.filter(i => !newIds.has(i.id)).map(i => i.id);
      const toUpsert = diffChanged(newItems, oldItems);
      const ops = [];
      if (toUpsert.length) ops.push(api.upsertItems(toUpsert));
      if (deletedIds.length) ops.push(api.deleteItems(deletedIds));
      if (ops.length) await Promise.all(ops);
      // After a soft-delete, refresh so the trashed rows show up in the
      // Recently Deleted tab right away.
      if (deletedIds.length) {
        const fresh = await api.getItems();
        applyItemsFresh(fresh);
      }
      return true;
    } catch (e) {
      setItems(oldItems);
      showToast(e.message || 'Save failed', 'error');
      return false;
    }
  };

  const saveSales = async (newSales) => {
    const oldSales = sales;
    setSales(newSales);
    try {
      const newIds = new Set(newSales.map(s => s.id));
      const deletedIds = oldSales.filter(s => !newIds.has(s.id)).map(s => s.id);
      const toUpsert = diffChanged(newSales, oldSales);
      const ops = [];
      if (toUpsert.length) ops.push(api.upsertSales(toUpsert));
      if (deletedIds.length) ops.push(api.deleteSales(deletedIds));
      if (ops.length) await Promise.all(ops);
    } catch (e) {
      showToast(e.message || 'Save failed', 'error');
    }
  };

  // Server assigns id, createdAt, createdBy, and (if missing) sku.
  // We send the raw item data and let POST /api/items handle the rest,
  // then refresh from the API so the client sees the server-authoritative copy.
  const addItem = async (item) => {
    try {
      // Strip any client-set server-owned fields; let server own them.
      const { id: _id, createdAt: _createdAt, createdBy: _createdBy, modifiedAt: _modifiedAt, modifiedBy: _modifiedBy, sku: _sku, ...clean } = item;
      // Expand quantity into N separate inventory items, each with its own
      // auto-generated SKU and quantity 1 — matches the bulk-import behavior
      // so a single SKU stays the unit of sale through the live flow.
      const qty = Math.max(1, parseInt(clean.quantity, 10) || 1);
      const base = { ...clean, quantity: 1, status: item.status || 'available' };
      const payload = Array.from({ length: qty }, () => ({ ...base }));
      await api.upsertItems(payload);
      const fresh = await api.getItems();
      applyItemsFresh(fresh);
      // Show the newest items (last `qty`) by createdAt so the toast can
      // surface the assigned SKU range.
      const newest = [...fresh]
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .slice(0, qty);
      if (newest.length) {
        const skuRange = qty === 1
          ? newest[0].sku
          : `${newest[newest.length - 1].sku} – ${newest[0].sku}`;
        setAddSummary({
          title: qty === 1 ? 'Item added' : `${qty} items added`,
          detail: `${skuRange} · ${newest[0].name}${newest[0].variety ? ` · ${newest[0].variety}` : ''}`,
          items: newest,
        });
      }
    } catch (e) {
      showToast(e.message || 'Failed to add item', 'error');
    }
  };

  const updateItem = (id, updates) => {
    // Only send id + updates; server stamps modifiedAt/modifiedBy.
    saveItems(items.map(i => i.id === id ? { ...i, ...updates } : i));
    showToast('Updated');
  };

  // Refresh the consignment seller list from the server (after a CRUD change).
  const reloadSellers = useCallback(async () => {
    try { setSellers(await api.getSellers()); } catch { /* keep current */ }
  }, []);

  // Intake a batch of seller-owned plants: the server assigns each a
  // <SELLERCODE>-<VARIETY>-<n> SKU and stores sellerId/commissionPct/saleId, so
  // they land straight in the event's lineup. Refresh items so they show up in
  // Pre Sale immediately. Throws so the intake modal can surface failures.
  const intakeSellerPlants = async (payloads) => {
    const res = await api.upsertItems(payloads);
    const fresh = await api.getItems();
    applyItemsFresh(fresh);
    // Hand back the new rows' ids (so PreSaleTab can slot them into its
    // session scan-order) AND the full server rows — the caller prints
    // labels from these, and its own `items` prop is still one render stale.
    const ids = res?.insertedIds || [];
    const idSet = new Set(ids);
    return { ids, rows: (fresh || []).filter(i => idSet.has(i.id)) };
  };

  const deleteItem = (id) => {
    if (!isAdmin) {
      showToast('Only admins can delete items', 'error');
      return;
    }
    const item = items.find(i => i.id === id);
    setConfirmDialog({
      title: 'Delete item?',
      message: `Move ${item?.sku || 'this item'} to Recently Deleted? It can be restored for 30 days.`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        const ok = await saveItems(items.filter(i => i.id !== id));
        if (ok) showToast('Deleted');
      },
    });
  };

  const convertToPlant = async (id, conversionData) => {
    const tc = items.find(i => i.id === id);
    if (!tc) return;
    try {
      // Strip client-generated and server-owned fields from plantData.
      const { id: _id, createdAt, createdBy, modifiedAt, modifiedBy, sku, ...plantData } = conversionData;
      const { plant, tc: updatedTc } = await api.convertItem({ tcId: id, plantData });
      setItems([plant, ...items.map(i => i.id === id ? updatedTc : i)]);
      showToast(`Converted ${tc.sku} → ${plant.sku}`);
    } catch (e) {
      showToast(e.message || 'Conversion failed', 'error');
    }
  };

  // The search box updates at once; the list filters a beat behind, in a
  // render React drops when the next letter arrives — so typing never waits
  // on re-filtering and re-painting thousands of plants.
  const listQuery = useDeferredValue(searchQuery);
  const filteredItems = useMemo(() => {
    return items.filter(item => {
      if (filterType !== 'all' && item.type !== filterType) return false;
      if (filterStatus !== 'all' && item.status !== filterStatus) return false;
      if (filterSale !== 'all') {
        if (filterSale === 'none' && item.saleId) return false;
        if (filterSale !== 'none' && item.saleId !== filterSale) return false;
      }
      if (listQuery) {
        const q = listQuery.toLowerCase();
        return (
          item.sku?.toLowerCase().includes(q) ||
          item.saleCode?.toLowerCase().includes(q) ||
          item.name?.toLowerCase().includes(q) ||
          item.variety?.toLowerCase().includes(q) ||
          item.source?.toLowerCase().includes(q) ||
          item.notes?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, listQuery, filterType, filterStatus, filterSale]);

  const stats = useMemo(() => {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const allSold = items.filter(i => i.status === 'sold' || i.status === 'shipped' || i.status === 'delivered');
    const soldThisWeek = items.filter(i => ['sold','shipped','delivered'].includes(i.status) && i.soldAt && new Date(i.soldAt) >= weekAgo);
    const revenue = soldThisWeek.reduce((s, i) => s + (parseFloat(i.salePrice) || 0), 0);
    const available = items.filter(i => i.status === 'available');
    const avgPrice = soldThisWeek.length ? revenue / soldThisWeek.length : 0;

    const soldWithCost = allSold.filter(i => {
      const sp = parseFloat(i.salePrice);
      const cost = parseFloat(i.grossCost ?? i.cost);
      return !isNaN(sp) && sp > 0 && !isNaN(cost) && cost > 0;
    });
    let avgProfitRate = null;
    let totalProfit = 0;
    let totalRevenueAllTime = 0;
    if (soldWithCost.length > 0) {
      const rates = soldWithCost.map(i => {
        const sp = parseFloat(i.salePrice);
        const cost = parseFloat(i.grossCost ?? i.cost);
        totalProfit += (sp - cost);
        totalRevenueAllTime += sp;
        return ((sp - cost) / cost) * 100;
      });
      avgProfitRate = rates.reduce((a, b) => a + b, 0) / rates.length;
    }

    const soldWeekWithCost = soldThisWeek.filter(i => {
      const sp = parseFloat(i.salePrice);
      const cost = parseFloat(i.grossCost ?? i.cost);
      return !isNaN(sp) && sp > 0 && !isNaN(cost) && cost > 0;
    });
    let avgProfitRateWeek = null;
    let profitThisWeek = 0;
    if (soldWeekWithCost.length > 0) {
      const rates = soldWeekWithCost.map(i => {
        const sp = parseFloat(i.salePrice);
        const cost = parseFloat(i.grossCost ?? i.cost);
        profitThisWeek += (sp - cost);
        return ((sp - cost) / cost) * 100;
      });
      avgProfitRateWeek = rates.reduce((a, b) => a + b, 0) / rates.length;
    }

    return {
      totalActive: available.length,
      tcCount: available.filter(i => i.type === 'tc').length,
      plantCount: available.filter(i => i.type === 'plant').length,
      soldThisWeek: soldThisWeek.length,
      revenueThisWeek: revenue,
      profitThisWeek,
      avgPrice,
      avgProfitRate,
      avgProfitRateWeek,
      totalSold: allSold.length,
      totalRevenueAllTime,
      totalProfit,
      soldWithCostCount: soldWithCost.length,
      listed: items.filter(i => i.status === 'listed').length,
      shipped: items.filter(i => i.status === 'shipped').length,
    };
  }, [items]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-500">Loading inventory...</div>
      </div>
    );
  }

  // Status change from the inventory row or the Acclimation tab. Marking a
  // TC "acclimated" bumps its profit rate to the acclimated rate — sticky:
  // only ever raised, an existing higher rate wins. Plants go into
  // acclimation too (to gather a list) but keep their price.
  const changeItemStatus = (id, status) => {
    const updates = { status };
    if (status === 'sold') updates.soldAt = new Date().toISOString();
    const item = status === 'acclimated' ? items.find(i => i.id === id) : null;
    if (item?.type === 'tc') {
      const current = parseFloat(item?.profitRate);
      if (!Number.isFinite(current) || current < acclimatedRate) updates.profitRate = acclimatedRate;
    }
    return updateItem(id, updates);
  };

  const tabs = [
    { id: 'dashboard', label: 'Dashboard', icon: TrendingUp },
    { id: 'inventory', label: 'Inventory', icon: Archive },
    { id: 'acclimation', label: 'Acclimation', icon: Sprout },
    { id: 'sales', label: 'Sale', icon: Calendar },
    { id: 'forsale', label: 'For Sale', icon: Store },
    { id: 'packing', label: 'Shipping', icon: Package },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    { id: 'plantcare', label: 'Plant Care', icon: Leaf },
    { id: 'purchasing', label: 'Purchase', icon: ShoppingCart },
    { id: 'wholesale', label: 'Wholesale', icon: PackageOpen },
    { id: 'financial', label: 'Financial', icon: LineChart },
    {
      id: 'trash', label: 'Recently Deleted', icon: Trash2,
      badge: deletedItems.length > 0 ? deletedItems.length : null,
    },
  ];
  // BAE-only landing-page CMS — admins editing the public BAE landing site.
  if (isAdmin && activeBrand === 'bae') tabs.push({ id: 'bae-landing', label: 'Landing', icon: Globe });
  // BAE-only loyalty program admin — punch-card config + reward fulfillment
  // for the customer BAE Badges app (see migration 0034).
  if (isAdmin && activeBrand === 'bae') tabs.push({ id: 'bae-loyalty', label: 'Loyalty', icon: Award });
  // BAE-only video tools hub (Marquee Studio + future live-sales video tools).
  if (activeBrand === 'bae') tabs.push({ id: 'bae-video', label: 'Video', icon: Film });
  // Shift schedule — the team's weekly availability + the admin's plan.
  if (isAdmin) tabs.push({ id: 'schedule', label: 'Schedule', icon: Clock });
  if (isAdmin) tabs.push({ id: 'users', label: 'Users', icon: Users });
  // The CEO sees only these two.
  if (isCeo) tabs.splice(0, tabs.length, ...tabs.filter((t) => CEO_TABS.includes(t.id)));

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-30 pt-safe">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img src={brandLogo(activeBrand)} alt={brandName(activeBrand)} className="h-9 w-auto rounded-lg" />
            <h1 className="text-lg font-semibold text-gray-900 hidden sm:block">3babes</h1>
            <BrandSwitcher brands={brands} activeBrand={activeBrand} onSwitch={switchBrand} />
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setShowBulkModal(true)} className="hidden sm:flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 active:bg-gray-200 rounded-lg transition">
              <Upload className="w-4 h-4" /> Import
            </button>
            <button onClick={() => setShowAddModal(true)} className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-sm font-medium rounded-lg transition">
              <Plus className="w-4 h-4" /><span className="hidden sm:inline">Add</span>
            </button>
            <div className="relative">
              <button
                onClick={() => setShowUserMenu(!showUserMenu)}
                className="flex items-center gap-1.5 px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-100 rounded-lg transition"
              >
                <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xs font-semibold">
                  {currentUser.displayName?.[0]?.toUpperCase() || 'U'}
                </div>
                <span className="hidden sm:block">{currentUser.displayName}</span>
              </button>
              {showUserMenu && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setShowUserMenu(false)} />
                  <div className="absolute right-0 mt-1 w-56 bg-white rounded-lg shadow-lg border border-gray-200 py-1 z-20">
                    <div className="px-3 py-2 border-b border-gray-100">
                      <div className="text-sm font-medium text-gray-900">{currentUser.displayName}</div>
                      <div className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                        {isAdmin ? <Shield className="w-3 h-3" /> : <User className="w-3 h-3" />}
                        {rolesLabel(currentUser)} · @{currentUser.username}
                      </div>
                    </div>
                    <button
                      onClick={() => { setShowCatalogModal(true); setShowUserMenu(false); }}
                      className="w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                    >
                      <Layers className="w-4 h-4" /> Manage Catalog
                    </button>
                    {isAdmin && (
                      <button
                        onClick={() => { setShowShippingSettings(true); setShowUserMenu(false); }}
                        className="w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                      >
                        <Truck className="w-4 h-4" /> Shipping Settings
                      </button>
                    )}
                    <button
                      onClick={() => { setShowChangePassword(true); setShowUserMenu(false); }}
                      className="w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                    >
                      <Key className="w-4 h-4" /> Change Password
                    </button>
                    <button
                      onClick={() => { logout(); }}
                      className="w-full px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
                    >
                      <LogOut className="w-4 h-4" /> Sign Out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="hidden sm:flex max-w-7xl mx-auto px-4 gap-1 overflow-x-auto">
          {tabs.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-4 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap active:bg-gray-100 ${
                  activeTab === tab.id
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-gray-600 hover:text-gray-900'
                }`}
              >
                <Icon className="w-4 h-4" /> {tab.label}
                {tab.badge != null && (
                  <span className="ml-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Mobile bottom navigation. 5+ tabs split into a fixed bottom
          bar of 4 primary + a More button; remaining tabs live in a
          sheet behind More. pb-safe pads past the iPhone home
          indicator. */}
      {(() => {
        const PRIMARY_LIMIT = 5;
        // Phone order: For Sale (shot and run from a phone) sits right after
        // the Dashboard; the desktop tab bar keeps its own order.
        const MOBILE_FIRST = ['dashboard', 'forsale'];
        const mobileTabs = [
          ...MOBILE_FIRST.map(id => tabs.find(t => t.id === id)).filter(Boolean),
          ...tabs.filter(t => !MOBILE_FIRST.includes(t.id)),
        ];
        const showOverflow = mobileTabs.length > PRIMARY_LIMIT;
        const primary = showOverflow ? mobileTabs.slice(0, PRIMARY_LIMIT - 1) : mobileTabs;
        const overflow = showOverflow ? mobileTabs.slice(PRIMARY_LIMIT - 1) : [];
        const overflowActive = overflow.some(t => t.id === activeTab);
        const overflowBadgeTotal = overflow.reduce(
          (n, t) => n + (typeof t.badge === 'number' ? t.badge : 0),
          0,
        );
        const navTabs = [
          ...primary,
          ...(showOverflow ? [{
            id: '__more__',
            label: 'More',
            icon: MoreHorizontal,
            isMore: true,
            badge: overflowBadgeTotal || null,
          }] : []),
        ];
        return (
          <>
            <nav className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-gray-200 flex pb-safe">
              {navTabs.map(tab => {
                const Icon = tab.icon;
                const shortLabel = tab.id === 'trash' ? 'Trash' : tab.label;
                const isActive = tab.isMore
                  ? overflowActive
                  : activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => {
                      if (tab.isMore) setShowMoreNav(true);
                      else setActiveTab(tab.id);
                    }}
                    className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-xs font-medium transition relative ${
                      isActive ? 'text-emerald-700' : 'text-gray-500'
                    }`}
                  >
                    <Icon className={`w-5 h-5 ${isActive ? 'text-emerald-600' : 'text-gray-400'}`} />
                    <span className="truncate max-w-full px-1">{shortLabel}</span>
                    {tab.badge != null && (
                      <span className="absolute top-1 right-1/2 translate-x-3 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Overflow sheet. Slides up from the bottom; tap a row to
                jump to that tab and close. Backdrop dismiss too. */}
            {showMoreNav && (
              <div
                className="sm:hidden fixed inset-0 z-40 bg-black/40 flex items-end"
                onClick={() => setShowMoreNav(false)}
              >
                <div
                  className="w-full bg-white rounded-t-2xl pb-safe"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                    <h3 className="text-base font-semibold text-gray-900">More</h3>
                    <button
                      onClick={() => setShowMoreNav(false)}
                      aria-label="Close"
                      className="p-1.5 -mr-1 rounded-lg text-gray-500 hover:bg-gray-100"
                    >
                      <XIcon className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="py-2">
                    {overflow.map(tab => {
                      const Icon = tab.icon;
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          onClick={() => {
                            setActiveTab(tab.id);
                            setShowMoreNav(false);
                          }}
                          className={`w-full flex items-center gap-3 px-4 py-3 text-left ${
                            isActive ? 'bg-emerald-50 text-emerald-700' : 'text-gray-800 hover:bg-gray-50'
                          }`}
                        >
                          <Icon className={`w-5 h-5 ${isActive ? 'text-emerald-600' : 'text-gray-500'}`} />
                          <span className="flex-1 font-medium">{tab.label}</span>
                          {tab.badge != null && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                              {tab.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </>
        );
      })()}

      <main className="max-w-7xl mx-auto px-4 pt-4 pb-24 sm:py-6">
        <Suspense fallback={<LazyFallback />}>
        {activeTab === 'dashboard' && (
          <Dashboard
            stats={stats}
            items={items}
            sales={sales}
            idealRate={idealRate}
            onIdealRateChange={setIdealRate}
            acclimatedRate={acclimatedRate}
            onAcclimatedRateChange={setAcclimatedRate}
            tasks={tasks}
            onSaveTask={saveTask}
            onToggleTask={toggleTask}
            onOpenCalendar={() => setActiveTab('calendar')}
            currentUserId={currentUser.id}
          />
        )}
        {activeTab === 'schedule' && isAdmin && (
          <ScheduleView currentUser={currentUser} showToast={showToast} />
        )}
        {activeTab === 'calendar' && (
          <TasksView
            tasks={tasks}
            onSaveTask={saveTask}
            onDeleteTask={removeTask}
            onToggleTask={toggleTask}
            onAssignTask={assignTask}
            currentUser={currentUser}
            isAdmin={isAdmin}
            users={users}
          />
        )}
        {activeTab === 'plantcare' && (
          <CareCalendarView
            calendars={careCalendars}
            onSave={saveCareCalendar}
            onDelete={deleteCareCalendar}
            onToggleTask={toggleCareTask}
            isAdmin={isAdmin}
          />
        )}
        {activeTab === 'inventory' && (
          <InventoryView
            brand={activeBrand}
            otherBrands={(currentUser.brandIds || []).filter((b) => b !== activeBrand)}
            canTransfer={isAdmin}
            onItemsChanged={async () => { applyItemsFresh(await api.getItems()); }}
            items={filteredItems}
            allItems={items}
            sales={sales}
            varieties={varieties}
            species={species}
            idealRate={idealRate}
            acclimatedRate={acclimatedRate}
            onUpdateSpeciesRate={updateSpeciesRate}
            onDeleteVariety={deleteVariety}
            showToast={showToast}
            onSpeciesChanged={refreshSpecies}
            onManageVarieties={() => {
              setCatalogInitialTab('varieties');
              setShowCatalogModal(true);
            }}
            onExportPalmstreet={() => {
              const result = exportAvailableToPalmstreet(items, varieties, species, idealRate);
              if (!result.ok) {
                showToast(result.reason, 'error');
                return;
              }
              const fromIdeal = result.pricedFromIdeal
                ? ` (${result.pricedFromIdeal} priced from ideal)` : '';
              const missing = result.priceless
                ? ` · ${result.priceless} have no price` : '';
              showToast(`Exported ${result.count} items to Palmstreet CSV${fromIdeal}${missing}`);
            }}
            onAddToSpecies={(speciesRow, sampleItem) => {
              // Seed the add form with this cultivar's variety/name/speciesId
              // and copy a few useful fields from a sample item in the group
              // so cost / source / type don't have to be re-entered.
              setAddPrefill({
                type: sampleItem?.type || DEFAULT_ITEM_TYPE,
                variety: speciesRow?.varietyId
                  ? varieties.find(v => v.id === speciesRow.varietyId)?.name
                  : sampleItem?.variety,
                name: speciesRow?.epithet || sampleItem?.name,
                speciesId: speciesRow?.id || sampleItem?.speciesId || null,
                grossCost: sampleItem?.grossCost ?? sampleItem?.cost ?? '',
                netCost: sampleItem?.netCost ?? '',
                source: sampleItem?.source || '',
                // A consignment sample seeds its seller too — otherwise the
                // follow-up plant would carry the consignor's cost but mint
                // an own-inventory SKU (silent misattribution).
                sellerId: sampleItem?.sellerId ?? null,
              });
              setShowAddModal(true);
            }}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            filterType={filterType}
            setFilterType={setFilterType}
            filterStatus={filterStatus}
            setFilterStatus={setFilterStatus}
            filterSale={filterSale}
            setFilterSale={setFilterSale}
            onEdit={setEditingItem}
            onDelete={deleteItem}
            onConvert={(item) => { setConvertingItem(item); setShowConvertModal(true); }}
            onPrintLabel={(item) => setLabelItems([item])}
            onBulkPrintLabel={(selected) => setLabelItems(selected)}
            onBulkDelete={(ids, clear, onAbort) => {
              if (!isAdmin) {
                showToast('Only admins can delete items', 'error');
                onAbort?.();
                return;
              }
              setConfirmDialog({
                title: `Delete ${ids.length} ${ids.length === 1 ? 'item' : 'items'}?`,
                message: `Move ${ids.length} ${ids.length === 1 ? 'item' : 'items'} to Recently Deleted? They can be restored for 30 days.`,
                confirmLabel: 'Delete',
                danger: true,
                // Scan-to-Delete freezes scanning while the dialog is up;
                // onAbort un-freezes it on Cancel or on a failed delete so
                // the staged list (the operator's record) survives.
                onCancel: () => onAbort?.(),
                onConfirm: async () => {
                  const idSet = new Set(ids);
                  const ok = await saveItems(items.filter(i => !idSet.has(i.id)));
                  if (ok) {
                    showToast(`Deleted ${ids.length} ${ids.length === 1 ? 'item' : 'items'}`);
                    clear?.();
                  } else {
                    onAbort?.();
                  }
                },
              });
            }}
            onBulkRename={async (renames, summary) => {
              // renames: [{ ids, name }] per changed group. Each group is one
              // atomic server-side update. Refresh on success AND failure so a
              // partial cross-group apply (some groups renamed, others not) is
              // reflected and the operator can re-run. Returns true → modal
              // closes only on full success.
              try {
                await api.renameItemNames(renames);
                applyItemsFresh(await api.getItems());
                showToast(`Renamed ${summary.items} ${summary.items === 1 ? 'item' : 'items'} across ${summary.names} ${summary.names === 1 ? 'name' : 'names'}`);
                return true;
              } catch (e) {
                try { applyItemsFresh(await api.getItems()); } catch { /* surface original error */ }
                showToast(e.message || 'Rename failed', 'error');
                return false;
              }
            }}
            onStatusChange={changeItemStatus}
            isAdmin={isAdmin}
          />
        )}
        {activeTab === 'acclimation' && (
          <AcclimationView
            items={items}
            acclimatedRate={acclimatedRate}
            onStatusChange={changeItemStatus}
            onItemsChanged={async () => { applyItemsFresh(await api.getItems()); }}
            setConfirmDialog={setConfirmDialog}
            showToast={showToast}
          />
        )}
        {activeTab === 'forsale' && (
          <ForSaleView
            items={items}
            sales={sales}
            isBae={activeBrand === 'bae'}
            isAdmin={isAdmin}
            showToast={showToast}
            onItemsMerged={mergeItems}
            onPrintLabels={(its) => { if (its.length) { setLabelPrefer('code'); setLabelItems(its); } }}
            onSaveSale={async (data) => {
              try {
                await api.upsertSales([data]);
                const fresh = await api.getSales();
                setSales([...fresh].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)));
                showToast('Sale event created');
                return true;
              } catch (e) {
                showToast(e.message || 'Failed to create the event', 'error');
                return false;
              }
            }}
          />
        )}
        {activeTab === 'sales' && (
          <SalesView
            sales={sales}
            items={items}
            isAdmin={isAdmin}
            showToast={showToast}
            activeBrand={activeBrand}
            sellers={sellers}
            varieties={varieties}
            species={species}
            onManageSellers={() => setShowSellers(true)}
            onSellerSettlement={(sale) => setSellerSettlement({ sale })}
            onIntakeSeller={intakeSellerPlants}
            species={species}
            onReloadSellers={reloadSellers}
            onPrintLabels={(labels) => { if (labels.length) setLabelItems(labels); }}
            onStageItems={async (updates) => {
              // Functional updater so rapid back-to-back quick-add scans
              // compose instead of overwriting each other (each call merging a
              // stale `items` closure would drop the prior scan's staging).
              // Persist the exact partial patches — the server does a partial
              // UPDATE for rows that already have an id, so only these columns
              // change. On failure, resync from the server and rethrow so the
              // caller (PreSaleTab) rolls back its optimistic override.
              setItems(prev => {
                const m = new Map(updates.map(u => [u.id, u]));
                return prev.map(i => (m.has(i.id) ? { ...i, ...m.get(i.id) } : i));
              });
              try {
                await api.upsertItems(updates);
              } catch (e) {
                try { applyItemsFresh(await api.getItems()); } catch { /* keep optimistic merge */ }
                throw e;
              }
            }}
            onItemsChanged={async () => {
              const fresh = await api.getItems();
              applyItemsFresh(fresh);
            }}
            onCreate={() => setShowSaleModal(true)}
            onEdit={(sale) => setEditingSale(sale)}
            onBuildLineup={(sale) => { setLineupSale(sale); setShowLineupBuilder(true); }}
            onExportCsv={async (sale) => {
              const result = exportPalmstreetCsv(sale, items);
              if (!result.ok) { showToast(result.reason, 'error'); return; }
              try {
                await api.upsertSales([{ id: sale.id, exportedAt: new Date().toISOString() }]);
                const fresh = await api.getSales();
                setSales([...fresh].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)));
                showToast(`Exported ${result.count} lots`);
              } catch (e) {
                showToast(e.message || 'Failed to record export', 'error');
              }
            }}
            onValidateSales={async () => {
              // Fresh show list first: Validate Sales finds a SKU-less line's
              // plant by its lineup number in the newest show, so a show
              // created on another device since this page loaded must be in it.
              try {
                const fresh = await api.getSales();
                setSales([...fresh].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)));
              } catch { /* the modal still opens; unknown shows block a guess */ }
              setShowValidateSales(true);
            }}
            onValidateTikTok={() => setShowValidateTikTok(true)}
            onStartLiveScan={() => setShowLiveScan(true)}
            onGoLive={(sale) => setLiveSale(sale)}
            onEvaluateSale={(sale) => setSaleEval({ sale, mode: 'evaluate' })}
            onViewReport={(sale) => setSaleEval({ sale, mode: 'report' })}
            evalVersion={evalVersion}
            evalSaleIds={evalSaleIds}
            onSendToPacking={async (sale) => {
              try {
                await api.upsertSales([{ id: sale.id, status: 'packing' }]);
                const fresh = await api.getSales();
                setSales([...fresh].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)));
                showToast(`${sale.name} sent to Shipping`);
                setActiveTab('packing');
              } catch (e) {
                showToast(e.message || 'Failed to send to packing', 'error');
              }
            }}
            onDelete={(id) => {
              if (!isAdmin) {
                showToast('Only admins can delete sale events', 'error');
                return;
              }
              const sale = sales.find(s => s.id === id);
              setConfirmDialog({
                title: 'Delete sale event?',
                message: `Delete "${sale?.name || 'this sale'}"? All items assigned will be unassigned from it (items themselves won't be deleted).`,
                confirmLabel: 'Delete',
                danger: true,
                onConfirm: () => {
                  saveSales(sales.filter(s => s.id !== id));
                  saveItems(items.map(i => i.saleId === id ? { ...i, saleId: null, lotNumber: null } : i));
                  showToast('Sale deleted');
                },
              });
            }}
          />
        )}
        {activeTab === 'packing' && (
          <PackingView
            inventoryItems={items}
            sales={sales}
            isAdmin={isAdmin}
            settingsVersion={shippingSettingsVersion}
            onRefreshItems={async () => {
              const fresh = await api.getItems();
              applyItemsFresh(fresh);
            }}
            onSyncShopify={shopifyOn ? async () => {
              const r = await api.poolSync({ force: true, ordersOnly: true });
              if (r?.orders?.changedIds?.length) applyItemsFresh(await api.getItems());
              return r;
            } : null}
            setConfirmDialog={setConfirmDialog}
            onPrintBoxLabels={(boxes) => setBoxLabelBoxes(boxes)}
            onPrintItemLabels={(items) => setLabelItems(items)}
            onTogglePacked={async (itemId, packed) => {
              // Per-item pack toggle. packed=true stamps packedAt with
              // the current time so the operator can see when it was
              // packed; packed=false clears it. Status stays 'sold'
              // through this flow — Mark shipped is the only thing
              // that flips status.
              try {
                const packedAt = packed ? new Date().toISOString() : null;
                await api.upsertItems([{ id: itemId, packedAt }]);
                const fresh = await api.getItems();
                applyItemsFresh(fresh);
              } catch (e) {
                showToast(e.message || 'Pack toggle failed', 'error');
              }
            }}
            onDeleteAllOpenBoxes={async () => {
              // "Open box" = at least one item still 'sold' (not shipped).
              // Revert each still-'sold' matched item back to 'listed' and
              // clear sale/buyer/shipment fields so the item is re-saleable.
              // Soft-delete unmatched placeholder rows (lotKind='unmatched')
              // since there's nothing to revert them to. Items already
              // shipped within a partially-shipped box are left alone.
              try {
                const candidates = items.filter(i =>
                  !i.deletedAt &&
                  i.status === 'sold' &&
                  i.shipmentBoxId,
                );
                const matched = candidates.filter(i => i.lotKind !== 'unmatched');
                const unmatched = candidates.filter(i => i.lotKind === 'unmatched');
                const updates = matched.map(i => ({
                  id: i.id,
                  status: 'listed',
                  salePrice: null,
                  soldAt: null,
                  buyer: null,
                  buyerUsername: null,
                  buyerAddress: null,
                  shipmentBoxId: null,
                  shipmentCarrier: null,
                  orderId: null,
                  orderDate: null,
                  // Back on the bench: not packed or shipped (a plant re-sold later
                  // must land in its next box unpacked).
                  packedAt: null,
                  shippedAt: null,
                }));
                if (updates.length > 0) await api.upsertItems(updates);
                // Hard-delete unmatched placeholders — they reserve their
                // deterministic UNMATCHED-... SKU even while soft-deleted,
                // which would block a re-upload of the same orders file.
                if (unmatched.length > 0) await api.purgeItems(unmatched.map(i => i.id));
                const fresh = await api.getItems();
                applyItemsFresh(fresh);
                showToast(
                  `Reverted ${matched.length} item${matched.length === 1 ? '' : 's'} to listed${
                    unmatched.length > 0 ? ` · purged ${unmatched.length} placeholder${unmatched.length === 1 ? '' : 's'}` : ''
                  }`,
                );
              } catch (e) {
                showToast(e.message || 'Delete failed', 'error');
              }
            }}
            onDeleteBox={async (boxId) => {
              // Per-box delete. Same revert/purge semantics as the
              // "Delete all open boxes" action, scoped to one
              // shipmentBoxId. Already-shipped items inside the box
              // (e.g. a partially-shipped box) are left alone — only
              // still-'sold' items get reverted or purged.
              try {
                const candidates = items.filter(i =>
                  !i.deletedAt &&
                  i.status === 'sold' &&
                  i.shipmentBoxId === boxId,
                );
                const matched = candidates.filter(i => i.lotKind !== 'unmatched');
                const unmatched = candidates.filter(i => i.lotKind === 'unmatched');
                const updates = matched.map(i => ({
                  id: i.id,
                  status: 'listed',
                  salePrice: null,
                  soldAt: null,
                  buyer: null,
                  buyerUsername: null,
                  buyerAddress: null,
                  shipmentBoxId: null,
                  shipmentCarrier: null,
                  orderId: null,
                  orderDate: null,
                  // Back on the bench: not packed or shipped (a plant re-sold later
                  // must land in its next box unpacked).
                  packedAt: null,
                  shippedAt: null,
                }));
                if (updates.length > 0) await api.upsertItems(updates);
                if (unmatched.length > 0) await api.purgeItems(unmatched.map(i => i.id));
                const fresh = await api.getItems();
                applyItemsFresh(fresh);
                showToast(
                  `Box deleted · reverted ${matched.length} item${matched.length === 1 ? '' : 's'}${
                    unmatched.length > 0 ? ` + purged ${unmatched.length} placeholder${unmatched.length === 1 ? '' : 's'}` : ''
                  }`,
                );
              } catch (e) {
                showToast(e.message || 'Delete box failed', 'error');
              }
            }}
            onDeleteBoxes={async (boxIds) => {
              // Batched per-box delete — used by the "Delete duplicates"
              // cleanup. Same revert/purge semantics as onDeleteBox, applied
              // across several boxes in one round-trip + one refresh. Only
              // still-'sold' items are touched; shipped items are left alone.
              try {
                const set = new Set(boxIds);
                const candidates = items.filter(i =>
                  !i.deletedAt &&
                  i.status === 'sold' &&
                  set.has(i.shipmentBoxId),
                );
                const matched = candidates.filter(i => i.lotKind !== 'unmatched');
                const unmatched = candidates.filter(i => i.lotKind === 'unmatched');
                const updates = matched.map(i => ({
                  id: i.id,
                  status: 'listed',
                  salePrice: null,
                  soldAt: null,
                  buyer: null,
                  buyerUsername: null,
                  buyerAddress: null,
                  shipmentBoxId: null,
                  shipmentCarrier: null,
                  orderId: null,
                  orderDate: null,
                  // Back on the bench: not packed or shipped (a plant re-sold later
                  // must land in its next box unpacked).
                  packedAt: null,
                  shippedAt: null,
                }));
                if (updates.length > 0) await api.upsertItems(updates);
                if (unmatched.length > 0) await api.purgeItems(unmatched.map(i => i.id));
                const fresh = await api.getItems();
                applyItemsFresh(fresh);
                showToast(
                  `Deleted ${set.size} duplicate box${set.size === 1 ? '' : 'es'} · reverted ${matched.length} item${matched.length === 1 ? '' : 's'}${
                    unmatched.length > 0 ? ` + purged ${unmatched.length} placeholder${unmatched.length === 1 ? '' : 's'}` : ''
                  }`,
                );
              } catch (e) {
                showToast(e.message || 'Delete duplicates failed', 'error');
              }
            }}
            onShipBox={async (saleId, itemIds) => {
              try {
                const now = new Date().toISOString();
                const shipUpdates = itemIds.map(id => ({ id, status: 'shipped', shippedAt: now }));
                await api.upsertItems(shipUpdates);
                const freshItems = await api.getItems();
                applyItemsFresh(freshItems);

                // If every sale lot for this event is now shipped, close the sale.
                const sorted = freshItems.filter(i => !i.deletedAt);
                const saleLots = sorted.filter(i => i.saleId === saleId && i.lotKind !== 'giveaway');
                const allShipped = saleLots.length > 0 && saleLots.every(i => ['shipped', 'delivered'].includes(i.status));
                if (allShipped) {
                  await api.upsertSales([{ id: saleId, status: 'closed', closedAt: now }]);
                  const freshSales = await api.getSales();
                  setSales([...freshSales].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)));
                  showToast('All boxes shipped — sale closed');
                } else {
                  showToast(`Marked ${itemIds.length} ${itemIds.length === 1 ? 'item' : 'items'} shipped`);
                }
              } catch (e) {
                showToast(e.message || 'Ship failed', 'error');
              }
            }}
            onUnshipBox={async (saleId, itemIds) => {
              // Reverse of onShipBox: move a fully-shipped box back to Ready.
              // Items return to 'sold' with the ship date cleared; the tracking
              // number and label PDF stay attached. If shipping had closed the
              // sale, reopen it so the box isn't stranded under a closed sale.
              try {
                const updates = itemIds.map(id => ({ id, status: 'sold', shippedAt: null }));
                await api.upsertItems(updates);
                const freshItems = await api.getItems();
                applyItemsFresh(freshItems);

                const sale = sales.find(s => s.id === saleId);
                if (sale && sale.status === 'closed') {
                  await api.upsertSales([{ id: saleId, status: 'packing', closedAt: null }]);
                  const freshSales = await api.getSales();
                  setSales([...freshSales].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)));
                  showToast(`Moved ${itemIds.length} ${itemIds.length === 1 ? 'item' : 'items'} back to Ready — sale reopened`);
                } else {
                  showToast(`Moved ${itemIds.length} ${itemIds.length === 1 ? 'item' : 'items'} back to Ready`);
                }
              } catch (e) {
                showToast(e.message || 'Unship failed', 'error');
              }
            }}
          />
        )}
        {activeTab === 'purchasing' && (
          <PurchasingView
            varieties={varieties}
            species={species}
            showToast={showToast}
            onOpenOrders={() => setActiveTab('wholesale')}
            onSpeciesChanged={refreshSpecies}
          />
        )}
        {/* Wholesale orders — the dedicated home for handling an incoming
            order end to end: import the supplier's list, watch the packer's
            receiving progress, resolve drafts/discrepancies. Promoted out of
            Purchase → Orders so it's one tap from anywhere. */}
        {activeTab === 'wholesale' && (
          <OrdersPane
            varieties={varieties}
            species={species}
            isAdmin={isAdmin}
            showToast={showToast}
            setConfirmDialog={setConfirmDialog}
            onSpeciesChanged={refreshSpecies}
            onItemsChanged={async () => {
              const fresh = await api.getItems();
              applyItemsFresh(fresh);
            }}
          />
        )}
        {activeTab === 'financial' && (
          <FinancialView
            items={items}
            sales={sales}
            onApplyRefunds={async (updates) => {
              try {
                await api.upsertItems(updates);
                const fresh = await api.getItems();
                applyItemsFresh(fresh);
                showToast(`Synced ${updates.length} refund${updates.length === 1 ? '' : 's'}`);
              } catch (e) {
                showToast(e.message || 'Refund sync failed', 'error');
              }
            }}
          />
        )}
        {activeTab === 'trash' && (
          <RecentlyDeletedView
            deletedItems={deletedItems}
            isAdmin={isAdmin}
            onRestore={async (ids) => {
              try {
                await api.restoreItems(ids);
                const fresh = await api.getItems();
                applyItemsFresh(fresh);
                showToast(`Restored ${ids.length} ${ids.length === 1 ? 'item' : 'items'}`);
              } catch (e) {
                showToast(e.message || 'Restore failed', 'error');
              }
            }}
            onPurge={(ids) => {
              if (!isAdmin) {
                showToast('Only admins can permanently delete items', 'error');
                return;
              }
              setConfirmDialog({
                title: `Delete ${ids.length} ${ids.length === 1 ? 'item' : 'items'} forever?`,
                message: 'This cannot be undone. The items will be permanently removed from the database.',
                confirmLabel: 'Delete forever',
                danger: true,
                onConfirm: async () => {
                  try {
                    await api.purgeItems(ids);
                    const fresh = await api.getItems();
                    applyItemsFresh(fresh);
                    showToast(`Purged ${ids.length} ${ids.length === 1 ? 'item' : 'items'}`);
                  } catch (e) {
                    showToast(e.message || 'Purge failed', 'error');
                  }
                },
              });
            }}
          />
        )}
        {activeTab === 'users' && isAdmin && (
          <UsersView
            currentUser={currentUser}
            setConfirmDialog={setConfirmDialog}
            showToast={showToast}
          />
        )}
        {activeTab === 'bae-landing' && isAdmin && activeBrand === 'bae' && (
          <BaeLandingEditor showToast={showToast} />
        )}
        {activeTab === 'bae-loyalty' && isAdmin && activeBrand === 'bae' && (
          <LoyaltyAdmin showToast={showToast} />
        )}
        {activeTab === 'bae-video' && activeBrand === 'bae' && (
          <BaeVideoStudio />
        )}
        </Suspense>
      </main>

      <Suspense fallback={<LazyFallback />}>
      {showAddModal && (
        <ItemFormModal
          title={addPrefill?.name ? `Add ${addPrefill.name}` : 'Add New SKU'}
          item={addPrefill}
          sales={sales}
          sellers={sellers}
          existingItems={items}
          idealRate={idealRate}
          varieties={varieties}
          species={species}
          onCreateVariety={addVariety}
          onCreateSpecies={addSpecies}
          onSave={(data) => {
            addItem(data);
            setShowAddModal(false);
            setAddPrefill(null);
          }}
          onClose={() => { setShowAddModal(false); setAddPrefill(null); }}
        />
      )}
      {editingItem && (
        <ItemFormModal
          title="Edit SKU"
          sales={sales}
          item={editingItem}
          existingItems={items}
          idealRate={idealRate}
          varieties={varieties}
          species={species}
          onCreateVariety={addVariety}
          onCreateSpecies={addSpecies}
          onSave={(data) => { updateItem(editingItem.id, data); setEditingItem(null); }}
          onClose={() => setEditingItem(null)}
        />
      )}
      {showConvertModal && convertingItem && (
        <ConvertModal
          item={convertingItem}
          existingItems={items}
          varieties={varieties}
          species={species}
          onCreateVariety={addVariety}
          onCreateSpecies={addSpecies}
          onConvert={(data) => { convertToPlant(convertingItem.id, data); setShowConvertModal(false); setConvertingItem(null); }}
          onClose={() => { setShowConvertModal(false); setConvertingItem(null); }}
        />
      )}
      {showBulkModal && (
        <BulkImportModal
          varieties={varieties}
          species={species}
          onCreateVariety={addVariety}
          onCreateSpecies={addSpecies}
          onImport={async (newItems) => {
            try {
              const clean = newItems.map(({ id: _id, createdAt: _createdAt, createdBy: _createdBy, modifiedAt: _modifiedAt, modifiedBy: _modifiedBy, ...rest }) => ({
                ...rest,
                status: rest.status || 'available',
              }));
              // The server returns the ids it assigned to this batch, so we can
              // identify exactly these rows — immune to a concurrent insert or
              // restore on another device that an id-diff would sweep in.
              const result = await api.upsertItems(clean);
              const idSet = new Set(result?.insertedIds || []);
              const fresh = await api.getItems();
              applyItemsFresh(fresh);
              setShowBulkModal(false);
              // Sort by the numeric SKU suffix so the displayed range is the
              // true low–high (the whole batch shares one createdAt, and the
              // API returns rows in arbitrary order).
              const skuSuffix = (sku) => {
                const m = String(sku || '').match(/(\d+)\s*$/);
                return m ? parseInt(m[1], 10) : 0;
              };
              const imported = fresh
                .filter(f => idSet.has(f.id))
                .sort((a, b) => skuSuffix(a.sku) - skuSuffix(b.sku));
              if (imported.length) {
                const skuRange = imported.length === 1
                  ? imported[0].sku
                  : `${imported[0].sku} – ${imported[imported.length - 1].sku}`;
                setImportSummary({ items: imported, skuRange });
              } else {
                showToast(`Imported ${clean.length} items`);
              }
            } catch (e) {
              showToast(e.message || 'Import failed', 'error');
            }
          }}
          onClose={() => setShowBulkModal(false)}
        />
      )}
      {showSaleModal && (
        <SaleFormModal
          isBae={activeBrand === 'bae'}
          onSave={async (data) => {
            try {
              await api.upsertSales([data]);
              const fresh = await api.getSales();
              setSales([...fresh].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)));
              showToast('Sale event created');
              setShowSaleModal(false);
            } catch (e) {
              showToast(e.message || 'Failed to create sale', 'error');
            }
          }}
          onClose={() => setShowSaleModal(false)}
        />
      )}
      {showLineupBuilder && lineupSale && (
        <LineupBuilder
          sale={lineupSale}
          items={items}
          onSave={(updates) => {
            const updateMap = new Map(updates.map(u => [u.id, u]));
            const newItems = items.map(i => {
              if (updateMap.has(i.id)) {
                const u = updateMap.get(i.id);
                return { ...i, saleId: u.saleId, lotNumber: u.lotNumber, lotKind: u.lotKind };
              }
              return i;
            });
            saveItems(newItems);
            showToast(`Lineup saved for ${lineupSale.name}`);
            setShowLineupBuilder(false);
            setLineupSale(null);
          }}
          onClose={() => { setShowLineupBuilder(false); setLineupSale(null); }}
        />
      )}
      {liveSale && (
        <LiveModal
          sale={liveSale}
          items={items}
          species={species}
          onClose={() => setLiveSale(null)}
          setConfirmDialog={setConfirmDialog}
          isAdmin={isAdmin}
          activeBrand={activeBrand}
          showToast={showToast}
        />
      )}
      {showLiveScan && (
        <LiveScanModal
          items={items}
          varieties={varieties}
          species={species}
          idealRate={idealRate}
          onClose={() => setShowLiveScan(false)}
          isAdmin={isAdmin}
          activeBrand={activeBrand}
          showToast={showToast}
          canTransfer={isAdmin && (currentUser.brandIds || []).some((b) => b !== activeBrand)}
          onItemsChanged={async () => { applyItemsFresh(await api.getItems()); }}
        />
      )}
      {showValidateSales && (
        <SalesUploadModal
          items={items}
          sales={sales}
          onApply={async (updates) => {
            try {
              await api.upsertItems(updates);
              const fresh = await api.getItems();
              applyItemsFresh(fresh);
              showToast(`Marked ${updates.length} ${updates.length === 1 ? 'item' : 'items'} sold`);
              setShowValidateSales(false);
            } catch (e) {
              showToast(e.message || 'Apply failed', 'error');
            }
          }}
          onClose={() => setShowValidateSales(false)}
        />
      )}
      {showValidateTikTok && (
        <SalesUploadModal
          platform="tiktok"
          items={items}
          onApply={async (updates) => {
            try {
              await api.upsertItems(updates);
              const fresh = await api.getItems();
              applyItemsFresh(fresh);
              showToast(`Marked ${updates.length} ${updates.length === 1 ? 'item' : 'items'} sold`);
              setShowValidateTikTok(false);
            } catch (e) {
              showToast(e.message || 'Apply failed', 'error');
            }
          }}
          onClose={() => setShowValidateTikTok(false)}
        />
      )}
      {saleEval && (
        <SaleEvalModal
          sale={saleEval.sale}
          items={items}
          mode={saleEval.mode}
          showToast={showToast}
          onGenerated={(saleId) => {
            setEvalVersion(v => v + 1);
            setEvalSaleIds(s => { const n = new Set(s); n.add(saleId); return n; });
          }}
          onClose={() => setSaleEval(null)}
        />
      )}
      {showSellers && (
        <SellersModal
          sellers={sellers}
          isAdmin={isAdmin}
          onChanged={reloadSellers}
          showToast={showToast}
          onClose={() => setShowSellers(false)}
        />
      )}
      {sellerSettlement && (
        <SellerSettlementModal
          sale={sellerSettlement.sale}
          items={items}
          sellers={sellers}
          onClose={() => setSellerSettlement(null)}
        />
      )}
      {editingSale && (
        <SaleFormModal
          initial={editingSale}
          isBae={activeBrand === 'bae'}
          onSave={async (data) => {
            try {
              await api.upsertSales([data]);
              const fresh = await api.getSales();
              setSales([...fresh].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)));
              showToast('Sale event updated');
              setEditingSale(null);
            } catch (e) {
              showToast(e.message || 'Failed to update sale', 'error');
            }
          }}
          onClose={() => setEditingSale(null)}
        />
      )}
      {showCatalogModal && (
        <CatalogModal
          varieties={varieties}
          species={species}
          items={items}
          isAdmin={isAdmin}
          initialTab={catalogInitialTab}
          onVarietiesChange={setVarieties}
          onSpeciesChange={setSpecies}
          onMergeSpecies={async (fromId, intoId) => {
            // Combine two species, then refresh both species and items (the
            // merge re-points item.speciesId + name server-side).
            const result = await api.mergeSpecies({ fromId, intoId });
            const [freshSpecies, freshItems] = await Promise.all([api.getSpecies(), api.getItems()]);
            setSpecies([...freshSpecies].sort((a, b) => a.epithet.localeCompare(b.epithet)));
            applyItemsFresh(freshItems);
            return result;
          }}
          onItemsRefresh={async () => applyItemsFresh(await api.getItems())}
          onClose={() => setShowCatalogModal(false)}
          showToast={showToast}
          setConfirmDialog={setConfirmDialog}
        />
      )}
      {showChangePassword && (
        <ChangePasswordModal
          user={currentUser}
          onClose={() => setShowChangePassword(false)}
          onSuccess={() => {
            setShowChangePassword(false);
            showToast('Password changed');
          }}
        />
      )}
      {showShippingSettings && (
        <ShippingSettingsModal
          onClose={() => setShowShippingSettings(false)}
          onSaved={() => setShippingSettingsVersion(v => v + 1)}
        />
      )}

      {toast && (
        <div className={`fixed bottom-4 right-4 px-4 py-2 rounded-lg shadow-lg text-white text-sm z-50 ${
          toast.type === 'error' ? 'bg-red-600' : 'bg-gray-900'
        }`}>
          {toast.msg}
        </div>
      )}

      {/* Import summary — rendered BEFORE confirmDialog so the Undo
          confirmation stacks above it. */}
      {importSummary && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setImportSummary(null)}>
          <div className="bg-white rounded-xl w-full max-w-sm overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="p-5">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-full bg-emerald-100 flex items-center justify-center flex-shrink-0">
                  <Check className="w-5 h-5 text-emerald-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-gray-900">
                    Imported {importSummary.items.length} {importSummary.items.length === 1 ? 'item' : 'items'}
                  </h3>
                  <p className="text-sm text-gray-600 mt-1 font-mono truncate">{importSummary.skuRange}</p>
                  <p className="text-xs text-gray-500 mt-1">Print labels for the new SKUs, or undo the whole import.</p>
                </div>
              </div>
            </div>
            <div className="bg-gray-50 px-5 py-3 flex flex-wrap items-center justify-end gap-2">
              {isAdmin && (
                <button
                  onClick={() => {
                    const imported = importSummary.items;
                    const n = imported.length;
                    setConfirmDialog({
                      title: `Undo import of ${n} ${n === 1 ? 'item' : 'items'}?`,
                      message: `Move all ${n} just-imported ${n === 1 ? 'item' : 'items'} to Recently Deleted? They can be restored for 30 days. Any new varieties or species the import created are kept.`,
                      confirmLabel: 'Undo import',
                      danger: true,
                      onConfirm: async () => {
                        try {
                          await api.deleteItems(imported.map(i => i.id));
                          const fresh = await api.getItems();
                          applyItemsFresh(fresh);
                          showToast(`Import undone — ${n} ${n === 1 ? 'item' : 'items'} removed`);
                          setImportSummary(null);
                        } catch (e) {
                          showToast(e.message || 'Could not undo import', 'error');
                        }
                      },
                    });
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 text-sm text-red-700 bg-white border border-red-300 hover:bg-red-50 rounded-lg mr-auto"
                >
                  <RotateCcw className="w-4 h-4" /> Undo import
                </button>
              )}
              <button
                onClick={() => { setLabelItems(importSummary.items); setImportSummary(null); }}
                className="flex items-center gap-1.5 px-4 py-2 text-sm text-gray-700 bg-white border border-gray-300 hover:bg-gray-100 rounded-lg"
              >
                <Printer className="w-4 h-4" /> Print labels
              </button>
              <button
                onClick={() => setImportSummary(null)}
                className="px-4 py-2 text-sm text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDialog && (
        <ConfirmDialog
          {...confirmDialog}
          onConfirm={() => { confirmDialog.onConfirm(); setConfirmDialog(null); }}
          onCancel={() => { confirmDialog.onCancel?.(); setConfirmDialog(null); }}
        />
      )}

      {boxLabelBoxes && boxLabelBoxes.length > 0 && (
        <BoxLabelSheet boxes={boxLabelBoxes} onClose={() => setBoxLabelBoxes(null)} showToast={showToast} />
      )}
      {labelItems && labelItems.length > 0 && (
        <LabelSheet items={labelItems} sellers={sellers} sales={sales} prefer={labelPrefer} onClose={() => { setLabelItems(null); setLabelPrefer('lot'); }} showToast={showToast} />
      )}
      </Suspense>

      {addSummary && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setAddSummary(null)}>
          <div className="bg-white rounded-xl w-full max-w-sm overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="p-5">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-full bg-emerald-100 flex items-center justify-center flex-shrink-0">
                  <Check className="w-5 h-5 text-emerald-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-gray-900">{addSummary.title}</h3>
                  {addSummary.detail && (
                    <p className="text-sm text-gray-600 mt-1 font-mono truncate">{addSummary.detail}</p>
                  )}
                </div>
              </div>
            </div>
            <div className="bg-gray-50 px-5 py-3 flex justify-end gap-2">
              <button
                onClick={() => { setLabelItems(addSummary.items); setAddSummary(null); }}
                className="flex items-center gap-1.5 px-4 py-2 text-sm text-gray-700 bg-white border border-gray-300 hover:bg-gray-100 rounded-lg"
              >
                <Printer className="w-4 h-4" /> Print labels
              </button>
              <button
                onClick={() => setAddSummary(null)}
                className="px-4 py-2 text-sm text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
