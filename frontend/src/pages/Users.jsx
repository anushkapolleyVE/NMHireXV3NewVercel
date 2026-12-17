import { useEffect, useState } from 'react';
import Header from '../components/Header';
import { getAdminUsers, setUserActive } from '../utils/api';

// Admin page: every registered user, with a switch to let them log in (Active) or block them (Inactive)
export default function Users() {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('all');
  const [savingId, setSavingId] = useState(null);
  const myId = sessionStorage.getItem('userId');

  useEffect(() => {
    getAdminUsers().then(setUsers).catch(err => setError(err.message));
  }, []);

  const toggle = async (user) => {
    const next = !user.is_active;
    if (!next && !window.confirm(`Make ${user.name} inactive? They will be logged out and cannot log in until you activate them again.`)) return;
    setSavingId(user.id);
    setError('');
    try {
      const saved = await setUserActive(user.id, next);
      setUsers(prev => prev.map(u => (u.id === saved.id ? saved : u)));
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  };

  const list = users || [];
  const activeCount = list.filter(u => u.is_active).length;
  const query = search.trim().toLowerCase();
  const shown = list.filter(u => (show === 'all' || (show === 'active') === u.is_active)
    && (!query || [u.name, u.email, u.role].some(v => String(v ?? '').toLowerCase().includes(query))));

  const tabs = [
    { key: 'all', label: `All (${list.length})` },
    { key: 'active', label: `Active (${activeCount})` },
    { key: 'inactive', label: `Inactive (${list.length - activeCount})` },
  ];

  return (
    <div className="relative min-h-screen w-full overflow-hidden antialiased pb-20">
      <div className="glow-bg top-[-30%] left-[-20%] animate-pulse-slow"></div>
      <Header wide />

      <main className="relative z-10">
        <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
          <div className="mb-8">
            <h1 className="font-display text-4xl font-bold tracking-tight text-white sm:text-5xl">Users</h1>
            <p className="mt-2 text-base text-slate-400">
              Everyone who has registered. Inactive users cannot log in; switch them back to Active to let them in again.
            </p>
          </div>

          <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex gap-1.5 rounded-xl bg-slate-900/80 p-1 ring-1 ring-slate-800">
              {tabs.map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setShow(tab.key)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${show === tab.key ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Search name or email"
              aria-label="Search users"
              className="w-64 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-brand focus:outline-none"
            />
          </div>

          {error && <p className="mb-4 rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-300 ring-1 ring-rose-500/30" role="alert">{error}</p>}

          <div className="glass-dark overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400">
                  <th className="px-5 py-3.5 font-semibold">Name</th>
                  <th className="px-3 py-3.5 font-semibold">Email</th>
                  <th className="px-3 py-3.5 font-semibold">Role</th>
                  <th className="px-3 py-3.5 font-semibold">Registered</th>
                  <th className="px-5 py-3.5 text-right font-semibold">Login access</th>
                </tr>
              </thead>
              <tbody>
                {!users && !error && (
                  <tr><td colSpan="5" className="px-5 py-10 text-center text-slate-400">Loading users…</td></tr>
                )}
                {users && !shown.length && (
                  <tr><td colSpan="5" className="px-5 py-10 text-center text-slate-400">No users match.</td></tr>
                )}
                {shown.map(user => {
                  const isMe = user.id === myId;
                  return (
                    <tr key={user.id} className="border-b border-slate-800/70 last:border-0">
                      <td className="px-5 py-3.5 font-semibold text-white">
                        {user.name}{isMe && <span className="ml-2 text-xs font-normal text-slate-500">(you)</span>}
                      </td>
                      <td className="px-3 py-3.5 text-slate-300">{user.email}</td>
                      <td className="px-3 py-3.5">
                        <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${user.role === 'ADMIN' ? 'bg-brand/15 text-brand' : 'bg-slate-800 text-slate-300'}`}>
                          {user.role === 'ADMIN' ? 'Admin' : 'Recruiter'}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-slate-400">
                        {user.created_at ? new Date(user.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-3">
                          <span className={`text-xs font-semibold ${user.is_active ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {user.is_active ? 'Active' : 'Inactive'}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={user.is_active}
                            aria-label={`${user.name}: ${user.is_active ? 'active' : 'inactive'}`}
                            title={isMe ? 'You cannot deactivate your own account' : user.is_active ? 'Make inactive' : 'Make active'}
                            disabled={isMe || savingId === user.id}
                            onClick={() => toggle(user)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${user.is_active ? 'bg-emerald-500' : 'bg-slate-600'}`}
                          >
                            <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${user.is_active ? 'translate-x-5' : 'translate-x-0.5'}`}></span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}
