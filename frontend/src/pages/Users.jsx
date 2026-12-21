import { useEffect, useState } from 'react';
import Header from '../components/Header';
import { getAdminUsers, setUsersStatus } from '../utils/api';
import { getUserId } from '../utils/session';

// Admin page: every registered user and whether they can log in.
// Tick one, several or all, then make them Active or Inactive; every change asks for the user-status password.
export default function Users() {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('all');
  const [selected, setSelected] = useState(() => new Set());
  // The change waiting for the password: { ids, isActive, label }
  const [pending, setPending] = useState(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [saving, setSaving] = useState(false);
  const myId = getUserId();

  useEffect(() => {
    getAdminUsers().then(setUsers).catch(err => setError(err.message));
  }, []);

  const list = users || [];
  const byId = new Map(list.map(u => [u.id, u]));
  const activeCount = list.filter(u => u.is_active).length;
  const query = search.trim().toLowerCase();
  const shown = list.filter(u => (show === 'all' || (show === 'active') === u.is_active)
    && (!query || [u.name, u.email, u.role].some(v => String(v ?? '').toLowerCase().includes(query))));

  const tabs = [
    { key: 'all', label: `All (${list.length})` },
    { key: 'active', label: `Active (${activeCount})` },
    { key: 'inactive', label: `Inactive (${list.length - activeCount})` },
  ];

  const allShownTicked = shown.length > 0 && shown.every(u => selected.has(u.id));
  const someShownTicked = shown.some(u => selected.has(u.id));
  const toggleAllShown = () => setSelected(prev => {
    const next = new Set(prev);
    shown.forEach(u => (allShownTicked ? next.delete(u.id) : next.add(u.id)));
    return next;
  });
  const toggleOne = id => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const selectedUsers = [...selected].map(id => byId.get(id)).filter(Boolean);
  const nameList = people => (people.length === 1 ? people[0].name : `${people.length} users`);

  // Ask for the password before changing anyone's status
  const askToChange = (people, isActive) => {
    const targets = people.filter(u => u.is_active !== isActive);
    if (!targets.length) {
      setNotice(`${nameList(people)} ${people.length === 1 ? 'is' : 'are'} already ${isActive ? 'active' : 'inactive'}.`);
      return;
    }
    if (!isActive && targets.some(u => u.id === myId)) {
      setError('You cannot make your own account inactive. Untick yourself and try again.');
      return;
    }
    setError('');
    setNotice('');
    setPassword('');
    setPasswordError('');
    setPending({ ids: targets.map(u => u.id), isActive, label: nameList(targets) });
  };

  const confirmChange = async event => {
    event.preventDefault();
    if (!password) {
      setPasswordError('Enter the password.');
      return;
    }
    setSaving(true);
    setPasswordError('');
    try {
      const result = await setUsersStatus(pending.ids, pending.isActive, password);
      const changed = new Map(result.users.map(u => [u.id, u]));
      setUsers(prev => prev.map(u => changed.get(u.id) || u));
      setSelected(new Set());
      setNotice(`${pending.label} ${result.updated === 1 ? 'is' : 'are'} now ${pending.isActive ? 'active' : 'inactive'}.`);
      setPending(null);
    } catch (err) {
      setPasswordError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const bulkButton = 'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="relative min-h-screen w-full overflow-hidden antialiased pb-20">
      <div className="glow-bg top-[-30%] left-[-20%] animate-pulse-slow"></div>
      <Header wide />

      <main className="relative z-10">
        <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
          <div className="mb-8">
            <h1 className="font-display text-4xl font-bold tracking-tight text-white sm:text-5xl">Users</h1>
            <p className="mt-2 text-base text-slate-400">
              Everyone who has registered. Inactive users cannot log in. Tick users and choose Active or Inactive; the password is asked for every change.
            </p>
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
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

          {/* Bulk actions for the ticked users */}
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
            <span className="text-sm text-slate-300">
              {selectedUsers.length ? `${selectedUsers.length} selected` : 'Tick users to change their status'}
            </span>
            <button
              type="button"
              disabled={!selectedUsers.length}
              onClick={() => askToChange(selectedUsers, true)}
              className={`${bulkButton} bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25`}
            >
              Make Active
            </button>
            <button
              type="button"
              disabled={!selectedUsers.length}
              onClick={() => askToChange(selectedUsers, false)}
              className={`${bulkButton} bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/25`}
            >
              Make Inactive
            </button>
            {selectedUsers.length > 0 && (
              <button type="button" onClick={() => setSelected(new Set())} className={`${bulkButton} text-slate-400 hover:text-white`}>
                Clear selection
              </button>
            )}
          </div>

          {error && <p className="mb-4 rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-300 ring-1 ring-rose-500/30" role="alert">{error}</p>}
          {notice && <p className="mb-4 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300 ring-1 ring-emerald-500/30" role="status">{notice}</p>}

          <div className="glass-dark overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400">
                  <th className="w-12 py-3.5 pl-5">
                    <input
                      type="checkbox"
                      checked={allShownTicked}
                      ref={el => { if (el) el.indeterminate = someShownTicked && !allShownTicked; }}
                      onChange={toggleAllShown}
                      disabled={!shown.length}
                      aria-label="Select all shown users"
                      className="size-4 accent-brand"
                    />
                  </th>
                  <th className="px-3 py-3.5 font-semibold">Name</th>
                  <th className="px-3 py-3.5 font-semibold">Email</th>
                  <th className="px-3 py-3.5 font-semibold">Role</th>
                  <th className="px-3 py-3.5 font-semibold">Registered</th>
                  <th className="px-5 py-3.5 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {!users && !error && (
                  <tr><td colSpan="6" className="px-5 py-10 text-center text-slate-400">Loading users…</td></tr>
                )}
                {users && !shown.length && (
                  <tr><td colSpan="6" className="px-5 py-10 text-center text-slate-400">No users match.</td></tr>
                )}
                {shown.map(user => {
                  const isMe = user.id === myId;
                  const ticked = selected.has(user.id);
                  return (
                    <tr key={user.id} className={`border-b border-slate-800/70 last:border-0 ${ticked ? 'bg-brand/5' : ''}`}>
                      <td className="py-3.5 pl-5">
                        <input
                          type="checkbox"
                          checked={ticked}
                          onChange={() => toggleOne(user.id)}
                          aria-label={`Select ${user.name}`}
                          className="size-4 accent-brand"
                        />
                      </td>
                      <td className="px-3 py-3.5 font-semibold text-white">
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
                            title={isMe ? 'You cannot make your own account inactive' : user.is_active ? 'Make inactive' : 'Make active'}
                            disabled={isMe && user.is_active}
                            onClick={() => askToChange([user], !user.is_active)}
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

      {/* Password check before any status change */}
      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => !saving && setPending(null)}>
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="status-password-title"
            onSubmit={confirmChange}
            onClick={event => event.stopPropagation()}
            className="glass-dark w-full max-w-md rounded-2xl border border-slate-700 p-6"
          >
            <h3 id="status-password-title" className="font-display text-xl font-bold text-white">
              Make {pending.label} {pending.isActive ? 'active' : 'inactive'}?
            </h3>
            <p className="mt-2 text-sm text-slate-400">
              {pending.isActive
                ? 'They will be able to log in again.'
                : 'They will be logged out and cannot log in until made active again.'}
            </p>
            <label className="mt-5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
              Password
              <input
                type="password"
                autoFocus
                autoComplete="off"
                value={password}
                onChange={event => { setPassword(event.target.value); setPasswordError(''); }}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm normal-case tracking-normal text-white focus:border-brand focus:outline-none"
              />
            </label>
            {passwordError && <p className="mt-2 text-sm text-rose-400" role="alert">{passwordError}</p>}
            <div className="mt-6 flex justify-end gap-2.5">
              <button type="button" disabled={saving} onClick={() => setPending(null)} className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 ${pending.isActive ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'}`}
              >
                {saving ? 'Saving…' : pending.isActive ? 'Make Active' : 'Make Inactive'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
