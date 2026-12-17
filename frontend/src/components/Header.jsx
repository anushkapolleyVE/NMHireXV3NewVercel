import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import ClaimNotifications from './ClaimNotifications';

// Inline SVG icons (no icon library is installed in this project).
const ICONS = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
    </>
  ),
  send: (
    <>
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  alert: (
    <>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </>
  ),
  message: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  bell: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l4 2" />
    </>
  ),
  chat: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  logout: (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
    </>
  ),
};

function Icon({ name, className = 'size-4' }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

const ITEM_BASE =
  'flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors xl:px-3';
const ACTIVE_CLASS = `${ITEM_BASE} bg-slate-800 text-white ring-1 ring-slate-700`;
const INACTIVE_CLASS = `${ITEM_BASE} text-slate-400 hover:bg-slate-800/60 hover:text-white`;

export default function Header({ showNav = true, wide = false }) {
  const location = useLocation();
  const navigate = useNavigate();
  const isAdmin = sessionStorage.getItem('userRole') === 'ADMIN';
  const [userName, setUserName] = useState('User');
  const [openMenu, setOpenMenu] = useState(null);
  const navRef = useRef(null);

  useEffect(() => {
    const name = sessionStorage.getItem('userName');
    if (name) {
      setUserName(name);
    }
  }, []);

  // Close any open dropdown when the route changes.
  useEffect(() => {
    setOpenMenu(null);
  }, [location.pathname]);

  // Close the dropdown on outside click or Escape.
  useEffect(() => {
    if (!openMenu) return undefined;
    const handleClick = (e) => {
      if (navRef.current && !navRef.current.contains(e.target)) setOpenMenu(null);
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openMenu]);

  const firstLetter = userName ? userName.charAt(0).toUpperCase() : 'U';

  const navItems = [
    { name: 'Dashboard', path: '/dashboard', icon: 'dashboard' },
    {
      name: 'Outreach',
      icon: 'send',
      children: [
        { name: 'Send Outreach', path: '/outreach/send', icon: 'send' },
        { name: 'Pending Outreach', path: '/outreach/pending', icon: 'clock' },
        { name: 'Failed Outreach', path: '/outreach/failed', icon: 'alert' },
        { name: 'Outreach Responses', path: '/outreach', icon: 'message' },
      ],
    },
    { name: 'Candidates', path: '/candidates', icon: 'users' },
    { name: 'Updates', path: '/updates', icon: 'bell' },
    { name: 'Contact History', path: '/contact-history', icon: 'history', adminOnly: true },
    { name: 'Users', path: '/users', icon: 'users', adminOnly: true },
    { name: 'WhatsApp Gateway', path: '/whatsapp-gateway', icon: 'chat', adminOnly: true, statusDot: true },
  ].filter((item) => isAdmin || !item.adminOnly);

  const handleSignOut = () => {
    ['accessToken', 'userId', 'userName', 'userEmail', 'userRole'].forEach((key) => sessionStorage.removeItem(key));
    navigate('/');
  };

  return (
    <header className="relative z-20 animate-slide-up opacity-0-init">
      <div className={`mx-auto ${wide ? 'max-w-[1600px]' : 'max-w-7xl'} px-5 pt-6 sm:px-8`}>
        <div className="glass-dark flex items-center justify-between gap-4 rounded-2xl px-5 py-3">
          <Link to="/dashboard" className="flex shrink-0 items-center gap-2.5 group">
            <span className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-brand to-accent font-display text-sm font-bold text-white shadow-[0_0_12px_rgba(59,130,246,0.45)]">
              N
            </span>
            <span className="whitespace-nowrap font-display text-lg font-bold tracking-tight text-white group-hover:text-brand-soft transition-colors">
              NM-HireX
            </span>
            {!showNav && (
              <span className="hidden whitespace-nowrap rounded-full bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-300 ring-1 ring-slate-700 sm:inline">
                Recruiter OS
              </span>
            )}
          </Link>

          {showNav && (
            <nav
              ref={navRef}
              className="hidden min-w-0 flex-1 items-center justify-center gap-0.5 md:flex"
            >
              {navItems.map((item) => {
                if (item.children) {
                  const isOpen = openMenu === item.name;
                  const isActive = item.children.some((child) => location.pathname === child.path);
                  return (
                    <div key={item.name} className="relative">
                      <button
                        type="button"
                        onClick={() => setOpenMenu(isOpen ? null : item.name)}
                        aria-haspopup="menu"
                        aria-expanded={isOpen}
                        className={isActive || isOpen ? ACTIVE_CLASS : INACTIVE_CLASS}
                      >
                        <Icon name={item.icon} />
                        <span className="hidden xl:inline">{item.name}</span>
                        <Icon
                          name="chevronDown"
                          className={`size-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                        />
                      </button>

                      {isOpen && (
                        <div
                          role="menu"
                          className="absolute left-0 top-full z-30 mt-2 min-w-[220px] rounded-xl bg-slate-900/95 p-1.5 shadow-xl ring-1 ring-slate-700 backdrop-blur"
                        >
                          {item.children.map((child) => {
                            const childActive = location.pathname === child.path;
                            return (
                              <Link
                                key={child.path}
                                to={child.path}
                                role="menuitem"
                                onClick={() => setOpenMenu(null)}
                                className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                                  childActive
                                    ? 'bg-slate-700/70 text-white'
                                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                                }`}
                              >
                                <Icon name={child.icon} />
                                {child.name}
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    title={item.name}
                    className={location.pathname === item.path ? ACTIVE_CLASS : INACTIVE_CLASS}
                  >
                    <Icon name={item.icon} />
                    <span className="hidden xl:inline">{item.name}</span>
                    {item.statusDot && <span className="size-1.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]" />}
                  </Link>
                );
              })}
            </nav>
          )}

          <div className="flex shrink-0 items-center gap-3">
            {showNav ? (
              <>
                {!isAdmin && <ClaimNotifications />}
                <div className="hidden items-center gap-2.5 border-l border-slate-700/70 pl-3 sm:flex">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand to-accent text-xs font-bold text-white shadow-[0_0_10px_rgba(59,130,246,0.4)]">
                    {firstLetter}
                  </span>
                  <div className="hidden leading-tight xl:block">
                    <div className="max-w-[140px] truncate whitespace-nowrap text-[13px] font-semibold text-white">{userName}</div>
                    <div className="whitespace-nowrap text-[11px] text-slate-400">{isAdmin ? 'Administrator' : 'Recruiter'}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  title="Sign out"
                  className="flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] font-medium text-slate-400 ring-1 ring-slate-700 transition-colors hover:bg-slate-800 hover:text-white"
                >
                  <Icon name="logout" className="size-4" />
                  <span className="hidden lg:inline">Sign out</span>
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2.5 rounded-full bg-slate-800/80 px-3 py-1.5 ring-1 ring-slate-700">
                <span className="relative flex size-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75"></span>
                  <span className="relative inline-flex rounded-full size-2.5 bg-accent"></span>
                </span>
                <span className="text-xs font-semibold text-slate-300">Platform online</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
